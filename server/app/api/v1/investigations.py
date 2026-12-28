import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.blockchain.verifier import WalletTransactionVerifier, get_wallet_verifier
from app.core.dependencies import require_role
from app.db.session import get_db
from app.ipfs.pinata import IPFSStorageService, get_ipfs_service
from app.models.enums import InvestigationStatus, UserRole
from app.models.user import User
from app.schemas.ai_risk import AIFlagDetail
from app.schemas.investigation import (
    EscalationCreateRequest,
    EscalationDetail,
    EscalationListResponse,
    FindingCreateRequest,
    FindingDetail,
    FindingListResponse,
    FindingPrepareRequest,
    FindingPrepareResponse,
    PublishSummaryRequest,
)
from app.services import ai_flag_service, investigation_service

router = APIRouter(tags=["investigations"])

DbSessionDep = Annotated[AsyncSession, Depends(get_db)]
GovAdminDep = Annotated[User, Depends(require_role(UserRole.GOVERNMENT_ADMIN))]
AuditorDep = Annotated[User, Depends(require_role(UserRole.AUDITOR))]
CaseReaderDep = Annotated[
    User, Depends(require_role(UserRole.AUDITOR, UserRole.GOVERNMENT_ADMIN))
]
VerifierDep = Annotated[WalletTransactionVerifier, Depends(get_wallet_verifier)]
IPFSServiceDep = Annotated[IPFSStorageService, Depends(get_ipfs_service)]


@router.post(
    "/escalations", response_model=EscalationDetail, status_code=status.HTTP_201_CREATED
)
async def create_escalation(
    payload: EscalationCreateRequest, admin: GovAdminDep, db: DbSessionDep
) -> EscalationDetail:
    """Formally send a concern about an Active project to the Auditor."""
    return await investigation_service.create_escalation(db, payload=payload, actor=admin)


@router.get("/escalations", response_model=EscalationListResponse)
async def list_escalations(
    _: CaseReaderDep,
    db: DbSessionDep,
    status: InvestigationStatus | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> EscalationListResponse:
    """List escalations, newest first."""
    return await investigation_service.list_escalations(db, status=status, page=page, limit=limit)


@router.get("/escalations/{escalation_id}", response_model=EscalationDetail)
async def get_escalation(
    escalation_id: uuid.UUID, _: CaseReaderDep, db: DbSessionDep
) -> EscalationDetail:
    return await investigation_service.get_escalation(db, escalation_id)


@router.post("/escalations/{escalation_id}/start-review", response_model=EscalationDetail)
async def start_escalation_review(
    escalation_id: uuid.UUID, auditor: AuditorDep, db: DbSessionDep
) -> EscalationDetail:
    """Mark an escalation (and any AI flag it is linked to) Under Review."""
    await investigation_service.start_review(db, actor=auditor, escalation_id=escalation_id)
    return await investigation_service.get_escalation(db, escalation_id)


@router.post("/ai-risk/flags/{flag_id}/start-review", response_model=AIFlagDetail)
async def start_flag_review(
    flag_id: uuid.UUID, auditor: AuditorDep, db: DbSessionDep
) -> AIFlagDetail:
    """Mark an AI flag and its linked escalations Under Review."""
    await investigation_service.start_review(db, actor=auditor, flag_id=flag_id)
    return await ai_flag_service.get_flag(db, flag_id)


@router.post("/auditor/findings/prepare", response_model=FindingPrepareResponse)
async def prepare_finding(
    payload: FindingPrepareRequest, auditor: AuditorDep, db: DbSessionDep
) -> FindingPrepareResponse:
    """Validate a finding and return the exact values the Auditor must sign."""
    return await investigation_service.prepare_finding(db, payload=payload, actor=auditor)


@router.post(
    "/auditor/findings", response_model=FindingDetail, status_code=status.HTTP_201_CREATED
)
async def record_finding(
    payload: FindingCreateRequest,
    auditor: AuditorDep,
    db: DbSessionDep,
    verifier: VerifierDep,
    ipfs_service: IPFSServiceDep,
) -> FindingDetail:
    """Save a finding after verifying the Auditor's `recordAuditFinding` transaction."""
    return await investigation_service.record_finding(
        db, payload=payload, actor=auditor, verifier=verifier, ipfs_service=ipfs_service
    )


@router.get("/auditor/findings", response_model=FindingListResponse)
async def list_findings(
    _: CaseReaderDep,
    db: DbSessionDep,
    project_id: uuid.UUID | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> FindingListResponse:
    """List recorded findings, newest first."""
    return await investigation_service.list_findings(
        db, project_id=project_id, page=page, limit=limit
    )


@router.patch("/auditor/findings/{finding_id}/publish-summary", response_model=FindingDetail)
async def publish_summary(
    finding_id: uuid.UUID,
    payload: PublishSummaryRequest,
    admin: GovAdminDep,
    db: DbSessionDep,
    ipfs_service: IPFSServiceDep,
) -> FindingDetail:
    """Publish, edit or withdraw what citizens can read about a finding."""
    return await investigation_service.publish_summary(
        db, finding_id=finding_id, payload=payload, actor=admin, ipfs_service=ipfs_service
    )


@router.get("/auditor/findings/{finding_id}", response_model=FindingDetail)
async def get_finding(
    finding_id: uuid.UUID, _: CaseReaderDep, db: DbSessionDep, ipfs_service: IPFSServiceDep
) -> FindingDetail:
    return await investigation_service.get_finding(db, finding_id, ipfs_service)
