"""Read-only totals and short lists for each role's dashboard (FRD §24)."""

import uuid
from collections.abc import Sequence
from decimal import Decimal

from sqlalchemy import ColumnElement, Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload

from app.models.ai_flag import AIFlag
from app.models.enums import (
    FundReleaseStatus,
    InvestigationStatus,
    MilestoneStatus,
    ProjectStatus,
    UserRole,
)
from app.models.escalation import Escalation
from app.models.fund_release import FundRelease
from app.models.milestone import Milestone
from app.models.project import Project
from app.models.user import User
from app.schemas.ai_risk import AIFlagSummary
from app.schemas.dashboard import (
    AuditorDashboard,
    ContractorDashboard,
    CurrencyTotal,
    DashboardMilestone,
    DashboardProject,
    DashboardRelease,
    GovernmentDashboard,
    GovernmentProject,
    OfficerDashboard,
    PlatformDashboard,
    RoleCount,
    SeverityCounts,
    SystemStatus,
)
from app.services import investigation_service
from app.services.project_service import compute_project_metrics, released_and_utilization

LIST_LIMIT = 5
FULL_LIST_LIMIT = 50
DUE_SOON_DAYS = 14

_ACTIVE_CASE = (InvestigationStatus.OPEN.value, InvestigationStatus.UNDER_REVIEW.value)
_WITH_OFFICER = (FundReleaseStatus.PENDING.value, FundReleaseStatus.UNDER_REVIEW.value)
_WITH_ADMIN = FundReleaseStatus.PENDING_ADMIN_DECISION.value
_OVERDUE = Milestone.status == MilestoneStatus.MISSED_OVERDUE.value


async def _count(db: AsyncSession, stmt: Select) -> int:
    return int((await db.execute(stmt)).scalar_one())


def _severity(flag: AIFlag) -> str:
    """The strongest factor decides, exactly as on the Auditor's risk queue."""
    levels = {factor["severity"] for factor in flag.contributing_factors}
    return next((level for level in ("HIGH", "MEDIUM") if level in levels), "LOW")


async def _projects(db: AsyncSession, *where: ColumnElement[bool]) -> Sequence[Project]:
    return (
        await db.execute(
            select(Project)
            .where(*where)
            .order_by(Project.created_at.desc(), Project.id)
            .execution_options(populate_existing=True)
        )
    ).scalars().all()


def _project_fields(project: Project, metric: dict[str, object]) -> dict[str, object]:
    released, utilization = released_and_utilization(project, metric)
    return {
        "id": project.id,
        "project_code": project.project_code,
        "name": project.name,
        "status": project.status,
        "currency": project.currency,
        "total_budget": project.total_budget,
        "released_amount": released,
        "financial_utilization_pct": utilization,
        "physical_progress_pct": metric["physical_progress_pct"],
        "overdue_milestone_count": metric["overdue_milestone_count"],
    }


async def _releases(
    db: AsyncSession,
    *where: ColumnElement[bool],
    newest_first: bool = False,
) -> list[DashboardRelease]:
    """Waiting requests are listed oldest first, so nobody is forgotten."""
    order = FundRelease.created_at.desc() if newest_first else FundRelease.created_at
    rows = await db.execute(
        select(
            FundRelease,
            Project.name.label("project_name"),
            Project.currency,
            Milestone.name.label("milestone_name"),
            User.full_name,
        )
        .join(Project, Project.id == FundRelease.project_id)
        .join(Milestone, Milestone.id == FundRelease.milestone_id)
        .join(User, User.id == FundRelease.contractor_id)
        .where(*where)
        .order_by(order, FundRelease.id)
        .limit(LIST_LIMIT)
        .execution_options(populate_existing=True)
    )
    return [
        DashboardRelease(
            id=release.id,
            project_id=release.project_id,
            project_name=project_name,
            milestone_id=release.milestone_id,
            milestone_name=milestone_name,
            currency=currency,
            requested_amount=release.requested_amount,
            status=release.status,
            contractor_name=contractor_name,
            officer_recommendation=release.officer_recommendation,
            rejection_reason=release.rejection_reason,
            created_at=release.created_at,
        )
        for release, project_name, currency, milestone_name, contractor_name in rows
    ]


