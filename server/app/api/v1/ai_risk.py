import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_role
from app.db.session import get_db
from app.models.enums import InvestigationStatus, UserRole
from app.models.user import User
from app.schemas.ai_risk import AIFlagDetail, AIFlagListResponse
from app.services import ai_flag_service

router = APIRouter(prefix="/ai-risk", tags=["ai-risk"])

DbSessionDep = Annotated[AsyncSession, Depends(get_db)]
AuditorDep = Annotated[User, Depends(require_role(UserRole.AUDITOR))]
FlagReaderDep = Annotated[
    User, Depends(require_role(UserRole.AUDITOR, UserRole.GOVERNMENT_ADMIN))
]


@router.get("/flags", response_model=AIFlagListResponse)
async def list_ai_flags(
    _: AuditorDep,
    db: DbSessionDep,
    status: InvestigationStatus | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> AIFlagListResponse:
    """List AI risk flags, highest risk first."""
    return await ai_flag_service.list_flags(db, status=status, page=page, limit=limit)


@router.get("/flags/{flag_id}", response_model=AIFlagDetail)
async def get_ai_flag(flag_id: uuid.UUID, _: FlagReaderDep, db: DbSessionDep) -> AIFlagDetail:
    """Return one flag with its score, contributing factors and disclaimer."""
    return await ai_flag_service.get_flag(db, flag_id)
