import uuid
from datetime import UTC, datetime
from decimal import Decimal

from fastapi import BackgroundTasks
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.ai.hooks import enqueue_project_ai_analysis
from app.blockchain.contract import decimal_to_on_chain_units
from app.blockchain.relayer import (
    BlockchainRelayer,
    RelayReceipt,
    execute_with_blockchain_rollback,
)
from app.core.exceptions import AppError
from app.core.logging import get_stream_logger
from app.models.enums import FundReleaseStatus, MilestoneStatus, ProjectStatus, UserRole
from app.models.fund_release import FundRelease
from app.models.milestone import Milestone
from app.models.progress import ProjectProgress
from app.models.project import Project
from app.models.user import User
from app.schemas.milestone import (
    MilestoneCreateRequest,
    MilestoneListResponse,
    MilestoneResponse,
    ProgressEntryResponse,
    ProgressUpdateRequest,
)
from app.schemas.project import ProjectActorSummary
from app.services.project_service import _assert_project_visibility
from app.services.sequence_service import allocate_on_chain_id

_lifecycle_logger = get_stream_logger("app.lifecycle")


def _assert_assigned_officer(project: Project, actor: User) -> None:
    """Enforce that only the Department Officer assigned to the project can mutate milestones."""
    if actor.role != UserRole.DEPARTMENT_OFFICER.value:
        raise AppError(
            status_code=403,
            detail="Only the assigned Department Officer can manage project milestones.",
            error_code="FORBIDDEN_ROLE",
        )
    if project.assigned_officer_id != actor.id:
        raise AppError(
            status_code=403,
            detail="You can only manage milestones for projects assigned to you.",
            error_code="FORBIDDEN_PROJECT_ACCESS",
        )


async def _load_project_or_404(
    db: AsyncSession,
    project_id: uuid.UUID,
    *,
    for_update: bool = False,
) -> Project:
    stmt = (
        select(Project)
        .where(Project.id == project_id)
        .execution_options(populate_existing=True)
    )
    if for_update:
        stmt = stmt.with_for_update()
    project = (await db.execute(stmt)).scalar_one_or_none()
    if project is None:
        raise AppError(
            status_code=404,
            detail="Project not found.",
            error_code="PROJECT_NOT_FOUND",
        )
    return project


async def _load_milestone_with_project_or_404(
    db: AsyncSession,
    milestone_id: uuid.UUID,
    *,
    for_update: bool = False,
) -> tuple[Milestone, Project]:
    stmt = (
        select(Milestone)
        .options(selectinload(Milestone.project))
        .where(Milestone.id == milestone_id)
        .execution_options(populate_existing=True)
    )
    if for_update:
        stmt = stmt.with_for_update(of=Milestone)
    milestone = (await db.execute(stmt)).scalar_one_or_none()
    if milestone is None or milestone.project is None:
        raise AppError(
            status_code=404,
            detail="Milestone not found.",
            error_code="MILESTONE_NOT_FOUND",
        )
    return milestone, milestone.project


async def _compute_milestone_progress_summaries(
    db: AsyncSession,
    milestones: list[Milestone],
) -> dict[uuid.UUID, dict[str, object]]:
    """Compute latest physical progress %, entry count, and latest note per milestone."""
    summaries: dict[uuid.UUID, dict[str, object]] = {
        m.id: {
            "physical_progress_pct": (
                100 if m.status == MilestoneStatus.COMPLETED.value else 0
            ),
            "progress_entry_count": 0,
            "latest_progress_note": None,
            "latest_progress_at": None,
            "has_active_release": False,
        }
        for m in milestones
    }
    if not milestones:
        return summaries

    milestone_ids = [m.id for m in milestones]
    entries = (
        await db.execute(
            select(ProjectProgress)
            .where(ProjectProgress.milestone_id.in_(milestone_ids))
            .order_by(
                ProjectProgress.milestone_id.asc(),
                ProjectProgress.created_at.desc(),
                ProjectProgress.progress_percentage.desc(),
            )
        )
    ).scalars().all()

    seen_latest: set[uuid.UUID] = set()
    max_pct: dict[uuid.UUID, int] = {}
    for entry in entries:
        mid = entry.milestone_id
        summaries[mid]["progress_entry_count"] = int(summaries[mid]["progress_entry_count"]) + 1
        max_pct[mid] = max(max_pct.get(mid, 0), entry.progress_percentage)
        if mid not in seen_latest:
            seen_latest.add(mid)
            summaries[mid]["latest_progress_note"] = entry.description
            summaries[mid]["latest_progress_at"] = entry.created_at

    for mid, pct in max_pct.items():
        summaries[mid]["physical_progress_pct"] = pct

    unresolved_statuses = (
        FundReleaseStatus.PENDING.value,
        FundReleaseStatus.UNDER_REVIEW.value,
        FundReleaseStatus.PENDING_ADMIN_DECISION.value,
    )
    active_release_mids = (
        await db.execute(
            select(FundRelease.milestone_id)
            .where(
                FundRelease.milestone_id.in_(milestone_ids),
                FundRelease.status.in_(unresolved_statuses),
            )
            .distinct()
        )
    ).scalars().all()
    for mid in active_release_mids:
        summaries[mid]["has_active_release"] = True

    return summaries