async def _milestones(
    db: AsyncSession, *where: ColumnElement[bool], limit: int = LIST_LIMIT
) -> tuple[int, list[DashboardMilestone]]:
    """Return how many match and the ones due first."""
    total = await _count(
        db,
        select(func.count())
        .select_from(Milestone)
        .join(Project, Project.id == Milestone.project_id)
        .where(*where),
    )
    rows = await db.execute(
        select(
            Milestone.id,
            Milestone.name,
            Milestone.project_id,
            Project.name.label("project_name"),
            Milestone.due_date,
            Milestone.status,
            # The database clock also decides when a milestone becomes overdue
            (func.current_date() - Milestone.due_date).label("days_overdue"),
        )
        .join(Project, Project.id == Milestone.project_id)
        .where(*where)
        .order_by(Milestone.due_date, Milestone.created_at, Milestone.id)
        .limit(limit)
    )
    return total, [DashboardMilestone(**row._mapping) for row in rows]


async def get_government_dashboard(db: AsyncSession) -> GovernmentDashboard:
    projects = await _projects(db)
    metrics = await compute_project_metrics(db, [project.id for project in projects])
    flags: dict[uuid.UUID, list[AIFlag]] = {}
    for flag in (
        await db.execute(select(AIFlag).order_by(AIFlag.created_at.desc(), AIFlag.id))
    ).scalars():
        flags.setdefault(flag.project_id, []).append(flag)

    items: list[GovernmentProject] = []
    totals: dict[str, list[Decimal]] = {}
    for project in projects:
        project_flags = flags.get(project.id, [])
        active = [flag for flag in project_flags if flag.status in _ACTIVE_CASE]
        worst = max(active, key=lambda flag: flag.risk_score, default=None)
        item = GovernmentProject(
            **_project_fields(project, metrics[project.id]),
            latest_risk_score=project_flags[0].risk_score if project_flags else None,
            active_flag_count=len(active),
            highest_active_score=worst.risk_score if worst else None,
            highest_active_severity=_severity(worst) if worst else None,
        )
        items.append(item)
        total = totals.setdefault(project.currency, [Decimal(0), Decimal(0), Decimal(0)])
        total[0] += project.total_budget
        total[1] += project.allocated_budget
        total[2] += item.released_amount

    overdue_count, overdue = await _milestones(db, _OVERDUE, limit=FULL_LIST_LIMIT)
    return GovernmentDashboard(
        active_project_count=sum(p.status == ProjectStatus.ACTIVE.value for p in projects),
        pending_approval_count=await _count(
            db, select(func.count(FundRelease.id)).where(FundRelease.status == _WITH_ADMIN)
        ),
        active_flag_count=sum(item.active_flag_count for item in items),
        overdue_milestone_count=overdue_count,
        open_escalation_count=await _count(
            db, select(func.count(Escalation.id)).where(Escalation.status.in_(_ACTIVE_CASE))
        ),
        totals=[
            CurrencyTotal(
                currency=currency,
                total_budget=total[0],
                allocated_budget=total[1],
                released_amount=total[2],
            )
            for currency, total in sorted(totals.items())
        ],
        projects=items,
        pending_approvals=await _releases(db, FundRelease.status == _WITH_ADMIN),
        overdue_milestones=overdue,
    )


async def get_officer_dashboard(db: AsyncSession, officer: User) -> OfficerDashboard:
    """Everything here is limited to the projects assigned to this Officer."""
    mine = Project.assigned_officer_id == officer.id
    projects = await _projects(db, mine)
    metrics = await compute_project_metrics(db, [project.id for project in projects])
    due_soon_count, due_soon = await _milestones(
        db,
        mine,
        Milestone.status == MilestoneStatus.ACTIVE.value,
        Milestone.due_date <= func.current_date() + DUE_SOON_DAYS,
        limit=FULL_LIST_LIMIT,
    )
    overdue_count, overdue = await _milestones(db, mine, _OVERDUE, limit=FULL_LIST_LIMIT)
    waiting = FundRelease.status.in_(_WITH_OFFICER)
    return OfficerDashboard(
        active_project_count=sum(p.status == ProjectStatus.ACTIVE.value for p in projects),
        pending_verification_count=await _count(
            db,
            select(func.count(FundRelease.id))
            .join(Project, Project.id == FundRelease.project_id)
            .where(mine, waiting),
        ),
        due_soon_count=due_soon_count,
        overdue_milestone_count=overdue_count,
        projects=[
            DashboardProject(**_project_fields(project, metrics[project.id]))
            for project in projects
        ],
        pending_verifications=await _releases(db, mine, waiting),
        due_soon_milestones=due_soon,
        overdue_milestones=overdue,
    )


