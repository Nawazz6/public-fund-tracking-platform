"""In-app notification delivery and inbox queries (TRD §19, Implementation Plan §24).

Every `notify_*` helper is non-blocking: a failure is logged and swallowed so it can never
break the lifecycle operation that triggered it. Call them only after that operation has
committed (or pass `commit=False` to stage alerts inside the caller's own transaction).
"""

import contextlib
import uuid
from collections.abc import Collection
from decimal import Decimal

from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.logging import get_stream_logger
from app.models.enums import NotificationEventType, UserRole
from app.models.fund_release import FundRelease
from app.models.milestone import Milestone
from app.models.notification import Notification
from app.models.project import Project
from app.models.user import User
from app.schemas.notification import (
    NotificationListResponse,
    NotificationReadAllResponse,
    NotificationResponse,
    NotificationUnreadCountResponse,
)

_lifecycle_logger = get_stream_logger("app.lifecycle")


async def _deliver(
    db: AsyncSession,
    *,
    event_type: NotificationEventType,
    title: str,
    message: str,
    link_url: str | None,
    user_ids: Collection[uuid.UUID | None] = (),
    role: UserRole | None = None,
    commit: bool = True,
) -> int:
    """Insert one notification per active recipient inside a savepoint; never raises.

    Recipients are the active users in `user_ids` plus every active user holding `role`.
    Returns the number of notifications created (0 on failure or without recipients).
    """
    try:
        async with db.begin_nested():
            conditions = [User.id.in_([uid for uid in user_ids if uid is not None])]
            if role is not None:
                conditions.append(User.role == role.value)
            recipient_ids = (
                await db.execute(
                    select(User.id).where(User.is_active.is_(True), or_(*conditions))
                )
            ).scalars().all()
            db.add_all(
                Notification(
                    user_id=recipient_id,
                    event_type=event_type.value,
                    title=title,
                    message=message,
                    link_url=link_url,
                )
                for recipient_id in recipient_ids
            )
            await db.flush()
        if commit:
            await db.commit()
    except Exception:
        _lifecycle_logger.exception(
            "Notification delivery failed (event=%s, link=%s).", event_type.value, link_url
        )
        if commit:
            with contextlib.suppress(Exception):
                await db.rollback()
        return 0

    if not recipient_ids:
        _lifecycle_logger.warning(
            "Notification has no active recipient (event=%s, link=%s).",
            event_type.value,
            link_url,
        )
    return len(recipient_ids)


def _money(project: Project, amount: Decimal) -> str:
    return f"{project.currency} {amount:,.2f}"


async def notify_fund_submitted(
    db: AsyncSession, *, release: FundRelease, project: Project, milestone: Milestone
) -> int:
    """Tell the assigned Department Officer that a fund release needs verification."""
    return await _deliver(
        db,
        event_type=NotificationEventType.FUND_SUBMITTED,
        title="Fund release awaiting verification",
        message=(
            f"{_money(project, release.requested_amount)} was requested for milestone "
            f"'{milestone.name}' on {project.project_code} ({project.name})."
        ),
        link_url="/releases/review",
        user_ids=[project.assigned_officer_id],
    )


async def notify_fund_verified(
    db: AsyncSession, *, release: FundRelease, project: Project, milestone: Milestone
) -> int:
    """Tell every active Government Admin that a verified release awaits a decision."""
    return await _deliver(
        db,
        event_type=NotificationEventType.FUND_VERIFIED,
        title="Fund release awaiting your decision",
        message=(
            f"The Officer verified {_money(project, release.requested_amount)} for milestone "
            f"'{milestone.name}' on {project.project_code} ({project.name}). "
            f"Officer recommendation: {release.officer_recommendation}."
        ),
        link_url="/releases/review",
        role=UserRole.GOVERNMENT_ADMIN,
    )


async def notify_fund_approved(
    db: AsyncSession, *, release: FundRelease, project: Project, milestone: Milestone
) -> int:
    """Tell the submitting Contractor that their fund release was approved."""
    return await _deliver(
        db,
        event_type=NotificationEventType.FUND_APPROVED,
        title="Fund release approved",
        message=(
            f"{_money(project, release.approved_amount)} was approved for milestone "
            f"'{milestone.name}' on {project.project_code} ({project.name})."
        ),
        link_url=f"/projects/{project.id}/manage?tab=finances",
        user_ids=[release.contractor_id],
    )


async def notify_fund_rejected(
    db: AsyncSession, *, release: FundRelease, project: Project, milestone: Milestone
) -> int:
    """Tell the submitting Contractor that their release was rejected, and why."""
    return await _deliver(
        db,
        event_type=NotificationEventType.FUND_REJECTED,
        title="Fund release rejected",
        message=(
            f"{_money(project, release.requested_amount)} for milestone '{milestone.name}' on "
            f"{project.project_code} ({project.name}) was rejected. "
            f"Reason: {release.rejection_reason}"
        ),
        link_url=f"/releases/submit?projectId={project.id}&milestoneId={milestone.id}",
        user_ids=[release.contractor_id],
    )


