"""Read-only data for the public website, which needs no login (FRD §23)."""

import uuid
from decimal import Decimal

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.models.audit_finding import AuditFinding
from app.models.blockchain_event import BlockchainEvent
from app.models.enums import FundReleaseStatus, MilestoneStatus, ProjectStatus
from app.models.fund_release import FundRelease
from app.models.milestone import Milestone
from app.models.project import Project
from app.schemas.public import (
    PublicAuditSummary,
    PublicAuditSummaryList,
    PublicCurrencyTotal,
    PublicMilestone,
    PublicOverview,
    PublicProgressHistory,
    PublicProgressPoint,
    PublicProject,
    PublicProjectDetail,
    PublicProjectList,
    PublicProjectStatus,
    PublicTimeline,
    PublicTimelineEvent,
)
from app.services.progress_history import get_progress_history as load_progress_history
from app.services.project_service import compute_project_metrics, released_and_utilization

_IS_PUBLIC = Project.status.in_([status.value for status in PublicProjectStatus])
_IS_OVERDUE = Milestone.status == MilestoneStatus.MISSED_OVERDUE.value
_HAS_OVERDUE = (
    select(Milestone.id).where(Milestone.project_id == Project.id, _IS_OVERDUE).exists()
)

# Public event -> the one amount citizens can see. Requests, Officer checks, rejections and AI
# flags are left out; audit findings are added only once they are published.
_EVENT_AMOUNTS = {
    "ProjectCreated": "totalBudget",
    "BudgetAllocated": "amount",
    "FundReleaseApproved": "approvedAmount",
    "ProjectCompleted": "finalDisbursedAmount",
}
_FINDING_EVENT = "AuditFindingRecorded"


