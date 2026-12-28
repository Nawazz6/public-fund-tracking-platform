import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import AppError
from app.models.ai_flag import AIFlag
from app.models.enums import InvestigationStatus
from app.schemas.ai_risk import AIFlagDetail, AIFlagListResponse, AIFlagSummary
from app.services.investigation_service import get_flag_context


async def list_flags(
    db: AsyncSession,
    *,
    status: InvestigationStatus | None,
    page: int,
    limit: int,
    project_id: uuid.UUID | None = None,
) -> AIFlagListResponse:
    """List AI flags, highest risk first (TRD §10.2)."""
    conditions = [AIFlag.status == status.value] if status is not None else []
    if project_id is not None:
        conditions.append(AIFlag.project_id == project_id)
    total = (
        await db.execute(select(func.count()).select_from(AIFlag).where(*conditions))
    ).scalar_one()
    flags = (
        await db.execute(
            select(AIFlag)
            .options(selectinload(AIFlag.project))
            .where(*conditions)
            .order_by(AIFlag.risk_score.desc(), AIFlag.created_at.desc(), AIFlag.id)
            .offset((page - 1) * limit)
            .limit(limit)
        )
    ).scalars().all()
    return AIFlagListResponse(
        items=[AIFlagSummary.model_validate(flag) for flag in flags],
        total=total,
        page=page,
        limit=limit,
    )


async def get_flag(db: AsyncSession, flag_id: uuid.UUID) -> AIFlagDetail:
    """Return one flag with its explanation. Viewing never changes its status."""
    flag = (
        await db.execute(
            select(AIFlag)
            .options(selectinload(AIFlag.project))
            .where(AIFlag.id == flag_id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if flag is None:
        raise AppError(
            status_code=404, detail="AI risk flag not found.", error_code="AI_FLAG_NOT_FOUND"
        )
    detail = AIFlagDetail.model_validate(flag)
    escalations, finding = await get_flag_context(db, flag_id)
    return detail.model_copy(update={"escalations": escalations, "finding": finding})
