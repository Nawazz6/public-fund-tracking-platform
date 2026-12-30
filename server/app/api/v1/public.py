"""Public website endpoints. They need no login and only ever read (Implementation Plan §27)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.schemas.public import (
    PublicAuditSummaryList,
    PublicOverview,
    PublicProgressHistory,
    PublicProjectDetail,
    PublicProjectList,
    PublicProjectStatus,
    PublicTimeline,
)
from app.services import public_service

router = APIRouter(prefix="/public", tags=["public"])

DbSessionDep = Annotated[AsyncSession, Depends(get_db)]
PageQuery = Annotated[int, Query(ge=1, le=100_000)]
LimitQuery = Annotated[int, Query(ge=1, le=50)]
TextQuery = Annotated[str | None, Query(max_length=100, pattern=r"^[^\x00]*$")]


@router.get("/overview", response_model=PublicOverview)
async def get_overview(db: DbSessionDep) -> PublicOverview:
    """Return totals for the home page and the filter choices."""
    return await public_service.get_overview(db)


@router.get("/projects", response_model=PublicProjectList)
async def list_projects(
    db: DbSessionDep,
    search: TextQuery = None,
    region: TextQuery = None,
    category: TextQuery = None,
    status: PublicProjectStatus | None = None,
    overdue: bool = False,
    page: PageQuery = 1,
    limit: LimitQuery = 12,
) -> PublicProjectList:
    """List Active and Completed projects, newest first."""
    return await public_service.list_projects(
        db,
        search=search,
        region=region,
        category=category,
        status=status,
        overdue=overdue,
        page=page,
        limit=limit,
    )


@router.get("/projects/{project_id}", response_model=PublicProjectDetail)
async def get_project(project_id: uuid.UUID, db: DbSessionDep) -> PublicProjectDetail:
    return await public_service.get_project(db, project_id)


@router.get("/projects/{project_id}/timeline", response_model=PublicTimeline)
async def get_timeline(
    project_id: uuid.UUID, db: DbSessionDep, page: PageQuery = 1, limit: LimitQuery = 20
) -> PublicTimeline:
    return await public_service.get_timeline(db, project_id, page=page, limit=limit)


@router.get("/projects/{project_id}/progress-history", response_model=PublicProgressHistory)
async def get_progress_history(project_id: uuid.UUID, db: DbSessionDep) -> PublicProgressHistory:
    return await public_service.get_progress_history(db, project_id)


@router.get("/projects/{project_id}/audit-summary", response_model=PublicAuditSummaryList)
async def get_audit_summary(project_id: uuid.UUID, db: DbSessionDep) -> PublicAuditSummaryList:
    return await public_service.get_audit_summaries(db, project_id)
