import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.blockchain.relayer import BlockchainRelayer, get_blockchain_relayer
from app.core.dependencies import require_role
from app.db.session import get_db
from app.models.enums import ProjectStatus, UserRole
from app.models.user import User
from app.schemas.project import (
    AssignOfficerRequest,
    BudgetAllocationRequest,
    OfficerOption,
    ProgressHistory,
    ProgressPoint,
    ProjectCreateRequest,
    ProjectListResponse,
    ProjectResponse,
    ProjectUpdateRequest,
)
from app.services import progress_history, project_service

router = APIRouter(prefix="/projects", tags=["projects"])

_require_gov_admin = require_role(UserRole.GOVERNMENT_ADMIN)
_require_project_reader = require_role(
    UserRole.GOVERNMENT_ADMIN,
    UserRole.DEPARTMENT_OFFICER,
    UserRole.CONTRACTOR,
    UserRole.AUDITOR,
)

GovAdminDep = Annotated[User, Depends(_require_gov_admin)]
ProjectReaderDep = Annotated[User, Depends(_require_project_reader)]
DbSessionDep = Annotated[AsyncSession, Depends(get_db)]
RelayerDep = Annotated[BlockchainRelayer, Depends(get_blockchain_relayer)]


@router.get("/officers", response_model=list[OfficerOption])
async def list_officers(
    _admin: GovAdminDep,
    db: DbSessionDep,
) -> list[OfficerOption]:
    """List active Department Officers eligible for project assignment."""
    return await project_service.list_assignable_officers(db)


@router.get("", response_model=ProjectListResponse)
async def list_projects(
    current_user: ProjectReaderDep,
    db: DbSessionDep,
    status_filter: Annotated[ProjectStatus | None, Query(alias="status")] = None,
    category: Annotated[str | None, Query(max_length=100)] = None,
    region_district: Annotated[str | None, Query(max_length=100)] = None,
    search: Annotated[str | None, Query(max_length=150)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> ProjectListResponse:
    """List infrastructure projects scoped to the caller's role."""
    items, total = await project_service.list_projects(
        db,
        current_user=current_user,
        status_filter=status_filter,
        category=category,
        region_district=region_district,
        search=search,
        page=page,
        page_size=page_size,
    )
    return ProjectListResponse(items=items, total=total, page=page, page_size=page_size)


@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
async def create_project(
    payload: ProjectCreateRequest,
    admin: GovAdminDep,
    db: DbSessionDep,
    relayer: RelayerDep,
) -> ProjectResponse:
    """Create a Draft infrastructure project and anchor ProjectCreated on-chain."""
    return await project_service.create_project(
        db, payload=payload, actor=admin, relayer=relayer
    )


@router.get("/{project_id}", response_model=ProjectResponse)
async def get_project(
    project_id: uuid.UUID,
    current_user: ProjectReaderDep,
    db: DbSessionDep,
) -> ProjectResponse:
    """Get role-scoped project details including computed utilization & progress metrics."""
    return await project_service.get_project_detail(
        db, project_id=project_id, current_user=current_user
    )


@router.get("/{project_id}/progress-history", response_model=ProgressHistory)
async def get_progress_history(
    project_id: uuid.UUID,
    current_user: ProjectReaderDep,
    db: DbSessionDep,
) -> ProgressHistory:
    """Return money released and work done over time, for the project chart."""
    project = await project_service.get_visible_project(
        db, project_id=project_id, current_user=current_user
    )
    points = await progress_history.get_progress_history(db, project)
    return ProgressHistory(items=[ProgressPoint.model_validate(point) for point in points])


@router.patch("/{project_id}", response_model=ProjectResponse)
async def update_project(
    project_id: uuid.UUID,
    payload: ProjectUpdateRequest,
    admin: GovAdminDep,
    db: DbSessionDep,
) -> ProjectResponse:
    """Update editable metadata fields on a Draft or Active project."""
    return await project_service.update_project(
        db, project_id=project_id, payload=payload, actor=admin
    )


@router.post("/{project_id}/budget", response_model=ProjectResponse)
@router.post(
    "/{project_id}/allocate-budget",
    response_model=ProjectResponse,
    include_in_schema=False,
)
async def allocate_budget(
    project_id: uuid.UUID,
    payload: BudgetAllocationRequest,
    admin: GovAdminDep,
    db: DbSessionDep,
    relayer: RelayerDep,
) -> ProjectResponse:
    """Allocate budget up to total_budget and anchor BudgetAllocated on-chain."""
    return await project_service.allocate_project_budget(
        db, project_id=project_id, payload=payload, actor=admin, relayer=relayer
    )


@router.post("/{project_id}/assign-officer", response_model=ProjectResponse)
@router.patch("/{project_id}/assign-officer", response_model=ProjectResponse)
async def assign_officer(
    project_id: uuid.UUID,
    payload: AssignOfficerRequest,
    admin: GovAdminDep,
    db: DbSessionDep,
) -> ProjectResponse:
    """Assign an active Department Officer (auto-activates project if budget is allocated)."""
    return await project_service.assign_project_officer(
        db, project_id=project_id, payload=payload, actor=admin
    )


@router.post("/{project_id}/complete", response_model=ProjectResponse)
async def complete_project(
    project_id: uuid.UUID,
    admin: GovAdminDep,
    db: DbSessionDep,
    relayer: RelayerDep,
) -> ProjectResponse:
    """Validate completion preconditions (PDQ-05), anchor ProjectCompleted, and close project."""
    return await project_service.complete_project(
        db, project_id=project_id, actor=admin, relayer=relayer
    )
