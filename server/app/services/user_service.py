import uuid

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.logging import get_stream_logger
from app.core.security import hash_password, verify_password
from app.models.enums import UserRole
from app.models.user import User
from app.schemas.user import UserCreateRequest, UserUpdateRequest

_lifecycle_logger = get_stream_logger("app.lifecycle")


async def authenticate_user(db: AsyncSession, *, email: str, password: str) -> User:
    """Validate credentials against PostgreSQL and ensure the account is active."""
    normalized_email = email.strip().lower()
    result = await db.execute(select(User).where(User.email == normalized_email))
    user = result.scalar_one_or_none()

    if user is None or not verify_password(password, user.password_hash):
        raise AppError(
            status_code=401,
            detail="Invalid email or password.",
            error_code="INVALID_CREDENTIALS",
        )

    if not user.is_active:
        raise AppError(
            status_code=403,
            detail="Your account has been deactivated. Contact the Platform Admin.",
            error_code="ACCOUNT_DEACTIVATED",
        )

    return user


async def get_user_by_id(db: AsyncSession, user_id: uuid.UUID) -> User:
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if user is None:
        raise AppError(
            status_code=404,
            detail="User not found.",
            error_code="USER_NOT_FOUND",
        )
    return user


async def list_users(
    db: AsyncSession,
    *,
    role: UserRole | None = None,
    is_active: bool | None = None,
    search: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[User], int]:
    """List users with optional role, active status, search filters, and pagination."""
    stmt = select(User)
    count_stmt = select(func.count()).select_from(User)

    if role is not None:
        stmt = stmt.where(User.role == role.value)
        count_stmt = count_stmt.where(User.role == role.value)

    if is_active is not None:
        stmt = stmt.where(User.is_active.is_(is_active))
        count_stmt = count_stmt.where(User.is_active.is_(is_active))

    if search:
        term = f"%{search.strip()}%"
        search_filter = or_(User.full_name.ilike(term), User.email.ilike(term))
        stmt = stmt.where(search_filter)
        count_stmt = count_stmt.where(search_filter)

    total = int((await db.execute(count_stmt)).scalar_one())
    offset = (page - 1) * page_size
    rows = (
        await db.execute(
            stmt.order_by(User.created_at.desc(), User.email.asc())
            .offset(offset)
            .limit(page_size)
        )
    ).scalars().all()
    return list(rows), total


async def _count_active_platform_admins(
    db: AsyncSession, *, exclude_user_id: uuid.UUID | None = None
) -> int:
    stmt = (
        select(func.count())
        .select_from(User)
        .where(User.role == UserRole.PLATFORM_ADMIN.value, User.is_active.is_(True))
    )
    if exclude_user_id is not None:
        stmt = stmt.where(User.id != exclude_user_id)
    return int((await db.execute(stmt)).scalar_one())


async def create_user(
    db: AsyncSession,
    *,
    payload: UserCreateRequest,
    actor: User,
) -> User:
    """Create a new operational user account (FRD-ADMIN-001 / FRD-ASS-06)."""
    if payload.role == UserRole.PLATFORM_ADMIN:
        raise AppError(
            status_code=400,
            detail="Platform Admin accounts must be provisioned through the bootstrap script.",
            error_code="ROLE_NOT_CREATABLE",
        )

    existing = (
        await db.execute(select(User.id).where(User.email == payload.email))
    ).scalar_one_or_none()
    if existing is not None:
        raise AppError(
            status_code=409,
            detail="Email already registered.",
            error_code="EMAIL_ALREADY_EXISTS",
        )

    user = User(
        email=payload.email,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name,
        role=payload.role.value,
        wallet_address=payload.wallet_address,
        is_active=True,
    )
    db.add(user)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise AppError(
            status_code=409,
            detail="Email already registered.",
            error_code="EMAIL_ALREADY_EXISTS",
        ) from exc

    await db.refresh(user)
    _lifecycle_logger.info(
        "Admin %s created user %s with role %s.",
        actor.id,
        user.id,
        user.role,
    )
    return user


async def update_user(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    payload: UserUpdateRequest,
    actor: User,
) -> User:
    """Update a user's profile, role, wallet address, active status, or password."""
    user = await get_user_by_id(db, user_id)

    will_deactivate = payload.is_active is False and user.is_active
    will_demote_admin = (
        payload.role is not None
        and user.role == UserRole.PLATFORM_ADMIN.value
        and payload.role != UserRole.PLATFORM_ADMIN
    )

    if will_deactivate and user.id == actor.id:
        raise AppError(
            status_code=400,
            detail="You cannot deactivate your own account.",
            error_code="CANNOT_DEACTIVATE_SELF",
        )

    if (will_deactivate or will_demote_admin) and user.role == UserRole.PLATFORM_ADMIN.value:
        remaining_admins = await _count_active_platform_admins(db, exclude_user_id=user.id)
        if remaining_admins == 0:
            raise AppError(
                status_code=400,
                detail="Cannot deactivate or demote the only remaining active Platform Admin.",
                error_code="LAST_ADMIN_REQUIRED",
            )

    fields_set = payload.model_fields_set

    if "full_name" in fields_set and payload.full_name is not None:
        user.full_name = payload.full_name
    if "role" in fields_set and payload.role is not None:
        user.role = payload.role.value
    if "wallet_address" in fields_set:
        user.wallet_address = payload.wallet_address
    if "is_active" in fields_set and payload.is_active is not None:
        user.is_active = payload.is_active
    if "password" in fields_set and payload.password is not None:
        user.password_hash = hash_password(payload.password)

    await db.commit()
    await db.refresh(user)
    _lifecycle_logger.info(
        "Admin %s updated user %s (role=%s, is_active=%s).",
        actor.id,
        user.id,
        user.role,
        user.is_active,
    )
    return user


async def set_user_status(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    is_active: bool,
    actor: User,
) -> User:
    """Toggle a user's active/deactivated status (FRD-ADMIN-004)."""
    return await update_user(
        db,
        user_id=user_id,
        payload=UserUpdateRequest(is_active=is_active),
        actor=actor,
    )
