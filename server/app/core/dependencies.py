import uuid
from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.security import decode_access_token
from app.db.session import get_db
from app.models.enums import UserRole
from app.models.user import User

bearer_scheme = HTTPBearer(auto_error=False)


async def get_current_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> User:
    """Authenticate Bearer JWT and resolve live `is_active` and `role` from PostgreSQL.

    Per TRD §8.2 (PDQ-08), the Server never trusts a stale JWT `role` claim alone:
    role changes and account deactivation take effect immediately on the next request.
    """
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise AppError(
            status_code=401,
            detail="Authentication credentials were not provided.",
            error_code="AUTH_REQUIRED",
        )

    payload = decode_access_token(credentials.credentials)

    try:
        user_id = uuid.UUID(str(payload["sub"]))
    except ValueError as exc:
        raise AppError(
            status_code=401,
            detail="Invalid authentication token subject.",
            error_code="INVALID_TOKEN",
        ) from exc

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()

    if user is None:
        raise AppError(
            status_code=401,
            detail="User account not found.",
            error_code="INVALID_TOKEN",
        )

    if not user.is_active:
        raise AppError(
            status_code=403,
            detail="Your account has been deactivated. Contact the Platform Admin.",
            error_code="ACCOUNT_DEACTIVATED",
        )

    request.state.user = user
    return user


def require_role(*allowed_roles: UserRole | str) -> Callable[..., User]:
    """Dependency factory enforcing live-DB RBAC against one or more allowed roles."""
    normalized_roles = frozenset(UserRole(role).value for role in allowed_roles)

    async def _role_guard(
        current_user: Annotated[User, Depends(get_current_user)],
    ) -> User:
        if current_user.role not in normalized_roles:
            raise AppError(
                status_code=403,
                detail="You do not have permission to perform this action.",
                error_code="FORBIDDEN_ROLE",
            )
        return current_user

    return _role_guard
