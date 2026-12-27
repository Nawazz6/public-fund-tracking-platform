import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.blockchain.relayer import BlockchainRelayer, get_blockchain_relayer
from app.blockchain.verifier import WalletTransactionVerifier, get_wallet_verifier
from app.core.dependencies import require_role
from app.db.session import get_db
from app.ipfs.pinata import IPFSStorageService, get_ipfs_service
from app.models.enums import FundReleaseStatus, UserRole
from app.models.user import User
from app.schemas.fund_release import (
    FundReleaseCreateRequest,
    FundReleaseListResponse,
    FundReleaseRejectRequest,
    FundReleaseResponse,
    FundReleaseVerifyRequest,
)
from app.services import fund_release_service

router = APIRouter(tags=["fund-releases"])

_require_contractor = require_role(UserRole.CONTRACTOR)
_require_officer = require_role(UserRole.DEPARTMENT_OFFICER)
_require_gov_admin = require_role(UserRole.GOVERNMENT_ADMIN)
_require_release_reader = require_role(
    UserRole.GOVERNMENT_ADMIN,
    UserRole.DEPARTMENT_OFFICER,
    UserRole.CONTRACTOR,
    UserRole.AUDITOR,
)

ContractorDep = Annotated[User, Depends(_require_contractor)]
OfficerDep = Annotated[User, Depends(_require_officer)]
GovAdminDep = Annotated[User, Depends(_require_gov_admin)]
ReleaseReaderDep = Annotated[User, Depends(_require_release_reader)]
DbSessionDep = Annotated[AsyncSession, Depends(get_db)]
RelayerDep = Annotated[BlockchainRelayer, Depends(get_blockchain_relayer)]
VerifierDep = Annotated[WalletTransactionVerifier, Depends(get_wallet_verifier)]
IPFSServiceDep = Annotated[IPFSStorageService, Depends(get_ipfs_service)]


@router.post(
    "/fund-releases",
    response_model=FundReleaseResponse,
    status_code=status.HTTP_201_CREATED,
)
async def submit_fund_release(
    payload: FundReleaseCreateRequest,
    contractor: ContractorDep,
    db: DbSessionDep,
    verifier: VerifierDep,
    ipfs_service: IPFSServiceDep,
) -> FundReleaseResponse:
    """Verify a Contractor MetaMask `requestFundRelease` receipt and persist `Pending` release."""
    return await fund_release_service.submit_fund_release(
        db,
        payload=payload,
        actor=contractor,
        verifier=verifier,
        ipfs_service=ipfs_service,
    )


@router.get("/fund-releases", response_model=FundReleaseListResponse)
async def list_fund_releases(
    current_user: ReleaseReaderDep,
    db: DbSessionDep,
    ipfs_service: IPFSServiceDep,
    project_id: Annotated[uuid.UUID | None, Query()] = None,
    milestone_id: Annotated[uuid.UUID | None, Query()] = None,
    status_filter: Annotated[FundReleaseStatus | None, Query(alias="status")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 50,
) -> FundReleaseListResponse:
    """List fund release requests filtered by role scope and optional query parameters."""
    return await fund_release_service.list_fund_releases(
        db,
        current_user=current_user,
        ipfs_service=ipfs_service,
        project_id=project_id,
        milestone_id=milestone_id,
        status_filter=status_filter,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/projects/{project_id}/fund-releases",
    response_model=FundReleaseListResponse,
)
async def list_project_fund_releases(
    project_id: uuid.UUID,
    current_user: ReleaseReaderDep,
    db: DbSessionDep,
    ipfs_service: IPFSServiceDep,
    milestone_id: Annotated[uuid.UUID | None, Query()] = None,
    status_filter: Annotated[FundReleaseStatus | None, Query(alias="status")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 50,
) -> FundReleaseListResponse:
    """List fund release requests for a single visible project."""
    return await fund_release_service.list_fund_releases(
        db,
        current_user=current_user,
        ipfs_service=ipfs_service,
        project_id=project_id,
        milestone_id=milestone_id,
        status_filter=status_filter,
        page=page,
        page_size=page_size,
    )


@router.get("/fund-releases/{release_id}", response_model=FundReleaseResponse)
async def get_fund_release(
    release_id: uuid.UUID,
    current_user: ReleaseReaderDep,
    db: DbSessionDep,
    ipfs_service: IPFSServiceDep,
) -> FundReleaseResponse:
    """Retrieve a single fund release request with evidence and Officer inspection report."""
    return await fund_release_service.get_fund_release_detail(
        db,
        release_id=release_id,
        current_user=current_user,
        ipfs_service=ipfs_service,
    )


@router.post(
    "/fund-releases/{release_id}/start-review",
    response_model=FundReleaseResponse,
)
async def start_officer_review(
    release_id: uuid.UUID,
    officer: OfficerDep,
    db: DbSessionDep,
    ipfs_service: IPFSServiceDep,
) -> FundReleaseResponse:
    """Transition a `Pending` fund release to `Under Review` (assigned Officer only)."""
    return await fund_release_service.start_officer_review(
        db,
        release_id=release_id,
        actor=officer,
        ipfs_service=ipfs_service,
    )


@router.post("/fund-releases/{release_id}/verify", response_model=FundReleaseResponse)
async def verify_fund_release(
    release_id: uuid.UUID,
    payload: FundReleaseVerifyRequest,
    officer: OfficerDep,
    db: DbSessionDep,
    relayer: RelayerDep,
    ipfs_service: IPFSServiceDep,
    background_tasks: BackgroundTasks,
) -> FundReleaseResponse:
    """Verify a fund release with inspection report CID and relay `OfficerVerified`."""
    return await fund_release_service.verify_fund_release(
        db,
        release_id=release_id,
        payload=payload,
        actor=officer,
        relayer=relayer,
        ipfs_service=ipfs_service,
        background_tasks=background_tasks,
    )


@router.post("/fund-releases/{release_id}/approve", response_model=FundReleaseResponse)
async def approve_fund_release(
    release_id: uuid.UUID,
    gov_admin: GovAdminDep,
    db: DbSessionDep,
    relayer: RelayerDep,
    ipfs_service: IPFSServiceDep,
    background_tasks: BackgroundTasks,
) -> FundReleaseResponse:
    """Approve a verified fund release and relay `FundReleaseApproved` (Gov Admin only)."""
    return await fund_release_service.approve_fund_release(
        db,
        release_id=release_id,
        actor=gov_admin,
        relayer=relayer,
        ipfs_service=ipfs_service,
        background_tasks=background_tasks,
    )


@router.post("/fund-releases/{release_id}/reject", response_model=FundReleaseResponse)
async def reject_fund_release(
    release_id: uuid.UUID,
    payload: FundReleaseRejectRequest,
    gov_admin: GovAdminDep,
    db: DbSessionDep,
    relayer: RelayerDep,
    ipfs_service: IPFSServiceDep,
) -> FundReleaseResponse:
    """Reject a verified fund release with reason and relay `FundReleaseRejected`."""
    return await fund_release_service.reject_fund_release(
        db,
        release_id=release_id,
        payload=payload,
        actor=gov_admin,
        relayer=relayer,
        ipfs_service=ipfs_service,
    )
