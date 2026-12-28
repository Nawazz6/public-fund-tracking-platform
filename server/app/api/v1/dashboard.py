"""One dashboard endpoint per role (Implementation Plan §28)."""

import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.model_loader import get_risk_model
from app.blockchain.relayer import get_blockchain_relayer
from app.core.dependencies import require_role
from app.db.session import get_db
from app.models.enums import UserRole
from app.models.user import User
from app.schemas.dashboard import (
    AuditorDashboard,
    ContractorDashboard,
    GovernmentDashboard,
    OfficerDashboard,
    PlatformDashboard,
    SystemStatus,
)
from app.services import dashboard_service

router = APIRouter(prefix="/dashboard", tags=["dashboard"])

DbSessionDep = Annotated[AsyncSession, Depends(get_db)]
BLOCKCHAIN_CHECK_SECONDS = 3


async def get_system_status() -> SystemStatus:
    """Check the parts the Server depends on. A failed check is reported, never raised."""
    try:
        client = get_blockchain_relayer().contract_client
        blockchain = await asyncio.wait_for(
            asyncio.to_thread(client.is_connected), BLOCKCHAIN_CHECK_SECONDS
        )
    except Exception:
        blockchain = False
    # Signing in already needed the database, so reaching this point proves it works
    return SystemStatus(
        database=True, blockchain=blockchain, ai_model=get_risk_model() is not None
    )


@router.get("/government", response_model=GovernmentDashboard)
async def government_dashboard(
    _: Annotated[User, Depends(require_role(UserRole.GOVERNMENT_ADMIN))], db: DbSessionDep
) -> GovernmentDashboard:
    return await dashboard_service.get_government_dashboard(db)


@router.get("/officer", response_model=OfficerDashboard)
async def officer_dashboard(
    officer: Annotated[User, Depends(require_role(UserRole.DEPARTMENT_OFFICER))],
    db: DbSessionDep,
) -> OfficerDashboard:
    return await dashboard_service.get_officer_dashboard(db, officer)


@router.get("/contractor", response_model=ContractorDashboard)
async def contractor_dashboard(
    contractor: Annotated[User, Depends(require_role(UserRole.CONTRACTOR))], db: DbSessionDep
) -> ContractorDashboard:
    return await dashboard_service.get_contractor_dashboard(db, contractor)


@router.get("/auditor", response_model=AuditorDashboard)
async def auditor_dashboard(
    _: Annotated[User, Depends(require_role(UserRole.AUDITOR))], db: DbSessionDep
) -> AuditorDashboard:
    return await dashboard_service.get_auditor_dashboard(db)


@router.get("/platform", response_model=PlatformDashboard)
async def platform_dashboard(
    _: Annotated[User, Depends(require_role(UserRole.PLATFORM_ADMIN))],
    db: DbSessionDep,
    system: Annotated[SystemStatus, Depends(get_system_status)],
) -> PlatformDashboard:
    return await dashboard_service.get_platform_dashboard(db, system)
