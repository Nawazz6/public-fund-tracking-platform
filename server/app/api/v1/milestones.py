import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.blockchain.relayer import BlockchainRelayer, get_blockchain_relayer
from app.core.dependencies import require_role
from app.db.session import get_db
from app.models.enums import UserRole
from app.models.user import User
from app.schemas.milestone import (
    MilestoneCreateRequest,
    MilestoneListResponse,
    MilestoneResponse,
    ProgressEntryResponse,
    ProgressUpdateRequest,
)
from app.services import milestone_service

router = APIRouter(tags=["milestones"])

_require_officer = require_role(UserRole.DEPARTMENT_OFFICER)
_require_milestone_reader = require_role(
    UserRole.GOVERNMENT_ADMIN,
    UserRole.DEPARTMENT_OFFICER,
    UserRole.CONTRACTOR,
    UserRole.AUDITOR,
)

OfficerDep = Annotated[User, Depends(_require_officer)]
MilestoneReaderDep = Annotated[User, Depends(_require_milestone_reader)]
DbSessionDep = Annotated[AsyncSession, Depends(get_db)]
RelayerDep = Annotated[BlockchainRelayer, Depends(get_blockchain_relayer)]


@router.get("/projects/{project_id}/milestones", response_model=MilestoneListResponse)
async def list_project_milestones(
    project_id: uuid.UUID,
    current_user: MilestoneReaderDep,
    db: DbSessionDep,
) -> MilestoneListResponse:
    """List milestones and physical progress rollups for a visible project."""
    return await milestone_service.list_project_milestones(
        db, project_id=project_id, current_user=current_user
    )


@router.post(
    "/projects/{project_id}/milestones",
    response_model=MilestoneResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_milestone(
    project_id: uuid.UUID,
    payload: MilestoneCreateRequest,
    officer: OfficerDep,
    db: DbSessionDep,
    relayer: RelayerDep,
    background_tasks: BackgroundTasks,
) -> MilestoneResponse:
    """Define a milestone on an Active project and anchor MilestoneDefined on-chain."""
    return await milestone_service.create_milestone(
        db,
        project_id=project_id,
        payload=payload,
        actor=officer,
        relayer=relayer,
        background_tasks=background_tasks,
    )


@router.get("/milestones/{milestone_id}", response_model=MilestoneResponse)
async def get_milestone(
    milestone_id: uuid.UUID,
    current_user: MilestoneReaderDep,
    db: DbSessionDep,
) -> MilestoneResponse:
    """Retrieve a single milestone and its current physical progress summary."""
    return await milestone_service.get_milestone_detail(
        db, milestone_id=milestone_id, current_user=current_user
    )


@router.get(
    "/milestones/{milestone_id}/progress",
    response_model=list[ProgressEntryResponse],
)
async def list_milestone_progress(
    milestone_id: uuid.UUID,
    current_user: MilestoneReaderDep,
    db: DbSessionDep,
) -> list[ProgressEntryResponse]:
    """List chronological physical progress inspection history for a milestone."""
    return await milestone_service.list_milestone_progress(
        db, milestone_id=milestone_id, current_user=current_user
    )


@router.post(
    "/milestones/{milestone_id}/progress",
    response_model=ProgressEntryResponse,
    status_code=status.HTTP_201_CREATED,
)
async def record_physical_progress(
    milestone_id: uuid.UUID,
    payload: ProgressUpdateRequest,
    officer: OfficerDep,
    db: DbSessionDep,
) -> ProgressEntryResponse:
    """Record a monotonic physical progress update (Department Officer only)."""
    return await milestone_service.record_physical_progress(
        db, milestone_id=milestone_id, payload=payload, actor=officer
    )


@router.post("/milestones/{milestone_id}/complete", response_model=MilestoneResponse)
async def complete_milestone(
    milestone_id: uuid.UUID,
    officer: OfficerDep,
    db: DbSessionDep,
) -> MilestoneResponse:
    """Mark an Active or Missed/Overdue milestone Completed in PostgreSQL (Officer only)."""
    return await milestone_service.complete_milestone(
        db, milestone_id=milestone_id, actor=officer
    )