def _serialize_milestone(
    milestone: Milestone,
    summary: dict[str, object],
    *,
    latest_tx_hash: str | None = None,
) -> MilestoneResponse:
    latest_at = summary["latest_progress_at"]
    return MilestoneResponse(
        id=milestone.id,
        on_chain_id=milestone.on_chain_id,
        project_id=milestone.project_id,
        name=milestone.name,
        deliverable_description=milestone.deliverable_description,
        budget_portion=milestone.budget_portion,
        disbursed_amount=milestone.disbursed_amount,
        due_date=milestone.due_date,
        status=MilestoneStatus(milestone.status),
        physical_progress_pct=int(summary["physical_progress_pct"]),
        progress_entry_count=int(summary["progress_entry_count"]),
        latest_progress_note=(
            str(summary["latest_progress_note"])
            if summary["latest_progress_note"] is not None
            else None
        ),
        latest_progress_at=latest_at if isinstance(latest_at, datetime) else None,
        has_active_release=bool(summary.get("has_active_release", False)),
        latest_tx_hash=latest_tx_hash,
        created_at=milestone.created_at,
        completed_at=milestone.completed_at,
        missed_at=milestone.missed_at,
    )


def _serialize_progress_entry(entry: ProjectProgress) -> ProgressEntryResponse:
    return ProgressEntryResponse(
        id=entry.id,
        project_id=entry.project_id,
        milestone_id=entry.milestone_id,
        progress_percentage=entry.progress_percentage,
        description=entry.description,
        recorded_by=entry.recorded_by,
        recorder=(
            ProjectActorSummary.model_validate(entry.recorder)
            if entry.recorder is not None
            else None
        ),
        created_at=entry.created_at,
    )


async def list_project_milestones(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    current_user: User,
) -> MilestoneListResponse:
    """List all milestones and budget/physical-progress rollups for a visible project."""
    project = await _load_project_or_404(db, project_id)
    _assert_project_visibility(project, current_user)

    milestones = (
        await db.execute(
            select(Milestone)
            .where(Milestone.project_id == project.id)
            .order_by(Milestone.due_date.asc(), Milestone.created_at.asc())
        )
    ).scalars().all()

    summaries = await _compute_milestone_progress_summaries(db, list(milestones))
    items = [_serialize_milestone(m, summaries[m.id]) for m in milestones]

    total_milestone_budget = sum(
        (m.budget_portion for m in milestones),
        Decimal("0.00"),
    ).quantize(Decimal("0.01"))
    remaining = max(
        Decimal("0.00"),
        (project.allocated_budget - total_milestone_budget).quantize(Decimal("0.01")),
    )
    project_physical_pct = (
        round(sum(item.physical_progress_pct for item in items) / len(items), 1)
        if items
        else 0.0
    )

    return MilestoneListResponse(
        project_id=project.id,
        allocated_budget=project.allocated_budget,
        total_milestone_budget=total_milestone_budget,
        remaining_milestone_budget=remaining,
        project_physical_progress_pct=project_physical_pct,
        items=items,
        total=len(items),
    )