async def notify_ai_flag(
    db: AsyncSession,
    *,
    flag_id: uuid.UUID,
    project_code: str,
    project_name: str,
    risk_score: int,
) -> int:
    """Tell every active Auditor about a new AI risk flag (called by Phase 13)."""
    return await _deliver(
        db,
        event_type=NotificationEventType.AI_FLAG,
        title="AI flagged a project for review",
        message=(
            f"{project_code} ({project_name}) was flagged with a risk score of "
            f"{risk_score}/100. This is a prompt for human review, not a finding."
        ),
        link_url=f"/auditor/investigate/{flag_id}",
        role=UserRole.AUDITOR,
    )


async def notify_escalation(
    db: AsyncSession,
    *,
    escalation_id: uuid.UUID,
    project_code: str,
    project_name: str,
    reason: str,
    flag_id: uuid.UUID | None = None,
) -> int:
    """Tell every active Auditor about a Government Admin escalation."""
    return await _deliver(
        db,
        event_type=NotificationEventType.ESCALATION,
        title="Concern escalated for audit",
        message=f"{project_code} ({project_name}) was escalated. Reason: {reason}",
        link_url=(
            f"/auditor/investigate/{flag_id}"
            if flag_id
            else f"/auditor/escalations/{escalation_id}"
        ),
        role=UserRole.AUDITOR,
    )


async def notify_audit_finding(
    db: AsyncSession,
    *,
    finding_id: uuid.UUID,
    project_code: str,
    project_name: str,
    outcome: str,
) -> int:
    """Tell every active Government Admin that an Auditor concluded a case."""
    return await _deliver(
        db,
        event_type=NotificationEventType.AUDIT_FINDING,
        title="Auditor recorded a finding",
        message=f"{project_code} ({project_name}) was investigated. Outcome: {outcome}.",
        link_url=f"/findings/{finding_id}",
        role=UserRole.GOVERNMENT_ADMIN,
    )


async def notify_milestone_overdue(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    project_code: str,
    project_name: str,
    milestone_name: str,
    due_date_label: str,
    assigned_officer_id: uuid.UUID | None,
) -> int:
    """Stage overdue alerts for the assigned Officer and Government Admins (no commit)."""
    return await _deliver(
        db,
        event_type=NotificationEventType.MILESTONE_OVERDUE,
        title="Milestone overdue",
        message=(
            f"Milestone '{milestone_name}' on {project_code} ({project_name}) "
            f"passed its due date of {due_date_label} without being completed."
        ),
        link_url=f"/projects/{project_id}/manage?tab=milestones",
        user_ids=[assigned_officer_id],
        role=UserRole.GOVERNMENT_ADMIN,
        commit=False,
    )


async def _count(db: AsyncSession, *conditions) -> int:
    stmt = select(func.count()).select_from(Notification).where(*conditions)
    return int((await db.execute(stmt)).scalar_one())


async def get_unread_count(
    db: AsyncSession, *, user_id: uuid.UUID
) -> NotificationUnreadCountResponse:
    return NotificationUnreadCountResponse(
        unread_count=await _count(
            db, Notification.user_id == user_id, Notification.is_read.is_(False)
        )
    )


async def list_notifications(
    db: AsyncSession, *, user_id: uuid.UUID, page: int, limit: int
) -> NotificationListResponse:
    """Return the user's own notifications, newest first."""
    rows = (
        await db.execute(
            select(Notification)
            .where(Notification.user_id == user_id)
            .order_by(Notification.created_at.desc(), Notification.id.desc())
            .offset((page - 1) * limit)
            .limit(limit)
        )
    ).scalars().all()
    return NotificationListResponse(
        items=[NotificationResponse.model_validate(row) for row in rows],
        total=await _count(db, Notification.user_id == user_id),
        unread_count=(await get_unread_count(db, user_id=user_id)).unread_count,
        page=page,
        limit=limit,
    )


async def mark_read(
    db: AsyncSession, *, notification_id: uuid.UUID, user_id: uuid.UUID
) -> NotificationResponse:
    """Mark one of the user's own notifications as read (idempotent)."""
    notification = (
        await db.execute(
            select(Notification).where(
                Notification.id == notification_id, Notification.user_id == user_id
            )
        )
    ).scalar_one_or_none()
    if notification is None:
        raise AppError(
            status_code=404,
            detail="Notification not found.",
            error_code="NOTIFICATION_NOT_FOUND",
        )
    if not notification.is_read:
        notification.is_read = True
        await db.commit()
    return NotificationResponse.model_validate(notification)


async def mark_all_read(
    db: AsyncSession, *, user_id: uuid.UUID
) -> NotificationReadAllResponse:
    """Mark all of the user's own unread notifications as read."""
    result = await db.execute(
        update(Notification)
        .where(Notification.user_id == user_id, Notification.is_read.is_(False))
        .values(is_read=True)
    )
    await db.commit()
    return NotificationReadAllResponse(updated_count=result.rowcount)
