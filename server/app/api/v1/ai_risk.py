import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_role
from app.core.exceptions import AppError
from app.db.session import get_db
from app.models.enums import InvestigationStatus, UserRole
from app.models.user import User
from app.schemas.ai_risk import AIFlagDetail, AIFlagListResponse
from app.services import ai_flag_service

router = APIRouter(prefix="/ai-risk", tags=["ai-risk"])

DbSessionDep = Annotated[AsyncSession, Depends(get_db)]
FlagReaderDep = Annotated[
    User, Depends(require_role(UserRole.AUDITOR, UserRole.GOVERNMENT_ADMIN))
]


@router.get("/flags", response_model=AIFlagListResponse)
async def list_ai_flags(
    reader: FlagReaderDep,
    db: DbSessionDep,
    status: InvestigationStatus | None = None,
    project_id: uuid.UUID | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> AIFlagListResponse:
    """List AI risk flags, highest risk first.

    A Government Admin may only list one project's flags, to link one to an escalation.
    """
    if reader.role != UserRole.AUDITOR.value and project_id is None:
        raise AppError(
            status_code=403,
            detail="Only an Auditor can list the flags of every project.",
            error_code="FORBIDDEN_ROLE",
        )
    return await ai_flag_service.list_flags(
        db, status=status, project_id=project_id, page=page, limit=limit
    )


@router.get("/flags/{flag_id}", response_model=AIFlagDetail)
async def get_ai_flag(flag_id: uuid.UUID, _: FlagReaderDep, db: DbSessionDep) -> AIFlagDetail:
    """Return one flag with its score, contributing factors and disclaimer."""
    return await ai_flag_service.get_flag(db, flag_id)
