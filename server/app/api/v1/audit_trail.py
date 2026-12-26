import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_role
from app.core.exceptions import AppError
from app.db.session import get_db
from app.models.blockchain_event import BlockchainEvent
from app.models.enums import UserRole
from app.models.project import Project
from app.models.user import User
from app.schemas.audit_trail import AuditTrailEventItem, AuditTrailResponse

router = APIRouter(prefix="/projects", tags=["audit-trail"])

# PDQ-07: Platform Admin (ACT-01) has no access to project financial / audit trail workflows.
_require_project_reader = require_role(
    UserRole.GOVERNMENT_ADMIN,
    UserRole.DEPARTMENT_OFFICER,
    UserRole.CONTRACTOR,
    UserRole.AUDITOR,
)
ProjectReaderDep = Annotated[User, Depends(_require_project_reader)]
DbSessionDep = Annotated[AsyncSession, Depends(get_db)]


@router.get("/{project_id}/audit-trail", response_model=AuditTrailResponse)
async def get_project_audit_trail(
    project_id: uuid.UUID,
    _current_user: ProjectReaderDep,
    db: DbSessionDep,
    event_type: Annotated[str | None, Query(max_length=50)] = None,
    order: Annotated[Literal["asc", "desc"], Query()] = "asc",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
) -> AuditTrailResponse:
    """Return indexed on-chain audit events for a project from PostgreSQL (TRD §14.3)."""
    project = (
        await db.execute(select(Project).where(Project.id == project_id))
    ).scalar_one_or_none()
    if project is None:
        raise AppError(
            status_code=404,
            detail="Project not found.",
            error_code="PROJECT_NOT_FOUND",
        )

    stmt = select(BlockchainEvent).where(BlockchainEvent.project_id == project_id)
    count_stmt = (
        select(func.count())
        .select_from(BlockchainEvent)
        .where(BlockchainEvent.project_id == project_id)
    )

    if event_type:
        stmt = stmt.where(BlockchainEvent.event_type == event_type.strip())
        count_stmt = count_stmt.where(BlockchainEvent.event_type == event_type.strip())

    total = int((await db.execute(count_stmt)).scalar_one())

    if order == "desc":
        stmt = stmt.order_by(
            BlockchainEvent.block_number.desc(),
            BlockchainEvent.log_index.desc(),
        )
    else:
        stmt = stmt.order_by(
            BlockchainEvent.block_number.asc(),
            BlockchainEvent.log_index.asc(),
        )

    offset = (page - 1) * page_size
    events = (await db.execute(stmt.offset(offset).limit(page_size))).scalars().all()

    return AuditTrailResponse(
        project_id=project.id,
        project_on_chain_id=project.on_chain_id,
        project_name=project.name,
        project_currency=project.currency,
        items=[AuditTrailEventItem.model_validate(event) for event in events],
        total=total,
        page=page,
        page_size=page_size,
    )