async def get_contractor_dashboard(db: AsyncSession, contractor: User) -> ContractorDashboard:
    """Requests are the Contractor's own; milestones come from every Active project."""
    own = FundRelease.contractor_id == contractor.id
    by_status = dict(
        (
            await db.execute(
                select(FundRelease.status, func.count()).where(own).group_by(FundRelease.status)
            )
        ).all()
    )
    newer = aliased(FundRelease)
    is_answered = (
        select(newer.id)
        .where(
            newer.contractor_id == contractor.id,
            newer.milestone_id == FundRelease.milestone_id,
            newer.created_at > FundRelease.created_at,
        )
        .exists()
    )
    is_open = (
        Project.status == ProjectStatus.ACTIVE.value,
        Milestone.status != MilestoneStatus.COMPLETED.value,
    )
    open_count, open_milestones = await _milestones(db, *is_open)
    return ContractorDashboard(
        in_progress_count=sum(by_status.get(s, 0) for s in (*_WITH_OFFICER, _WITH_ADMIN)),
        approved_count=by_status.get(FundReleaseStatus.APPROVED.value, 0),
        rejected_count=by_status.get(FundReleaseStatus.REJECTED.value, 0),
        open_milestone_count=open_count,
        recent_releases=await _releases(db, own, newest_first=True),
        releases_to_fix=await _releases(
            db,
            own,
            FundRelease.status == FundReleaseStatus.REJECTED.value,
            ~is_answered,
            *is_open,
            newest_first=True,
        ),
        open_milestones=open_milestones,
    )


async def get_auditor_dashboard(db: AsyncSession) -> AuditorDashboard:
    is_active = AIFlag.status.in_(_ACTIVE_CASE)
    flags = (
        await db.execute(
            select(AIFlag)
            .options(selectinload(AIFlag.project))
            .where(is_active)
            .order_by(AIFlag.risk_score.desc(), AIFlag.created_at.desc(), AIFlag.id)
            .execution_options(populate_existing=True)
        )
    ).scalars().all()
    levels = [_severity(flag) for flag in flags]
    # Read them now: the escalation query reloads linked flags without their project
    top_flags = [AIFlagSummary.model_validate(flag) for flag in flags[:LIST_LIMIT]]
    escalations = await investigation_service.list_escalations(
        db, active_only=True, page=1, limit=LIST_LIMIT
    )
    findings = await investigation_service.list_findings(db, page=1, limit=LIST_LIMIT)
    return AuditorDashboard(
        active_flag_count=len(flags),
        open_escalation_count=escalations.total,
        finding_count=findings.total,
        severity=SeverityCounts(
            low=levels.count("LOW"), medium=levels.count("MEDIUM"), high=levels.count("HIGH")
        ),
        flags=top_flags,
        escalations=escalations.items,
        findings=findings.items,
    )


async def get_platform_dashboard(db: AsyncSession, system: SystemStatus) -> PlatformDashboard:
    counts = {
        role: (active, inactive)
        for role, active, inactive in await db.execute(
            select(
                User.role,
                func.count().filter(User.is_active.is_(True)),
                func.count().filter(User.is_active.is_(False)),
            ).group_by(User.role)
        )
    }
    roles = [
        RoleCount(role=role, active=active, inactive=inactive)
        for role in UserRole
        for active, inactive in [counts.get(role.value, (0, 0))]
    ]
    return PlatformDashboard(
        user_count=sum(role.active + role.inactive for role in roles),
        active_user_count=sum(role.active for role in roles),
        project_count=await _count(db, select(func.count(Project.id))),
        roles=roles,
        system=system,
    )