async def get_milestone_detail(
    db: AsyncSession,
    *,
    milestone_id: uuid.UUID,
    current_user: User,
) -> MilestoneResponse:
    """Return one milestone with its computed physical progress summary."""
    milestone, project = await _load_milestone_with_project_or_404(db, milestone_id)
    _assert_project_visibility(project, current_user)
    summaries = await _compute_milestone_progress_summaries(db, [milestone])
    return _serialize_milestone(milestone, summaries[milestone.id])


async def create_milestone(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    payload: MilestoneCreateRequest,
    actor: User,
    relayer: BlockchainRelayer,
    background_tasks: BackgroundTasks | None = None,
) -> MilestoneResponse:
    """Define a milestone for an Active project and anchor MilestoneDefined on-chain."""
    # Lock the project row to serialize concurrent creations before budget checks.
    project = await _load_project_or_404(db, project_id, for_update=True)
    _assert_assigned_officer(project, actor)

    if project.status != ProjectStatus.ACTIVE.value:
        raise AppError(
            status_code=400,
            detail="Milestones can only be defined on Active projects.",
            error_code="PROJECT_NOT_ACTIVE",
        )
    if project.on_chain_id is None:
        raise AppError(
            status_code=400,
            detail="Project is missing its on-chain identifier.",
            error_code="PROJECT_NOT_ANCHORED",
        )
    if payload.due_date < project.start_date:
        raise AppError(
            status_code=422,
            detail="Milestone due date must be on or after the project start date.",
            error_code="INVALID_DUE_DATE",
        )

    existing_total = Decimal(
        (
            await db.execute(
                select(func.coalesce(func.sum(Milestone.budget_portion), 0)).where(
                    Milestone.project_id == project.id
                )
            )
        ).scalar_one()
    ).quantize(Decimal("0.01"))

    next_total = (existing_total + payload.budget_portion).quantize(Decimal("0.01"))
    if next_total > project.allocated_budget:
        remaining = max(
            Decimal("0.00"),
            (project.allocated_budget - existing_total).quantize(Decimal("0.01")),
        )
        raise AppError(
            status_code=400,
            detail=(
                "Milestone budget exceeds remaining allocated project budget. "
                f"Maximum allowed for this milestone: {remaining}."
            ),
            error_code="MILESTONE_BUDGET_EXCEEDS_ALLOCATED",
        )

    on_chain_project_id = int(project.on_chain_id)
    on_chain_budget = decimal_to_on_chain_units(payload.budget_portion)
    due_date_iso = payload.due_date.isoformat()

    async def stage_db() -> tuple[Milestone, int]:
        next_milestone_id = await allocate_on_chain_id(
            db, entity_key="milestones", model_cls=Milestone
        )
        milestone = Milestone(
            on_chain_id=None,
            project_id=project.id,
            name=payload.name,
            deliverable_description=payload.deliverable_description,
            budget_portion=payload.budget_portion,
            disbursed_amount=Decimal("0.00"),
            due_date=payload.due_date,
            status=MilestoneStatus.ACTIVE.value,
        )
        db.add(milestone)
        return milestone, next_milestone_id

    async def relay_tx(staged: tuple[Milestone, int]) -> RelayReceipt:
        _, next_milestone_id = staged
        return await relayer.define_milestone(
            project_id=on_chain_project_id,
            milestone_id=next_milestone_id,
            budget_portion=on_chain_budget,
            due_date_iso=due_date_iso,
        )

    async def finalize_db(staged: tuple[Milestone, int], _receipt: RelayReceipt) -> None:
        milestone, next_milestone_id = staged
        milestone.on_chain_id = next_milestone_id

    (milestone, _), receipt = await execute_with_blockchain_rollback(
        db,
        stage_db=stage_db,
        relay_tx=relay_tx,
        finalize_db=finalize_db,
    )

    enqueue_project_ai_analysis(
        background_tasks,
        project_id=project.id,
        trigger_event="MilestoneDefined",
        relayer=relayer,
    )

    loaded, _ = await _load_milestone_with_project_or_404(db, milestone.id)
    summaries = await _compute_milestone_progress_summaries(db, [loaded])
    _lifecycle_logger.info(
        "Officer %s defined milestone %s (on_chain_id=%s, project=%s, tx=%s).",
        actor.id,
        loaded.id,
        loaded.on_chain_id,
        project.id,
        receipt.tx_hash,
    )
    return _serialize_milestone(loaded, summaries[loaded.id], latest_tx_hash=receipt.tx_hash)


