import uuid
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.blockchain.contract import decimal_to_on_chain_units
from app.blockchain.relayer import (
    BlockchainRelayer,
    RelayReceipt,
    execute_with_blockchain_rollback,
)
from app.core.exceptions import AppError
from app.core.logging import get_stream_logger
from app.models.enums import (
    FundReleaseStatus,
    MilestoneStatus,
    ProjectCurrency,
    ProjectStatus,
    UserRole,
)
from app.models.fund_release import FundRelease
from app.models.milestone import Milestone
from app.models.progress import ProjectProgress
from app.models.project import Project
from app.models.user import User
from app.schemas.project import (
    AssignOfficerRequest,
    BudgetAllocationRequest,
    OfficerOption,
    ProjectActorSummary,
    ProjectCreateRequest,
    ProjectResponse,
    ProjectUpdateRequest,
)
from app.services.sequence_service import allocate_on_chain_id

_lifecycle_logger = get_stream_logger("app.lifecycle")

_UNRESOLVED_RELEASE_STATUSES = (
    FundReleaseStatus.PENDING.value,
    FundReleaseStatus.UNDER_REVIEW.value,
    FundReleaseStatus.PENDING_ADMIN_DECISION.value,
)


def _assert_project_visibility(project: Project, current_user: User) -> None:
    """Enforce role-scoped visibility for single-project reads (FRD-PROJ-003)."""
    if current_user.role in (UserRole.GOVERNMENT_ADMIN.value, UserRole.AUDITOR.value):
        return
    if current_user.role == UserRole.DEPARTMENT_OFFICER.value:
        if project.assigned_officer_id != current_user.id:
            raise AppError(
                status_code=403,
                detail="You can only view projects assigned to you.",
                error_code="FORBIDDEN_PROJECT_ACCESS",
            )
        return
    if current_user.role == UserRole.CONTRACTOR.value:
        if project.status == ProjectStatus.DRAFT.value:
            raise AppError(
                status_code=403,
                detail="Draft projects are not accessible to contractors.",
                error_code="FORBIDDEN_PROJECT_ACCESS",
            )
        return
    raise AppError(
        status_code=403,
        detail="You do not have permission to view project details.",
        error_code="FORBIDDEN_ROLE",
    )


