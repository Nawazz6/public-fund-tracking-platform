from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.logging import get_stream_logger
from app.core.security import hash_password
from app.models.enums import UserRole
from app.models.user import User

_lifecycle_logger = get_stream_logger("app.lifecycle")


async def ensure_initial_platform_admin(
    db: AsyncSession,
    *,
    app_settings: Settings | None = None,
) -> tuple[User, bool]:
    """Idempotently provision the initial Platform Admin account.

    Returns `(user, created)`. If an account with the configured email or any active
    Platform Admin already exists, returns it without modifying existing credentials.
    """
    cfg = app_settings or get_settings()
    email = cfg.BOOTSTRAP_ADMIN_EMAIL.strip().lower()

    existing_by_email = (
        await db.execute(select(User).where(User.email == email))
    ).scalar_one_or_none()
    if existing_by_email is not None:
        return existing_by_email, False

    existing_admin = (
        await db.execute(
            select(User)
            .where(User.role == UserRole.PLATFORM_ADMIN.value)
            .order_by(User.created_at.asc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if existing_admin is not None:
        return existing_admin, False

    admin = User(
        email=email,
        password_hash=hash_password(cfg.BOOTSTRAP_ADMIN_PASSWORD),
        full_name=cfg.BOOTSTRAP_ADMIN_NAME.strip(),
        role=UserRole.PLATFORM_ADMIN.value,
        is_active=True,
    )
    db.add(admin)
    await db.commit()
    await db.refresh(admin)
    _lifecycle_logger.info(
        "Bootstrapped initial Platform Admin account (%s).",
        admin.email,
    )
    return admin, True
