import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.notifications import service as notification_service
from app.schemas.notification import (
    NotificationListResponse,
    NotificationReadAllResponse,
    NotificationResponse,
    NotificationUnreadCountResponse,
)

router = APIRouter(prefix="/notifications", tags=["notifications"])

CurrentUserDep = Annotated[User, Depends(get_current_user)]
DbSessionDep = Annotated[AsyncSession, Depends(get_db)]


@router.get("", response_model=NotificationListResponse)
async def list_notifications(
    current_user: CurrentUserDep,
    db: DbSessionDep,
    page: Annotated[int, Query(ge=1)] = 1,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> NotificationListResponse:
    """List the current user's in-app notifications, newest first."""
    return await notification_service.list_notifications(
        db, user_id=current_user.id, page=page, limit=limit
    )


@router.get("/unread-count", response_model=NotificationUnreadCountResponse)
async def get_unread_count(
    current_user: CurrentUserDep, db: DbSessionDep
) -> NotificationUnreadCountResponse:
    """Return the current user's unread badge count."""
    return await notification_service.get_unread_count(db, user_id=current_user.id)


@router.patch("/read-all", response_model=NotificationReadAllResponse)
async def mark_all_notifications_read(
    current_user: CurrentUserDep, db: DbSessionDep
) -> NotificationReadAllResponse:
    """Mark every unread notification of the current user as read."""
    return await notification_service.mark_all_read(db, user_id=current_user.id)


@router.patch("/{notification_id}/read", response_model=NotificationResponse)
async def mark_notification_read(
    notification_id: uuid.UUID, current_user: CurrentUserDep, db: DbSessionDep
) -> NotificationResponse:
    """Mark one of the current user's notifications as read."""
    return await notification_service.mark_read(
        db, notification_id=notification_id, user_id=current_user.id
    )