async def compute_project_metrics(
    db: AsyncSession,
    project_ids: list[uuid.UUID],
) -> dict[uuid.UUID, dict[str, object]]:
    """Compute financial utilization, physical progress, and counts for a batch of projects."""
    if not project_ids:
        return {}

    metrics: dict[uuid.UUID, dict[str, object]] = {
        pid: {
            "approved_released_amount": Decimal("0.00"),
            "physical_progress_pct": 0.0,
            "milestone_count": 0,
            "completed_milestone_count": 0,
            "overdue_milestone_count": 0,
            "pending_release_count": 0,
        }
        for pid in project_ids
    }

    # 1. Approved fund releases sum per project (required formula in Implementation Plan §20)
    approved_rows = (
        await db.execute(
            select(
                FundRelease.project_id,
                func.coalesce(func.sum(FundRelease.approved_amount), 0),
            )
            .where(
                FundRelease.project_id.in_(project_ids),
                FundRelease.status == FundReleaseStatus.APPROVED.value,
            )
            .group_by(FundRelease.project_id)
        )
    ).all()
    for pid, total_approved in approved_rows:
        metrics[pid]["approved_released_amount"] = Decimal(total_approved).quantize(
            Decimal("0.01")
        )

    # 2. Pending / unresolved fund release counts per project
    pending_rows = (
        await db.execute(
            select(FundRelease.project_id, func.count())
            .where(
                FundRelease.project_id.in_(project_ids),
                FundRelease.status.in_(_UNRESOLVED_RELEASE_STATUSES),
            )
            .group_by(FundRelease.project_id)
        )
    ).all()
    for pid, count in pending_rows:
        metrics[pid]["pending_release_count"] = int(count)

    # 3. Milestone totals and statuses per project
    milestone_rows = (
        await db.execute(
            select(Milestone.id, Milestone.project_id, Milestone.status).where(
                Milestone.project_id.in_(project_ids)
            )
        )
    ).all()

    milestones_by_project: dict[uuid.UUID, list[uuid.UUID]] = {pid: [] for pid in project_ids}
    milestone_status_map: dict[uuid.UUID, str] = {}
    for mid, pid, m_status in milestone_rows:
        milestones_by_project[pid].append(mid)
        milestone_status_map[mid] = m_status
        metrics[pid]["milestone_count"] = int(metrics[pid]["milestone_count"]) + 1
        if m_status == MilestoneStatus.COMPLETED.value:
            metrics[pid]["completed_milestone_count"] = (
                int(metrics[pid]["completed_milestone_count"]) + 1
            )
        elif m_status == MilestoneStatus.MISSED_OVERDUE.value:
            metrics[pid]["overdue_milestone_count"] = (
                int(metrics[pid]["overdue_milestone_count"]) + 1
            )

    # 4. Physical progress %: average of latest (max monotonic) physical progress per milestone
    all_milestone_ids = list(milestone_status_map.keys())
    if all_milestone_ids:
        progress_rows = (
            await db.execute(
                select(
                    ProjectProgress.milestone_id,
                    func.max(ProjectProgress.progress_percentage),
                )
                .where(ProjectProgress.milestone_id.in_(all_milestone_ids))
                .group_by(ProjectProgress.milestone_id)
            )
        ).all()
        progress_by_milestone: dict[uuid.UUID, int] = {
            mid: int(pct) for mid, pct in progress_rows
        }
        for pid, mids in milestones_by_project.items():
            if not mids:
                continue
            pcts = [
                100
                if milestone_status_map[mid] == MilestoneStatus.COMPLETED.value
                and mid not in progress_by_milestone
                else progress_by_milestone.get(mid, 0)
                for mid in mids
            ]
            metrics[pid]["physical_progress_pct"] = round(sum(pcts) / len(pcts), 1)

    return metrics


def released_and_utilization(
    project: Project, metric: dict[str, object]
) -> tuple[Decimal, float]:
    """Return the amount released so far and its share of the total budget in percent."""
    approved = Decimal(str(metric["approved_released_amount"])).quantize(Decimal("0.01"))
    # Prefer computed SUM(approved fund releases); fall back to project.disbursed_amount if higher
    released = max(approved, project.disbursed_amount)
    if project.total_budget <= 0:
        return released, 0.0
    return released, round(float((released / project.total_budget) * Decimal("100")), 2)


