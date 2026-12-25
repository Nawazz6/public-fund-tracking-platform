import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_role
from app.db.session import get_db
from app.models.enums import UserRole
from app.models.user import User
from app.schemas.user import (
    UserCreateRequest,
    UserListResponse,
    UserPublic,
    UserStatusUpdateRequest,
    UserUpdateRequest,
)
from app.services.user_service import (
    create_user,
    get_user_by_id,
    list_users,
    set_user_status,
    update_user,
)

router = APIRouter(prefix="/admin/users", tags=["admin-users"])
_require_platform_admin = require_role(UserRole.PLATFORM_ADMIN)
PlatformAdminDep = Annotated[User, Depends(_require_platform_admin)]
DbSessionDep = Annotated[AsyncSession, Depends(get_db)]


@router.get("", response_model=UserListResponse)
async def admin_list_users(
    _admin: PlatformAdminDep,
    db: DbSessionDep,
    role: Annotated[UserRole | None, Query()] = None,
    is_active: Annotated[bool | None, Query()] = None,
    search: Annotated[str | None, Query(max_length=150)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> UserListResponse:
    """List user accounts with optional role/status/search filters and pagination."""
    users, total = await list_users(
        db,
        role=role,
        is_active=is_active,
        search=search,
        page=page,
        page_size=page_size,
    )
    return UserListResponse(
        items=[UserPublic.model_validate(u) for u in users],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post("", response_model=UserPublic, status_code=status.HTTP_201_CREATED)
async def admin_create_user(
    payload: UserCreateRequest,
    admin: PlatformAdminDep,
    db: DbSessionDep,
) -> UserPublic:
    """Create a new operational user account."""
    user = await create_user(db, payload=payload, actor=admin)
    return UserPublic.model_validate(user)


@router.get("/{user_id}", response_model=UserPublic)
async def admin_get_user(
    user_id: uuid.UUID,
    _admin: PlatformAdminDep,
    db: DbSessionDep,
) -> UserPublic:
    """Retrieve a single user account by UUID."""
    user = await get_user_by_id(db, user_id)
    return UserPublic.model_validate(user)


@router.patch("/{user_id}", response_model=UserPublic)
async def admin_update_user(
    user_id: uuid.UUID,
    payload: UserUpdateRequest,
    admin: PlatformAdminDep,
    db: DbSessionDep,
) -> UserPublic:
    """Update a user's full name, role, wallet address, active status, or password."""
    user = await update_user(db, user_id=user_id, payload=payload, actor=admin)
    return UserPublic.model_validate(user)


@router.patch("/{user_id}/status", response_model=UserPublic)
async def admin_set_user_status(
    user_id: uuid.UUID,
    payload: UserStatusUpdateRequest,
    admin: PlatformAdminDep,
    db: DbSessionDep,
) -> UserPublic:
    """Activate or deactivate a user account (TRD §10.2 / FRD-ADMIN-004)."""
    user = await set_user_status(
        db,
        user_id=user_id,
        is_active=payload.is_active,
        actor=admin,
    )
    return UserPublic.model_validate(user)
