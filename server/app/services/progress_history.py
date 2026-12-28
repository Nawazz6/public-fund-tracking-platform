"""Money released against work done over time (FRD-DASH-001)."""

from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import FundReleaseStatus
from app.models.fund_release import FundRelease
from app.models.milestone import Milestone
from app.models.progress import ProjectProgress
from app.models.project import Project
from app.services.project_service import compute_project_metrics, released_and_utilization


@dataclass(frozen=True, slots=True)
class HistoryPoint:
    at: datetime
    financial_pct: float
    physical_pct: float


async def get_progress_history(db: AsyncSession, project: Project) -> list[HistoryPoint]:
    """Replay releases, milestones and progress entries in order.

    Uses the same rules as `compute_project_metrics`: work done is the average over the
    milestones that existed at that moment. The last point is the current state.
    """
    releases = (
        await db.execute(
            select(
                func.coalesce(FundRelease.decided_at, FundRelease.created_at),
                FundRelease.approved_amount,
            ).where(
                FundRelease.project_id == project.id,
                FundRelease.status == FundReleaseStatus.APPROVED.value,
            )
        )
    ).all()
    milestones = (
        await db.execute(
            select(Milestone.id, Milestone.created_at, Milestone.completed_at).where(
                Milestone.project_id == project.id
            )
        )
    ).all()
    entries = (
        await db.execute(
            select(
                ProjectProgress.created_at,
                ProjectProgress.milestone_id,
                ProjectProgress.progress_percentage,
            ).where(ProjectProgress.project_id == project.id)
        )
    ).all()

    reported = {entry.milestone_id for entry in entries}
    # (when, order within the same moment, amount released, milestone, its progress)
    events: list[tuple[datetime, int, Decimal, object, int]] = [
        *((at, 1, amount, None, 0) for at, amount in releases),
        *((m.created_at, 0, Decimal(0), m.id, 0) for m in milestones),
        *(
            (m.completed_at, 2, Decimal(0), m.id, 100)
            for m in milestones
            if m.completed_at is not None and m.id not in reported
        ),
        *((e.created_at, 1, Decimal(0), e.milestone_id, e.progress_percentage) for e in entries),
    ]
    events.sort(key=lambda event: event[:2])

    released = Decimal(0)
    work: dict[object, int] = {}
    points = [HistoryPoint(at=project.created_at, financial_pct=0.0, physical_pct=0.0)]
    for at, _, amount, milestone_id, percent in events:
        released += amount
        if milestone_id is not None:
            work[milestone_id] = max(work.get(milestone_id, 0), percent)
        budget = project.total_budget
        point = HistoryPoint(
            at=max(at, points[-1].at),
            financial_pct=round(float(released / budget * 100), 2) if budget > 0 else 0.0,
            physical_pct=round(sum(work.values()) / len(work), 1) if work else 0.0,
        )
        previous = points[-1]
        if (point.financial_pct, point.physical_pct) == (
            previous.financial_pct,
            previous.physical_pct,
        ):
            continue
        if point.at == previous.at:
            points[-1] = point
        else:
            points.append(point)

    metric = (await compute_project_metrics(db, [project.id]))[project.id]
    _, utilization = released_and_utilization(project, metric)
    points.append(
        HistoryPoint(
            at=max(datetime.now(UTC), points[-1].at),
            financial_pct=utilization,
            physical_pct=float(metric["physical_progress_pct"]),
        )
    )
    return points
