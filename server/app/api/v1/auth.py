from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user
from app.core.logging import get_stream_logger
from app.core.security import create_access_token
from app.db.session import get_db
from app.models.enums import UserRole
from app.models.user import User
from app.schemas.auth import LoginRequest, LoginResponse, LogoutResponse
from app.schemas.user import UserPublic
from app.services.user_service import authenticate_user

router = APIRouter(prefix="/auth", tags=["authentication"])
_lifecycle_logger = get_stream_logger("app.lifecycle")


@router.post("/login", response_model=LoginResponse)
async def login(
    payload: LoginRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> LoginResponse:
    """Authenticate with email and password and issue a 60-minute HS256 JWT."""
    user = await authenticate_user(db, email=payload.email, password=payload.password)
    access_token, expires_in = create_access_token(
        user_id=user.id,
        email=user.email,
        role=user.role,
        full_name=user.full_name,
    )
    _lifecycle_logger.info("User %s (%s) signed in.", user.id, user.role)
    return LoginResponse(
        access_token=access_token,
        token_type="bearer",
        expires_in=expires_in,
        role=UserRole(user.role),
        user=UserPublic.model_validate(user),
    )


@router.get("/me", response_model=UserPublic)
async def get_me(
    current_user: Annotated[User, Depends(get_current_user)],
) -> UserPublic:
    """Return the authenticated user's live PostgreSQL profile."""
    return UserPublic.model_validate(current_user)


@router.post("/logout", response_model=LogoutResponse)
async def logout(
    current_user: Annotated[User, Depends(get_current_user)],
) -> LogoutResponse:
    """Stateless logout acknowledgement (Client clears stored JWT)."""
    _lifecycle_logger.info("User %s signed out.", current_user.id)
    return LogoutResponse()