async def _load_public_project(db: AsyncSession, project_id: uuid.UUID) -> Project:
    project = (
        await db.execute(
            select(Project)
            .where(Project.id == project_id, _IS_PUBLIC)
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if project is None:
        # A Draft looks exactly like a project that does not exist
        raise AppError(
            status_code=404, detail="Project not found.", error_code="PROJECT_NOT_FOUND"
        )
    return project


def _public_fields(
    project: Project, metric: dict[str, object], overdue_milestones: int
) -> dict[str, object]:
    released, utilization = released_and_utilization(project, metric)
    return {
        "id": project.id,
        "project_code": project.project_code,
        "name": project.name,
        "category": project.category,
        "state": project.state,
        "city": project.city,
        "region_district": project.region_district,
        "status": project.status,
        "currency": project.currency,
        "total_budget": project.total_budget,
        "released_amount": released,
        "financial_utilization_pct": utilization,
        "physical_progress_pct": metric["physical_progress_pct"],
        "overdue_milestone_count": overdue_milestones,
    }


async def get_overview(db: AsyncSession) -> PublicOverview:
    approved = (
        select(FundRelease.project_id, func.sum(FundRelease.approved_amount).label("amount"))
        .where(FundRelease.status == FundReleaseStatus.APPROVED.value)
        .group_by(FundRelease.project_id)
        .subquery()
    )
    rows = (
        await db.execute(
            select(
                Project.currency,
                func.count(),
                func.count().filter(Project.status == ProjectStatus.COMPLETED.value),
                func.sum(Project.total_budget),
                # Same rule as `released_and_utilization`, so totals match the project pages
                func.sum(
                    func.greatest(func.coalesce(approved.c.amount, 0), Project.disbursed_amount)
                ),
            )
            .outerjoin(approved, approved.c.project_id == Project.id)
            .where(_IS_PUBLIC)
            .group_by(Project.currency)
            .order_by(Project.currency)
        )
    ).all()

    overdue_projects = (
        await db.execute(
            select(func.count()).select_from(Project).where(_IS_PUBLIC, _HAS_OVERDUE)
        )
    ).scalar_one()

    async def choices(column) -> list[str]:
        return list(
            (
                await db.execute(
                    select(column).where(_IS_PUBLIC, column != "").distinct().order_by(column)
                )
            ).scalars()
        )

    return PublicOverview(
        project_count=sum(row[1] for row in rows),
        completed_count=sum(row[2] for row in rows),
        overdue_project_count=overdue_projects,
        totals=[
            PublicCurrencyTotal(currency=row[0], total_budget=row[3], released_amount=row[4])
            for row in rows
        ],
        cities=await choices(Project.city),
        regions=await choices(Project.region_district),
        categories=await choices(Project.category),
    )


async def list_projects(
    db: AsyncSession,
    *,
    search: str | None,
    region: str | None,
    category: str | None,
    status: PublicProjectStatus | None,
    overdue: bool,
    page: int,
    limit: int,
) -> PublicProjectList:
    conditions = [_IS_PUBLIC]
    if status is not None:
        conditions.append(Project.status == status.value)
    if region:
        conditions.append(Project.region_district == region)
    if category:
        conditions.append(Project.category == category)
    if overdue:
        conditions.append(_HAS_OVERDUE)
    if search and (term := search.strip()):
        searchable = (
            Project.name,
            Project.project_code,
            Project.category,
            Project.site_address,
            Project.city,
            Project.region_district,
            Project.state,
        )
        conditions.append(or_(*(col.icontains(term, autoescape=True) for col in searchable)))

    total = (
        await db.execute(select(func.count()).select_from(Project).where(*conditions))
    ).scalar_one()
    projects = (
        await db.execute(
            select(Project)
            .where(*conditions)
            .order_by(Project.created_at.desc(), Project.id)
            .offset((page - 1) * limit)
            .limit(limit)
            .execution_options(populate_existing=True)
        )
    ).scalars().all()
    project_ids = [project.id for project in projects]
    metrics = await compute_project_metrics(db, project_ids)
    overdue_counts = {
        row.project_id: row.overdue
        for row in await db.execute(
            select(Milestone.project_id, func.count().label("overdue"))
            .where(Milestone.project_id.in_(project_ids), _IS_OVERDUE)
            .group_by(Milestone.project_id)
        )
    }
    return PublicProjectList(
        items=[
            PublicProject(
                **_public_fields(project, metrics[project.id], overdue_counts.get(project.id, 0))
            )
            for project in projects
        ],
        total=total,
        page=page,
        limit=limit,
    )


async def get_project(db: AsyncSession, project_id: uuid.UUID) -> PublicProjectDetail:
    project = await _load_public_project(db, project_id)
    metrics = await compute_project_metrics(db, [project.id])
    milestones = (
        await db.execute(
            select(Milestone.name, Milestone.due_date, Milestone.status)
            .where(Milestone.project_id == project.id)
            .order_by(Milestone.due_date, Milestone.created_at)
        )
    ).all()
    return PublicProjectDetail(
        **_public_fields(
            project,
            metrics[project.id],
            sum(row.status == MilestoneStatus.MISSED_OVERDUE.value for row in milestones),
        ),
        description=project.description,
        site_address=project.site_address,
        allocated_budget=project.allocated_budget,
        milestones=[
            PublicMilestone(name=row.name, due_date=row.due_date, status=row.status)
            for row in milestones
        ],
    )


async def get_timeline(
    db: AsyncSession, project_id: uuid.UUID, *, page: int, limit: int
) -> PublicTimeline:
    """Return the public blockchain events of a project, newest first."""
    project = await _load_public_project(db, project_id)
    published = {
        row.on_chain_id: row.outcome
        for row in await db.execute(
            select(AuditFinding.on_chain_id, AuditFinding.outcome).where(
                AuditFinding.project_id == project.id,
                AuditFinding.is_published.is_(True),
                AuditFinding.on_chain_id.is_not(None),
            )
        )
    }
    conditions = [
        BlockchainEvent.project_id == project.id,
        or_(
            BlockchainEvent.event_type.in_(_EVENT_AMOUNTS),
            and_(
                BlockchainEvent.event_type == _FINDING_EVENT,
                BlockchainEvent.event_data["findingId"].as_string().in_(
                    [str(number) for number in published]
                ),
            ),
        ),
    ]
    total = (
        await db.execute(select(func.count()).select_from(BlockchainEvent).where(*conditions))
    ).scalar_one()
    events = (
        await db.execute(
            select(BlockchainEvent)
            .where(*conditions)
            .order_by(BlockchainEvent.block_number.desc(), BlockchainEvent.log_index.desc())
            .offset((page - 1) * limit)
            .limit(limit)
        )
    ).scalars().all()
    milestone_names = {
        row.on_chain_id: row.name
        for row in await db.execute(
            select(Milestone.on_chain_id, Milestone.name).where(
                Milestone.project_id == project.id
            )
        )
    }

    def to_public(event: BlockchainEvent) -> PublicTimelineEvent:
        data = event.event_data
        amount_key = _EVENT_AMOUNTS.get(event.event_type)
        is_release = event.event_type == "FundReleaseApproved"
        is_finding = event.event_type == _FINDING_EVENT
        return PublicTimelineEvent(
            event_type=event.event_type,
            occurred_at=event.block_timestamp,
            block_number=event.block_number,
            # The contract stores amounts in paise or cents
            amount=Decimal(int(data[amount_key])) / 100 if amount_key else None,
            milestone_name=milestone_names.get(int(data["milestoneId"])) if is_release else None,
            outcome=published[int(data["findingId"])] if is_finding else None,
        )

    return PublicTimeline(
        currency=project.currency,
        items=[to_public(event) for event in events],
        total=total,
        page=page,
        limit=limit,
    )


async def get_progress_history(db: AsyncSession, project_id: uuid.UUID) -> PublicProgressHistory:
    project = await _load_public_project(db, project_id)
    return PublicProgressHistory(
        items=[
            PublicProgressPoint(
                at=point.at, financial_pct=point.financial_pct, physical_pct=point.physical_pct
            )
            for point in await load_progress_history(db, project)
        ]
    )


async def get_audit_summaries(db: AsyncSession, project_id: uuid.UUID) -> PublicAuditSummaryList:
    """Return only what a Government Admin published about a project's audits."""
    project = await _load_public_project(db, project_id)
    rows = (
        await db.execute(
            select(AuditFinding.outcome, AuditFinding.public_summary, AuditFinding.created_at)
            .where(AuditFinding.project_id == project.id, AuditFinding.is_published.is_(True))
            .order_by(AuditFinding.created_at.desc(), AuditFinding.id)
        )
    ).all()
    return PublicAuditSummaryList(
        items=[
            PublicAuditSummary(
                outcome=row.outcome, summary=row.public_summary, audited_at=row.created_at
            )
            for row in rows
        ]
    )