def _serialize_project(
    project: Project,
    metric: dict[str, object],
    *,
    latest_tx_hash: str | None = None,
) -> ProjectResponse:
    approved_amount = Decimal(str(metric["approved_released_amount"])).quantize(Decimal("0.01"))
    effective_disbursed, utilization_pct = released_and_utilization(project, metric)

    return ProjectResponse(
        id=project.id,
        on_chain_id=project.on_chain_id,
        project_code=project.project_code,
        name=project.name,
        description=project.description,
        category=project.category,
        state=project.state,
        city=project.city,
        region_district=project.region_district,
        site_address=project.site_address,
        currency=ProjectCurrency(project.currency),
        total_budget=project.total_budget,
        allocated_budget=project.allocated_budget,
        disbursed_amount=effective_disbursed,
        approved_released_amount=approved_amount,
        financial_utilization_pct=utilization_pct,
        physical_progress_pct=float(metric["physical_progress_pct"]),
        start_date=project.start_date,
        expected_end_date=project.expected_end_date,
        status=ProjectStatus(project.status),
        assigned_officer_id=project.assigned_officer_id,
        assigned_officer=(
            ProjectActorSummary.model_validate(project.assigned_officer)
            if project.assigned_officer is not None
            else None
        ),
        created_by=project.created_by,
        creator=(
            ProjectActorSummary.model_validate(project.creator)
            if project.creator is not None
            else None
        ),
        milestone_count=int(metric["milestone_count"]),
        completed_milestone_count=int(metric["completed_milestone_count"]),
        overdue_milestone_count=int(metric["overdue_milestone_count"]),
        pending_release_count=int(metric["pending_release_count"]),
        latest_tx_hash=latest_tx_hash,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


async def _load_project_or_404(db: AsyncSession, project_id: uuid.UUID) -> Project:
    stmt = (
        select(Project)
        .options(
            selectinload(Project.assigned_officer),
            selectinload(Project.creator),
        )
        .where(Project.id == project_id)
        .execution_options(populate_existing=True)
    )
    project = (await db.execute(stmt)).scalar_one_or_none()
    if project is None:
        raise AppError(
            status_code=404,
            detail="Project not found.",
            error_code="PROJECT_NOT_FOUND",
        )
    return project


async def list_projects(
    db: AsyncSession,
    *,
    current_user: User,
    status_filter: ProjectStatus | None = None,
    category: str | None = None,
    region_district: str | None = None,
    search: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[ProjectResponse], int]:
    """List projects within the authenticated user's role scope."""
    stmt = select(Project).options(
        selectinload(Project.assigned_officer),
        selectinload(Project.creator),
    )
    count_stmt = select(func.count()).select_from(Project)

    if current_user.role == UserRole.DEPARTMENT_OFFICER.value:
        stmt = stmt.where(Project.assigned_officer_id == current_user.id)
        count_stmt = count_stmt.where(Project.assigned_officer_id == current_user.id)
    elif current_user.role == UserRole.CONTRACTOR.value:
        stmt = stmt.where(Project.status != ProjectStatus.DRAFT.value)
        count_stmt = count_stmt.where(Project.status != ProjectStatus.DRAFT.value)

    if status_filter is not None:
        stmt = stmt.where(Project.status == status_filter.value)
        count_stmt = count_stmt.where(Project.status == status_filter.value)

    if category:
        stmt = stmt.where(Project.category.ilike(category.strip()))
        count_stmt = count_stmt.where(Project.category.ilike(category.strip()))

    if region_district:
        region_term = f"%{region_district.strip()}%"
        location_clause = or_(
            Project.region_district.ilike(region_term),
            Project.state.ilike(region_term),
            Project.city.ilike(region_term),
        )
        stmt = stmt.where(location_clause)
        count_stmt = count_stmt.where(location_clause)

    if search:
        term = f"%{search.strip()}%"
        search_clause = or_(
            Project.name.ilike(term),
            Project.project_code.ilike(term),
            Project.region_district.ilike(term),
            Project.state.ilike(term),
            Project.city.ilike(term),
            Project.site_address.ilike(term),
            Project.category.ilike(term),
        )
        stmt = stmt.where(search_clause)
        count_stmt = count_stmt.where(search_clause)

    total = int((await db.execute(count_stmt)).scalar_one())
    offset = (page - 1) * page_size
    projects = (
        await db.execute(
            stmt.order_by(Project.created_at.desc(), Project.name.asc())
            .offset(offset)
            .limit(page_size)
        )
    ).scalars().all()

    metrics_map = await compute_project_metrics(db, [p.id for p in projects])
    items = [_serialize_project(p, metrics_map[p.id]) for p in projects]
    return items, total


async def get_visible_project(
    db: AsyncSession, *, project_id: uuid.UUID, current_user: User
) -> Project:
    """Load a project, or fail when it does not exist or is outside the user's role scope."""
    project = await _load_project_or_404(db, project_id)
    _assert_project_visibility(project, current_user)
    return project


async def get_project_detail(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    current_user: User,
) -> ProjectResponse:
    project = await get_visible_project(db, project_id=project_id, current_user=current_user)
    metrics_map = await compute_project_metrics(db, [project.id])
    return _serialize_project(project, metrics_map[project.id])


async def list_assignable_officers(db: AsyncSession) -> list[OfficerOption]:
    """Return active Department Officers eligible for project assignment."""
    rows = (
        await db.execute(
            select(User)
            .where(
                User.role == UserRole.DEPARTMENT_OFFICER.value,
                User.is_active.is_(True),
            )
            .order_by(User.full_name.asc(), User.email.asc())
        )
    ).scalars().all()
    return [OfficerOption.model_validate(u) for u in rows]


async def create_project(
    db: AsyncSession,
    *,
    payload: ProjectCreateRequest,
    actor: User,
    relayer: BlockchainRelayer,
) -> ProjectResponse:
    """Create a Draft project, allocate on_chain_id, and anchor ProjectCreated on-chain."""
    if payload.project_code:
        existing = (
            await db.execute(
                select(Project.id).where(Project.project_code == payload.project_code)
            )
        ).scalar_one_or_none()
        if existing is not None:
            raise AppError(
                status_code=409,
                detail="A project with this code already exists.",
                error_code="PROJECT_CODE_EXISTS",
            )

    on_chain_budget = decimal_to_on_chain_units(payload.total_budget)

    async def stage_db() -> tuple[Project, int]:
        next_on_chain_id = await allocate_on_chain_id(
            db, entity_key="projects", model_cls=Project
        )
        project_code = (
            payload.project_code
            or f"PRJ-{payload.start_date.year}-{next_on_chain_id:04d}"
        )
        project = Project(
            on_chain_id=None,
            project_code=project_code,
            name=payload.name,
            description=payload.description,
            category=payload.category,
            state=payload.state,
            city=payload.city,
            region_district=payload.region_district,
            site_address=payload.site_address,
            currency=payload.currency.value,
            total_budget=payload.total_budget,
            allocated_budget=Decimal("0.00"),
            disbursed_amount=Decimal("0.00"),
            start_date=payload.start_date,
            expected_end_date=payload.expected_end_date,
            status=ProjectStatus.DRAFT.value,
            created_by=actor.id,
        )
        db.add(project)
        return project, next_on_chain_id

    async def relay_tx(staged: tuple[Project, int]) -> RelayReceipt:
        project, next_on_chain_id = staged
        return await relayer.create_project(
            project_id=next_on_chain_id,
            total_budget=on_chain_budget,
            name=project.name,
        )

    async def finalize_db(staged: tuple[Project, int], _receipt: RelayReceipt) -> None:
        project, next_on_chain_id = staged
        project.on_chain_id = next_on_chain_id

    try:
        (project, _), receipt = await execute_with_blockchain_rollback(
            db,
            stage_db=stage_db,
            relay_tx=relay_tx,
            finalize_db=finalize_db,
        )
    except IntegrityError as exc:
        raise AppError(
            status_code=409,
            detail="A project with this code already exists.",
            error_code="PROJECT_CODE_EXISTS",
        ) from exc

    loaded = await _load_project_or_404(db, project.id)
    metrics_map = await compute_project_metrics(db, [loaded.id])
    _lifecycle_logger.info(
        "Gov Admin %s created project %s (on_chain_id=%s, tx=%s).",
        actor.id,
        loaded.id,
        loaded.on_chain_id,
        receipt.tx_hash,
    )
    return _serialize_project(loaded, metrics_map[loaded.id], latest_tx_hash=receipt.tx_hash)


async def update_project(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    payload: ProjectUpdateRequest,
    actor: User,
) -> ProjectResponse:
    """Update editable metadata on a Draft or Active project."""
    project = await _load_project_or_404(db, project_id)
    if project.status == ProjectStatus.COMPLETED.value:
        raise AppError(
            status_code=400,
            detail="Completed projects are read-only and cannot be edited.",
            error_code="PROJECT_COMPLETED_READONLY",
        )

    fields_set = payload.model_fields_set
    if "expected_end_date" in fields_set and payload.expected_end_date is not None:
        if payload.expected_end_date < project.start_date:
            raise AppError(
                status_code=422,
                detail="Expected end date must be on or after the start date.",
                error_code="INVALID_DATE_RANGE",
            )
        project.expected_end_date = payload.expected_end_date
    if "name" in fields_set and payload.name is not None:
        project.name = payload.name
    if "description" in fields_set and payload.description is not None:
        project.description = payload.description
    if "category" in fields_set and payload.category is not None:
        project.category = payload.category
    if "state" in fields_set and payload.state is not None:
        project.state = payload.state
    if "city" in fields_set and payload.city is not None:
        project.city = payload.city
    if "region_district" in fields_set and payload.region_district is not None:
        project.region_district = payload.region_district
    if "site_address" in fields_set and payload.site_address is not None:
        project.site_address = payload.site_address

    await db.commit()
    loaded = await _load_project_or_404(db, project.id)
    metrics_map = await compute_project_metrics(db, [loaded.id])
    _lifecycle_logger.info("Gov Admin %s updated project %s.", actor.id, loaded.id)
    return _serialize_project(loaded, metrics_map[loaded.id])


async def allocate_project_budget(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    payload: BudgetAllocationRequest,
    actor: User,
    relayer: BlockchainRelayer,
) -> ProjectResponse:
    """Allocate project budget, anchor BudgetAllocated, and auto-activate if officer assigned."""
    project = await _load_project_or_404(db, project_id)
    if project.status == ProjectStatus.COMPLETED.value:
        raise AppError(
            status_code=400,
            detail="Cannot allocate budget to a completed project.",
            error_code="PROJECT_COMPLETED_READONLY",
        )
    if project.on_chain_id is None:
        raise AppError(
            status_code=400,
            detail="Project is missing its on-chain identifier.",
            error_code="PROJECT_NOT_ANCHORED",
        )

    next_allocated = (project.allocated_budget + payload.amount).quantize(Decimal("0.01"))
    if next_allocated > project.total_budget:
        remaining = (project.total_budget - project.allocated_budget).quantize(Decimal("0.01"))
        raise AppError(
            status_code=400,
            detail=(
                f"Allocation exceeds remaining project budget. "
                f"Maximum additional allocation allowed: {remaining}."
            ),
            error_code="BUDGET_EXCEEDS_TOTAL",
        )

    on_chain_amount = decimal_to_on_chain_units(payload.amount)
    on_chain_project_id = int(project.on_chain_id)

    async def stage_db() -> Project:
        project.allocated_budget = next_allocated
        if (
            project.status == ProjectStatus.DRAFT.value
            and project.assigned_officer_id is not None
            and project.allocated_budget > 0
        ):
            project.status = ProjectStatus.ACTIVE.value
        return project

    async def relay_tx(_staged: Project) -> RelayReceipt:
        return await relayer.allocate_budget(
            project_id=on_chain_project_id,
            amount=on_chain_amount,
        )

    _, receipt = await execute_with_blockchain_rollback(
        db,
        stage_db=stage_db,
        relay_tx=relay_tx,
    )

    loaded = await _load_project_or_404(db, project_id)
    metrics_map = await compute_project_metrics(db, [loaded.id])
    _lifecycle_logger.info(
        "Gov Admin %s allocated %s to project %s (status=%s, tx=%s).",
        actor.id,
        payload.amount,
        loaded.id,
        loaded.status,
        receipt.tx_hash,
    )
    return _serialize_project(loaded, metrics_map[loaded.id], latest_tx_hash=receipt.tx_hash)


async def assign_project_officer(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    payload: AssignOfficerRequest,
    actor: User,
) -> ProjectResponse:
    """Assign an active Department Officer and auto-activate if budget is already allocated."""
    project = await _load_project_or_404(db, project_id)
    if project.status == ProjectStatus.COMPLETED.value:
        raise AppError(
            status_code=400,
            detail="Cannot reassign an officer on a completed project.",
            error_code="PROJECT_COMPLETED_READONLY",
        )

    officer = (
        await db.execute(select(User).where(User.id == payload.officer_id))
    ).scalar_one_or_none()
    if officer is None:
        raise AppError(
            status_code=404,
            detail="Selected officer user account was not found.",
            error_code="OFFICER_NOT_FOUND",
        )
    if officer.role != UserRole.DEPARTMENT_OFFICER.value or not officer.is_active:
        raise AppError(
            status_code=400,
            detail="Assigned user must be an active Department Officer.",
            error_code="INVALID_OFFICER_ACCOUNT",
        )

    project.assigned_officer_id = officer.id
    project.assigned_officer = officer
    if project.status == ProjectStatus.DRAFT.value and project.allocated_budget > 0:
        project.status = ProjectStatus.ACTIVE.value

    await db.commit()
    loaded = await _load_project_or_404(db, project_id)
    metrics_map = await compute_project_metrics(db, [loaded.id])
    _lifecycle_logger.info(
        "Gov Admin %s assigned officer %s to project %s (status=%s).",
        actor.id,
        officer.id,
        loaded.id,
        loaded.status,
    )
    return _serialize_project(loaded, metrics_map[loaded.id])


async def complete_project(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    actor: User,
    relayer: BlockchainRelayer,
) -> ProjectResponse:
    """Validate completion preconditions (PDQ-05), anchor ProjectCompleted, and mark Completed."""
    project = await _load_project_or_404(db, project_id)
    if project.status != ProjectStatus.ACTIVE.value:
        raise AppError(
            status_code=400,
            detail="Only Active projects can be marked as Completed.",
            error_code="PROJECT_NOT_ACTIVE",
        )
    if project.on_chain_id is None:
        raise AppError(
            status_code=400,
            detail="Project is missing its on-chain identifier.",
            error_code="PROJECT_NOT_ANCHORED",
        )

    active_milestones = int(
        (
            await db.execute(
                select(func.count())
                .select_from(Milestone)
                .where(
                    Milestone.project_id == project.id,
                    Milestone.status == MilestoneStatus.ACTIVE.value,
                )
            )
        ).scalar_one()
    )
    if active_milestones > 0:
        raise AppError(
            status_code=400,
            detail=(
                "All milestones must be Completed or Missed/Overdue before closing the project."
            ),
            error_code="ACTIVE_MILESTONES_REMAIN",
        )

    pending_releases = int(
        (
            await db.execute(
                select(func.count())
                .select_from(FundRelease)
                .where(
                    FundRelease.project_id == project.id,
                    FundRelease.status.in_(_UNRESOLVED_RELEASE_STATUSES),
                )
            )
        ).scalar_one()
    )
    if pending_releases > 0:
        raise AppError(
            status_code=400,
            detail="All fund release requests must be resolved before closing the project.",
            error_code="PENDING_RELEASES_REMAIN",
        )

    on_chain_project_id = int(project.on_chain_id)

    async def stage_db() -> Project:
        project.status = ProjectStatus.COMPLETED.value
        return project

    async def relay_tx(_staged: Project) -> RelayReceipt:
        return await relayer.complete_project(project_id=on_chain_project_id)

    _, receipt = await execute_with_blockchain_rollback(
        db,
        stage_db=stage_db,
        relay_tx=relay_tx,
    )

    loaded = await _load_project_or_404(db, project_id)
    metrics_map = await compute_project_metrics(db, [loaded.id])
    _lifecycle_logger.info(
        "Gov Admin %s completed project %s (tx=%s).",
        actor.id,
        loaded.id,
        receipt.tx_hash,
    )
    return _serialize_project(loaded, metrics_map[loaded.id], latest_tx_hash=receipt.tx_hash)