async def list_milestone_progress(
    db: AsyncSession,
    *,
    milestone_id: uuid.UUID,
    current_user: User,
) -> list[ProgressEntryResponse]:
    """Return physical progress history for a milestone (newest first)."""
    milestone, project = await _load_milestone_with_project_or_404(db, milestone_id)
    _assert_project_visibility(project, current_user)

    entries = (
        await db.execute(
            select(ProjectProgress)
            .options(selectinload(ProjectProgress.recorder))
            .where(ProjectProgress.milestone_id == milestone.id)
            .order_by(ProjectProgress.created_at.desc(), ProjectProgress.progress_percentage.desc())
        )
    ).scalars().all()
    return [_serialize_progress_entry(entry) for entry in entries]


async def record_physical_progress(
    db: AsyncSession,
    *,
    milestone_id: uuid.UUID,
    payload: ProgressUpdateRequest,
    actor: User,
) -> ProgressEntryResponse:
    """Record a monotonic physical progress inspection update for an assigned milestone."""
    # Lock the milestone row so concurrent progress updates and completion serialize cleanly.
    milestone, project = await _load_milestone_with_project_or_404(
        db, milestone_id, for_update=True
    )
    _assert_assigned_officer(project, actor)

    if project.status != ProjectStatus.ACTIVE.value:
        raise AppError(
            status_code=400,
            detail="Physical progress can only be logged on Active projects.",
            error_code="PROJECT_NOT_ACTIVE",
        )
    if milestone.status == MilestoneStatus.COMPLETED.value:
        raise AppError(
            status_code=400,
            detail="Cannot log physical progress on a completed milestone.",
            error_code="MILESTONE_ALREADY_COMPLETED",
        )

    current_max = (
        await db.execute(
            select(func.max(ProjectProgress.progress_percentage)).where(
                ProjectProgress.milestone_id == milestone.id
            )
        )
    ).scalar_one()

    if current_max is not None and payload.progress_percentage < int(current_max):
        raise AppError(
            status_code=400,
            detail=(
                "Physical progress cannot decrease below the previously recorded "
                f"{int(current_max)}%."
            ),
            error_code="PROGRESS_CANNOT_DECREASE",
        )

    entry = ProjectProgress(
        project_id=project.id,
        milestone_id=milestone.id,
        progress_percentage=payload.progress_percentage,
        description=payload.description,
        recorded_by=actor.id,
    )
    db.add(entry)
    await db.commit()

    loaded = (
        await db.execute(
            select(ProjectProgress)
            .options(selectinload(ProjectProgress.recorder))
            .where(ProjectProgress.id == entry.id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()

    _lifecycle_logger.info(
        "Officer %s logged physical progress %d%% for milestone %s (project=%s).",
        actor.id,
        loaded.progress_percentage,
        milestone.id,
        project.id,
    )
    return _serialize_progress_entry(loaded)


async def complete_milestone(
    db: AsyncSession,
    *,
    milestone_id: uuid.UUID,
    actor: User,
) -> MilestoneResponse:
    """Mark an Active or Missed/Overdue milestone Completed in PostgreSQL (no chain event)."""
    # Lock the milestone row so completion cannot race with an in-flight progress update.
    milestone, project = await _load_milestone_with_project_or_404(
        db, milestone_id, for_update=True
    )
    _assert_assigned_officer(project, actor)

    if project.status != ProjectStatus.ACTIVE.value:
        raise AppError(
            status_code=400,
            detail="Milestones can only be completed while the project is Active.",
            error_code="PROJECT_NOT_ACTIVE",
        )
    if milestone.status == MilestoneStatus.COMPLETED.value:
        raise AppError(
            status_code=400,
            detail="Milestone is already Completed.",
            error_code="MILESTONE_ALREADY_COMPLETED",
        )

    milestone.status = MilestoneStatus.COMPLETED.value
    milestone.completed_at = datetime.now(UTC)
    await db.commit()

    loaded, _ = await _load_milestone_with_project_or_404(db, milestone.id)
    summaries = await _compute_milestone_progress_summaries(db, [loaded])
    _lifecycle_logger.info(
        "Officer %s marked milestone %s Completed (project=%s).",
        actor.id,
        loaded.id,
        project.id,
    )
    return _serialize_milestone(loaded, summaries[loaded.id])
