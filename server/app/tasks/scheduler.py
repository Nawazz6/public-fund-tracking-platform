"""Deterministic overdue milestone detection via APScheduler (TRD §18).

Runs inside the Server process, separate from the blockchain event indexer.
"""

from datetime import UTC, datetime

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from sqlalchemy import func, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.logging import get_stream_logger
from app.db.session import AsyncSessionLocal
from app.models.enums import MilestoneStatus, ProjectStatus
from app.models.milestone import Milestone
from app.models.project import Project
from app.notifications.service import notify_milestone_overdue

_lifecycle_logger = get_stream_logger("app.lifecycle")

DEADLINE_CHECK_JOB_ID = "milestone-deadline-check"


async def mark_overdue_milestones(db: AsyncSession) -> int:
    """Move past-due Active milestones of Active projects to Missed/Overdue and alert.

    The `status = 'Active'` guard makes the UPDATE return each milestone exactly once, so
    repeated or concurrent ticks never re-alert. Transitions and alerts share one commit:
    a crash part-way leaves nothing half-done and the next tick retries. A single failed
    alert is isolated by its savepoint and does not undo the transition.
    """
    rows = (
        await db.execute(
            update(Milestone)
            .where(
                Milestone.project_id == Project.id,
                Project.status == ProjectStatus.ACTIVE.value,
                Milestone.status == MilestoneStatus.ACTIVE.value,
                Milestone.due_date < func.current_date(),
            )
            .values(status=MilestoneStatus.MISSED_OVERDUE.value, missed_at=func.now())
            .returning(
                Milestone.id,
                Milestone.name,
                Milestone.due_date,
                Project.id.label("project_id"),
                Project.project_code,
                Project.name.label("project_name"),
                Project.assigned_officer_id,
            )
            .execution_options(synchronize_session=False)
        )
    ).all()

    for row in rows:
        await notify_milestone_overdue(
            db,
            project_id=row.project_id,
            project_code=row.project_code,
            project_name=row.project_name,
            milestone_name=row.name,
            due_date_label=row.due_date.strftime("%d %b %Y"),
            assigned_officer_id=row.assigned_officer_id,
        )
    await db.commit()

    for row in rows:
        _lifecycle_logger.info(
            "Milestone %s marked Missed/Overdue (project=%s, due=%s).",
            row.id,
            row.project_id,
            row.due_date,
        )
    return len(rows)


async def run_deadline_check(
    session_factory: async_sessionmaker[AsyncSession] = AsyncSessionLocal,
) -> None:
    """Scheduler tick: log failures and leave the next tick to retry."""
    try:
        async with session_factory() as db:
            count = await mark_overdue_milestones(db)
        _lifecycle_logger.info("Deadline check complete: %d milestone(s) now overdue.", count)
    except Exception:
        _lifecycle_logger.exception("Deadline check failed; retrying on the next tick.")


def build_scheduler(cfg: Settings) -> AsyncIOScheduler:
    """Build the scheduler: first check at startup, then every configured interval."""
    scheduler = AsyncIOScheduler(timezone=UTC)
    scheduler.add_job(
        run_deadline_check,
        trigger="interval",
        minutes=cfg.DEADLINE_CHECK_INTERVAL_MINUTES,
        id=DEADLINE_CHECK_JOB_ID,
        next_run_time=datetime.now(UTC),
        max_instances=1,
        coalesce=True,
        misfire_grace_time=None,
    )
    return scheduler
