import uuid
from datetime import UTC, datetime
from decimal import Decimal

from eth_account import Account
from fastapi import BackgroundTasks
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from web3 import Web3

from app.ai.hooks import enqueue_project_ai_analysis
from app.blockchain.contract import decimal_to_on_chain_units
from app.blockchain.relayer import (
    BlockchainRelayer,
    RelayReceipt,
    execute_with_blockchain_rollback,
)
from app.blockchain.verifier import WalletTransactionVerifier
from app.core.config import get_settings
from app.core.exceptions import AppError
from app.core.logging import get_stream_logger
from app.ipfs.pinata import IPFSStorageService
from app.models.document import Document
from app.models.enums import (
    DocumentEntityType,
    FundReleaseStatus,
    MilestoneStatus,
    OfficerRecommendation,
    ProjectCurrency,
    ProjectStatus,
    UserRole,
)
from app.models.fund_release import FundRelease
from app.models.milestone import Milestone
from app.models.project import Project
from app.models.user import User
from app.notifications import service as notification_service
from app.schemas.document import DocumentResponse
from app.schemas.fund_release import (
    FundReleaseCreateRequest,
    FundReleaseListResponse,
    FundReleaseMilestoneSummary,
    FundReleaseProjectSummary,
    FundReleaseRejectRequest,
    FundReleaseResponse,
    FundReleaseVerifyRequest,
)
from app.schemas.project import ProjectActorSummary
from app.services.document_service import _serialize_document
from app.services.project_service import _assert_project_visibility
from app.services.sequence_service import allocate_on_chain_id

_lifecycle_logger = get_stream_logger("app.lifecycle")

UNRESOLVED_RELEASE_STATUSES: tuple[str, ...] = (
    FundReleaseStatus.PENDING.value,
    FundReleaseStatus.UNDER_REVIEW.value,
    FundReleaseStatus.PENDING_ADMIN_DECISION.value,
)

_ZERO_ADDRESS = "0x0000000000000000000000000000000000000000"


def _dedupe_uuids_preserving_order(values: list[uuid.UUID]) -> list[uuid.UUID]:
    seen: set[uuid.UUID] = set()
    ordered: list[uuid.UUID] = []
    for item in values:
        if item not in seen:
            seen.add(item)
            ordered.append(item)
    return ordered


def _resolve_officer_on_chain_address(actor: User, relayer: BlockchainRelayer) -> str:
    """Resolve a non-zero checksummed address for `recordOfficerVerification`.

    Department Officers authenticate via JWT without connecting MetaMask, so their
    profile `wallet_address` may be `None`. When absent, fall back to the Server
    Relayer's signer address so `officer != address(0)` holds on-chain.
    """
    for candidate in (
        actor.wallet_address,
        getattr(relayer, "relayer_address", None),
    ):
        if (
            isinstance(candidate, str)
            and Web3.is_address(candidate)
            and candidate.lower() != _ZERO_ADDRESS
        ):
            return Web3.to_checksum_address(candidate)
    return str(Account.from_key(get_settings().BLOCKCHAIN_SIGNER_PRIVATE_KEY).address)


async def _lock_project_and_milestone_for_update(
    db: AsyncSession, milestone_id: uuid.UUID
) -> tuple[Project, Milestone]:
    """Acquire row locks in strict `Project -> Milestone` order to prevent deadlocks."""
    project_id_row = (
        await db.execute(
            select(Milestone.project_id).where(Milestone.id == milestone_id)
        )
    ).scalar_one_or_none()
    if project_id_row is None:
        raise AppError(
            status_code=404,
            detail="Milestone not found.",
            error_code="MILESTONE_NOT_FOUND",
        )

    project = (
        await db.execute(
            select(Project)
            .where(Project.id == project_id_row)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if project is None:
        raise AppError(
            status_code=404,
            detail="Project not found.",
            error_code="PROJECT_NOT_FOUND",
        )

    milestone = (
        await db.execute(
            select(Milestone)
            .where(Milestone.id == milestone_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if milestone is None:
        raise AppError(
            status_code=404,
            detail="Milestone not found.",
            error_code="MILESTONE_NOT_FOUND",
        )

    return project, milestone


async def _load_release_for_mutation(
    db: AsyncSession, release_id: uuid.UUID
) -> tuple[FundRelease, Project, Milestone]:
    """Lock `Project -> Milestone -> FundRelease` in topological order for mutations."""
    milestone_id_row = (
        await db.execute(
            select(FundRelease.milestone_id).where(FundRelease.id == release_id)
        )
    ).scalar_one_or_none()
    if milestone_id_row is None:
        raise AppError(
            status_code=404,
            detail="Fund release request not found.",
            error_code="FUND_RELEASE_NOT_FOUND",
        )

    project, milestone = await _lock_project_and_milestone_for_update(db, milestone_id_row)

    release = (
        await db.execute(
            select(FundRelease)
            .where(FundRelease.id == release_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if release is None:
        raise AppError(
            status_code=404,
            detail="Fund release request not found.",
            error_code="FUND_RELEASE_NOT_FOUND",
        )

    return release, project, milestone


async def _sum_approved_for_milestone(
    db: AsyncSession, milestone_id: uuid.UUID
) -> Decimal:
    raw = (
        await db.execute(
            select(func.coalesce(func.sum(FundRelease.approved_amount), 0)).where(
                FundRelease.milestone_id == milestone_id,
                FundRelease.status == FundReleaseStatus.APPROVED.value,
            )
        )
    ).scalar_one()
    return Decimal(raw).quantize(Decimal("0.01"))


async def _sum_approved_for_project(db: AsyncSession, project_id: uuid.UUID) -> Decimal:
    raw = (
        await db.execute(
            select(func.coalesce(func.sum(FundRelease.approved_amount), 0)).where(
                FundRelease.project_id == project_id,
                FundRelease.status == FundReleaseStatus.APPROVED.value,
            )
        )
    ).scalar_one()
    return Decimal(raw).quantize(Decimal("0.01"))


async def _hydrate_and_serialize_releases(
    db: AsyncSession,
    releases: list[FundRelease],
    ipfs_service: IPFSStorageService,
) -> list[FundReleaseResponse]:
    """Batch-load projects, milestones, approved sums, and linked IPFS documents."""
    if not releases:
        return []

    release_ids = [r.id for r in releases]
    project_ids = list({r.project_id for r in releases})
    milestone_ids = list({r.milestone_id for r in releases})

    project_rows = (
        await db.execute(
            select(Project)
            .where(Project.id.in_(project_ids))
            .execution_options(populate_existing=True)
        )
    ).scalars().all()
    projects_map = {p.id: p for p in project_rows}

    milestone_rows = (
        await db.execute(
            select(Milestone)
            .where(Milestone.id.in_(milestone_ids))
            .execution_options(populate_existing=True)
        )
    ).scalars().all()
    milestones_map = {m.id: m for m in milestone_rows}

    approved_by_milestone_rows = (
        await db.execute(
            select(
                FundRelease.milestone_id,
                func.coalesce(func.sum(FundRelease.approved_amount), 0),
            )
            .where(
                FundRelease.milestone_id.in_(milestone_ids),
                FundRelease.status == FundReleaseStatus.APPROVED.value,
            )
            .group_by(FundRelease.milestone_id)
        )
    ).all()
    approved_by_milestone: dict[uuid.UUID, Decimal] = {
        mid: Decimal(total).quantize(Decimal("0.01"))
        for mid, total in approved_by_milestone_rows
    }

    doc_rows = (
        await db.execute(
            select(Document)
            .options(selectinload(Document.uploader))
            .where(
                Document.entity_id.in_(release_ids),
                Document.entity_type.in_(
                    (
                        DocumentEntityType.FUND_RELEASE_EVIDENCE.value,
                        DocumentEntityType.OFFICER_REPORT.value,
                    )
                ),
            )
            .order_by(Document.created_at.asc())
        )
    ).scalars().all()

    evidence_by_release: dict[uuid.UUID, list[DocumentResponse]] = {
        rid: [] for rid in release_ids
    }
    report_by_release: dict[uuid.UUID, DocumentResponse | None] = {
        rid: None for rid in release_ids
    }
    for doc in doc_rows:
        serialized_doc = _serialize_document(doc, ipfs_service)
        if doc.entity_type == DocumentEntityType.FUND_RELEASE_EVIDENCE.value:
            evidence_by_release[doc.entity_id].append(serialized_doc)
        elif doc.entity_type == DocumentEntityType.OFFICER_REPORT.value:
            report_by_release[doc.entity_id] = serialized_doc

    results: list[FundReleaseResponse] = []
    for release in releases:
        proj = projects_map.get(release.project_id)
        mile = milestones_map.get(release.milestone_id)

        project_summary = (
            FundReleaseProjectSummary(
                id=proj.id,
                on_chain_id=proj.on_chain_id,
                project_code=proj.project_code,
                name=proj.name,
                currency=ProjectCurrency(proj.currency),
                status=ProjectStatus(proj.status),
                assigned_officer_id=proj.assigned_officer_id,
            )
            if proj is not None
            else None
        )

        mile_approved = (
            approved_by_milestone.get(mile.id, Decimal("0.00"))
            if mile is not None
            else Decimal("0.00")
        )
        milestone_summary = (
            FundReleaseMilestoneSummary(
                id=mile.id,
                on_chain_id=mile.on_chain_id,
                name=mile.name,
                budget_portion=mile.budget_portion,
                disbursed_amount=mile_approved,
                remaining_budget=max(
                    Decimal("0.00"),
                    (mile.budget_portion - mile_approved).quantize(Decimal("0.01")),
                ),
                status=MilestoneStatus(mile.status),
            )
            if mile is not None
            else None
        )

        results.append(
            FundReleaseResponse(
                id=release.id,
                on_chain_id=release.on_chain_id,
                project_id=release.project_id,
                milestone_id=release.milestone_id,
                contractor_id=release.contractor_id,
                contractor_wallet=release.contractor_wallet,
                requested_amount=release.requested_amount,
                approved_amount=release.approved_amount,
                status=FundReleaseStatus(release.status),
                officer_recommendation=(
                    OfficerRecommendation(release.officer_recommendation)
                    if release.officer_recommendation is not None
                    else None
                ),
                officer_notes=release.officer_notes,
                rejection_reason=release.rejection_reason,
                tx_hash=release.tx_hash,
                created_at=release.created_at,
                verified_at=release.verified_at,
                decided_at=release.decided_at,
                contractor=(
                    ProjectActorSummary.model_validate(release.contractor)
                    if release.contractor is not None
                    else None
                ),
                project=project_summary,
                milestone=milestone_summary,
                evidence_documents=evidence_by_release.get(release.id, []),
                officer_report_document=report_by_release.get(release.id),
            )
        )
    return results


async def _load_and_serialize_single(
    db: AsyncSession,
    release_id: uuid.UUID,
    ipfs_service: IPFSStorageService,
) -> FundReleaseResponse:
    release = (
        await db.execute(
            select(FundRelease)
            .options(selectinload(FundRelease.contractor))
            .where(FundRelease.id == release_id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    hydrated = await _hydrate_and_serialize_releases(db, [release], ipfs_service)
    return hydrated[0]


async def submit_fund_release(
    db: AsyncSession,
    *,
    payload: FundReleaseCreateRequest,
    actor: User,
    verifier: WalletTransactionVerifier,
    ipfs_service: IPFSStorageService,
) -> FundReleaseResponse:
    """Verify Contractor MetaMask `FundReleaseRequested` receipt and create `Pending` release."""
    if actor.role != UserRole.CONTRACTOR.value:
        raise AppError(
            status_code=403,
            detail="Only Contractors can submit fund release requests.",
            error_code="FORBIDDEN_ROLE",
        )
    if not actor.wallet_address:
        raise AppError(
            status_code=403,
            detail=(
                "Your Contractor account does not have a registered Ethereum wallet address. "
                "Ask the Platform Admin to link your wallet under Users."
            ),
            error_code="WALLET_NOT_REGISTERED",
        )

    project, milestone = await _lock_project_and_milestone_for_update(
        db, payload.milestone_id
    )

    if project.status != ProjectStatus.ACTIVE.value:
        raise AppError(
            status_code=400,
            detail="Fund release requests can only be submitted on Active projects.",
            error_code="PROJECT_NOT_ACTIVE",
        )
    if project.on_chain_id is None or milestone.on_chain_id is None:
        raise AppError(
            status_code=400,
            detail="Project or milestone is missing its on-chain identifier.",
            error_code="ENTITY_NOT_ANCHORED",
        )
    if milestone.status == MilestoneStatus.COMPLETED.value:
        raise AppError(
            status_code=400,
            detail="Cannot request funds against a milestone that is already Completed.",
            error_code="MILESTONE_ALREADY_COMPLETED",
        )

    # 1. Single active fund release request per milestone (409 Conflict)
    existing_active = (
        await db.execute(
            select(FundRelease.id)
            .where(
                FundRelease.milestone_id == milestone.id,
                FundRelease.status.in_(UNRESOLVED_RELEASE_STATUSES),
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    if existing_active is not None:
        raise AppError(
            status_code=409,
            detail=(
                "An unresolved fund release request is already in progress for this milestone. "
                "Wait for it to be approved or rejected before submitting another request."
            ),
            error_code="ACTIVE_RELEASE_EXISTS",
        )

    # 2. Cumulative partial release budget check against milestone & project caps
    approved_for_milestone = await _sum_approved_for_milestone(db, milestone.id)
    remaining_milestone_budget = max(
        Decimal("0.00"),
        (milestone.budget_portion - approved_for_milestone).quantize(Decimal("0.01")),
    )
    if payload.requested_amount > remaining_milestone_budget:
        raise AppError(
            status_code=400,
            detail=(
                "Requested amount exceeds the remaining milestone budget. "
                f"Maximum available for this milestone: {remaining_milestone_budget}."
            ),
            error_code="RELEASE_EXCEEDS_MILESTONE_BUDGET",
        )

    approved_for_project = await _sum_approved_for_project(db, project.id)
    remaining_project_allocated = max(
        Decimal("0.00"),
        (project.allocated_budget - approved_for_project).quantize(Decimal("0.01")),
    )
    if payload.requested_amount > remaining_project_allocated:
        raise AppError(
            status_code=400,
            detail=(
                "Requested amount exceeds the project's remaining allocated budget. "
                f"Maximum available: {remaining_project_allocated}."
            ),
            error_code="RELEASE_EXCEEDS_ALLOCATED_BUDGET",
        )

    # 3. Validate and lock evidence Document records in requested order
    ordered_doc_ids = _dedupe_uuids_preserving_order(payload.document_ids)
    doc_rows = (
        await db.execute(
            select(Document)
            .where(Document.id.in_(ordered_doc_ids))
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalars().all()
    docs_by_id = {doc.id: doc for doc in doc_rows}

    missing_ids = [did for did in ordered_doc_ids if did not in docs_by_id]
    if missing_ids:
        raise AppError(
            status_code=404,
            detail="One or more attached evidence documents were not found.",
            error_code="DOCUMENT_NOT_FOUND",
        )

    ordered_docs = [docs_by_id[did] for did in ordered_doc_ids]

    # Ensure none of these documents is already bound to an existing FundRelease (no tx replay)
    candidate_entity_ids = list({doc.entity_id for doc in ordered_docs})
    already_bound_release = (
        await db.execute(
            select(FundRelease.id)
            .where(FundRelease.id.in_(candidate_entity_ids))
            .limit(1)
        )
    ).scalar_one_or_none()
    if already_bound_release is not None:
        raise AppError(
            status_code=409,
            detail=(
                "One or more evidence documents are already attached to a previous fund release. "
                "Upload fresh supporting evidence for a new submission."
            ),
            error_code="DOCUMENT_ALREADY_LINKED",
        )

    for doc in ordered_docs:
        if doc.entity_type != DocumentEntityType.FUND_RELEASE_EVIDENCE.value:
            raise AppError(
                status_code=400,
                detail=(
                    f"Document '{doc.file_name}' is not a Contractor fund release evidence file."
                ),
                error_code="INVALID_EVIDENCE_DOCUMENT_TYPE",
            )
        if doc.uploaded_by != actor.id:
            raise AppError(
                status_code=403,
                detail=(
                    "You can only attach evidence documents uploaded by your account "
                    f"('{doc.file_name}')."
                ),
                error_code="FORBIDDEN_DOCUMENT_ACCESS",
            )
        if doc.project_id is not None and doc.project_id != project.id:
            raise AppError(
                status_code=400,
                detail=f"Document '{doc.file_name}' belongs to a different project.",
                error_code="DOCUMENT_PROJECT_MISMATCH",
            )

    expected_evidence_cids = ",".join(doc.ipfs_cid for doc in ordered_docs)

    # 4. Prevent duplicate tx_hash reuse against existing FundRelease records
    duplicate_tx = (
        await db.execute(
            select(FundRelease.id)
            .where(func.lower(FundRelease.tx_hash) == payload.tx_hash.lower())
            .limit(1)
        )
    ).scalar_one_or_none()
    if duplicate_tx is not None:
        raise AppError(
            status_code=409,
            detail="This blockchain transaction hash has already been recorded.",
            error_code="DUPLICATE_TX_HASH",
        )

    # 5. Independently verify mined MetaMask receipt & event args on Hardhat
    verified = await verifier.verify_fund_release_request(
        tx_hash=payload.tx_hash,
        expected_contractor_wallet=actor.wallet_address,
        expected_project_id=int(project.on_chain_id),
        expected_milestone_id=int(milestone.on_chain_id),
        expected_requested_amount=decimal_to_on_chain_units(payload.requested_amount),
        expected_evidence_cids=expected_evidence_cids,
    )

    next_on_chain_id = await allocate_on_chain_id(
        db, entity_key="fund_releases", model_cls=FundRelease
    )
    release = FundRelease(
        on_chain_id=next_on_chain_id,
        project_id=project.id,
        milestone_id=milestone.id,
        contractor_id=actor.id,
        contractor_wallet=verified.contractor_wallet,
        requested_amount=payload.requested_amount.quantize(Decimal("0.01")),
        approved_amount=Decimal("0.00"),
        status=FundReleaseStatus.PENDING.value,
        tx_hash=verified.tx_hash,
    )
    db.add(release)
    await db.flush()

    for doc in ordered_docs:
        doc.project_id = project.id
        doc.entity_id = release.id
    release_uuid = release.id

    await db.commit()

    _lifecycle_logger.info(
        "Contractor %s submitted fund release %s (amount=%s, milestone=%s, tx=%s).",
        actor.id,
        release.id,
        release.requested_amount,
        milestone.id,
        verified.tx_hash,
    )
    await notification_service.notify_fund_submitted(
        db, release=release, project=project, milestone=milestone
    )
    return await _load_and_serialize_single(db, release_uuid, ipfs_service)


async def start_officer_review(
    db: AsyncSession,
    *,
    release_id: uuid.UUID,
    actor: User,
    ipfs_service: IPFSStorageService,
) -> FundReleaseResponse:
    """Transition a `Pending` fund release to `Under Review` when the Officer begins inspection."""
    if actor.role != UserRole.DEPARTMENT_OFFICER.value:
        raise AppError(
            status_code=403,
            detail="Only the assigned Department Officer can review fund release requests.",
            error_code="FORBIDDEN_ROLE",
        )

    release, project, _milestone = await _load_release_for_mutation(db, release_id)
    if project.assigned_officer_id != actor.id:
        raise AppError(
            status_code=403,
            detail="You can only review fund releases for projects assigned to you.",
            error_code="FORBIDDEN_PROJECT_ACCESS",
        )
    if project.status != ProjectStatus.ACTIVE.value:
        raise AppError(
            status_code=400,
            detail="Fund releases can only be reviewed on Active projects.",
            error_code="PROJECT_NOT_ACTIVE",
        )

    if release.status == FundReleaseStatus.UNDER_REVIEW.value:
        return await _load_and_serialize_single(db, release.id, ipfs_service)

    if release.status != FundReleaseStatus.PENDING.value:
        raise AppError(
            status_code=400,
            detail=f"Cannot start review on a fund release in '{release.status}' status.",
            error_code="INVALID_RELEASE_STATE",
        )

    release.status = FundReleaseStatus.UNDER_REVIEW.value
    await db.commit()

    _lifecycle_logger.info(
        "Officer %s marked fund release %s Under Review (project=%s).",
        actor.id,
        release.id,
        project.id,
    )
    return await _load_and_serialize_single(db, release.id, ipfs_service)


async def verify_fund_release(
    db: AsyncSession,
    *,
    release_id: uuid.UUID,
    payload: FundReleaseVerifyRequest,
    actor: User,
    relayer: BlockchainRelayer,
    ipfs_service: IPFSStorageService,
    background_tasks: BackgroundTasks | None = None,
) -> FundReleaseResponse:
    """Record Officer inspection report CID + recommendation and relay `OfficerVerified`."""
    if actor.role != UserRole.DEPARTMENT_OFFICER.value:
        raise AppError(
            status_code=403,
            detail="Only the assigned Department Officer can verify fund release requests.",
            error_code="FORBIDDEN_ROLE",
        )

    release, project, milestone = await _load_release_for_mutation(db, release_id)
    if project.assigned_officer_id != actor.id:
        raise AppError(
            status_code=403,
            detail="You can only verify fund releases for projects assigned to you.",
            error_code="FORBIDDEN_PROJECT_ACCESS",
        )
    if project.status != ProjectStatus.ACTIVE.value:
        raise AppError(
            status_code=400,
            detail="Fund releases can only be verified on Active projects.",
            error_code="PROJECT_NOT_ACTIVE",
        )
    if project.on_chain_id is None or milestone.on_chain_id is None:
        raise AppError(
            status_code=400,
            detail="Project or milestone is missing its on-chain identifier.",
            error_code="ENTITY_NOT_ANCHORED",
        )
    if release.status not in (
        FundReleaseStatus.PENDING.value,
        FundReleaseStatus.UNDER_REVIEW.value,
    ):
        raise AppError(
            status_code=400,
            detail=(
                f"Fund release in '{release.status}' status cannot be verified. "
                "Only Pending or Under Review requests are eligible."
            ),
            error_code="INVALID_RELEASE_STATE",
        )

    report_doc = (
        await db.execute(
            select(Document)
            .where(Document.id == payload.report_document_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if report_doc is None:
        raise AppError(
            status_code=404,
            detail="Officer inspection report document was not found.",
            error_code="DOCUMENT_NOT_FOUND",
        )
    if report_doc.entity_type != DocumentEntityType.OFFICER_REPORT.value:
        raise AppError(
            status_code=400,
            detail="Attached document must be an Officer inspection report ('OFFICER_REPORT').",
            error_code="INVALID_REPORT_DOCUMENT_TYPE",
        )
    if report_doc.uploaded_by != actor.id:
        raise AppError(
            status_code=403,
            detail="You can only attach an inspection report uploaded by your account.",
            error_code="FORBIDDEN_DOCUMENT_ACCESS",
        )
    if report_doc.project_id is not None and report_doc.project_id != project.id:
        raise AppError(
            status_code=400,
            detail="Inspection report document belongs to a different project.",
            error_code="DOCUMENT_PROJECT_MISMATCH",
        )

    if report_doc.entity_id != release.id:
        bound_other = (
            await db.execute(
                select(FundRelease.id)
                .where(
                    FundRelease.id == report_doc.entity_id,
                    FundRelease.id != release.id,
                )
                .limit(1)
            )
        ).scalar_one_or_none()
        if bound_other is not None:
            raise AppError(
                status_code=409,
                detail="This inspection report is already linked to another fund release.",
                error_code="DOCUMENT_ALREADY_LINKED",
            )

    on_chain_project_id = int(project.on_chain_id)
    on_chain_milestone_id = int(milestone.on_chain_id)
    outcome_int = (
        1 if payload.recommendation == OfficerRecommendation.RECOMMENDED else 0
    )
    report_cid = report_doc.ipfs_cid
    officer_address = _resolve_officer_on_chain_address(actor, relayer)
    project_uuid = project.id
    release_uuid = release.id

    async def stage_db() -> FundRelease:
        release.status = FundReleaseStatus.PENDING_ADMIN_DECISION.value
        release.officer_recommendation = payload.recommendation.value
        release.officer_notes = payload.notes
        release.verified_at = datetime.now(UTC)
        report_doc.project_id = project_uuid
        report_doc.entity_id = release_uuid
        return release

    async def relay_tx(_staged: FundRelease) -> RelayReceipt:
        return await relayer.record_officer_verification(
            project_id=on_chain_project_id,
            milestone_id=on_chain_milestone_id,
            recommendation_outcome=outcome_int,
            report_cid=report_cid,
            officer_address=officer_address,
        )

    async def finalize_db(staged: FundRelease, receipt: RelayReceipt) -> None:
        staged.tx_hash = receipt.tx_hash

    _, receipt = await execute_with_blockchain_rollback(
        db,
        stage_db=stage_db,
        relay_tx=relay_tx,
        finalize_db=finalize_db,
    )

    enqueue_project_ai_analysis(
        background_tasks,
        project_id=project_uuid,
        trigger_event="OfficerVerified",
        relayer=relayer,
    )

    _lifecycle_logger.info(
        "Officer %s verified fund release %s (%s, report_cid=%s, tx=%s).",
        actor.id,
        release_uuid,
        payload.recommendation.value,
        report_cid,
        receipt.tx_hash,
    )
    await notification_service.notify_fund_verified(
        db, release=release, project=project, milestone=milestone
    )
    return await _load_and_serialize_single(db, release_uuid, ipfs_service)


async def approve_fund_release(
    db: AsyncSession,
    *,
    release_id: uuid.UUID,
    actor: User,
    relayer: BlockchainRelayer,
    ipfs_service: IPFSStorageService,
    background_tasks: BackgroundTasks | None = None,
) -> FundReleaseResponse:
    """Approve a `Pending Admin Decision` fund release and relay `FundReleaseApproved`."""
    if actor.role != UserRole.GOVERNMENT_ADMIN.value:
        raise AppError(
            status_code=403,
            detail="Only Government Admins can approve fund releases.",
            error_code="FORBIDDEN_ROLE",
        )

    release, project, milestone = await _load_release_for_mutation(db, release_id)
    if project.status != ProjectStatus.ACTIVE.value:
        raise AppError(
            status_code=400,
            detail="Fund releases can only be approved on Active projects.",
            error_code="PROJECT_NOT_ACTIVE",
        )
    if project.on_chain_id is None or milestone.on_chain_id is None:
        raise AppError(
            status_code=400,
            detail="Project or milestone is missing its on-chain identifier.",
            error_code="ENTITY_NOT_ANCHORED",
        )
    if release.status != FundReleaseStatus.PENDING_ADMIN_DECISION.value:
        raise AppError(
            status_code=400,
            detail=(
                f"Cannot approve a fund release in '{release.status}' status. "
                "Department Officer verification must be completed first."
            ),
            error_code="INVALID_RELEASE_STATE",
        )

    approved_for_milestone = await _sum_approved_for_milestone(db, milestone.id)
    next_milestone_disbursed = (
        approved_for_milestone + release.requested_amount
    ).quantize(Decimal("0.01"))
    if next_milestone_disbursed > milestone.budget_portion:
        remaining = max(
            Decimal("0.00"),
            (milestone.budget_portion - approved_for_milestone).quantize(
                Decimal("0.01")
            ),
        )
        raise AppError(
            status_code=400,
            detail=(
                "Approving this release would exceed the milestone budget portion. "
                f"Remaining milestone budget: {remaining}."
            ),
            error_code="RELEASE_EXCEEDS_MILESTONE_BUDGET",
        )

    approved_for_project = await _sum_approved_for_project(db, project.id)
    next_project_disbursed = (
        approved_for_project + release.requested_amount
    ).quantize(Decimal("0.01"))
    if next_project_disbursed > project.allocated_budget:
        remaining_proj = max(
            Decimal("0.00"),
            (project.allocated_budget - approved_for_project).quantize(
                Decimal("0.01")
            ),
        )
        raise AppError(
            status_code=400,
            detail=(
                "Approving this release would exceed the project's allocated budget. "
                f"Remaining allocated budget: {remaining_proj}."
            ),
            error_code="RELEASE_EXCEEDS_ALLOCATED_BUDGET",
        )

    on_chain_project_id = int(project.on_chain_id)
    on_chain_milestone_id = int(milestone.on_chain_id)
    on_chain_approved_amount = decimal_to_on_chain_units(release.requested_amount)
    project_uuid = project.id
    release_uuid = release.id

    async def stage_db() -> FundRelease:
        release.status = FundReleaseStatus.APPROVED.value
        release.approved_amount = release.requested_amount
        release.decided_at = datetime.now(UTC)
        milestone.disbursed_amount = next_milestone_disbursed
        project.disbursed_amount = next_project_disbursed
        return release

    async def relay_tx(_staged: FundRelease) -> RelayReceipt:
        return await relayer.approve_fund_release(
            project_id=on_chain_project_id,
            milestone_id=on_chain_milestone_id,
            approved_amount=on_chain_approved_amount,
        )

    async def finalize_db(staged: FundRelease, receipt: RelayReceipt) -> None:
        staged.tx_hash = receipt.tx_hash

    _, receipt = await execute_with_blockchain_rollback(
        db,
        stage_db=stage_db,
        relay_tx=relay_tx,
        finalize_db=finalize_db,
    )

    enqueue_project_ai_analysis(
        background_tasks,
        project_id=project_uuid,
        trigger_event="FundReleaseApproved",
        relayer=relayer,
    )

    _lifecycle_logger.info(
        "Gov Admin %s approved fund release %s (amount=%s, project=%s, tx=%s).",
        actor.id,
        release_uuid,
        release.approved_amount,
        project_uuid,
        receipt.tx_hash,
    )
    await notification_service.notify_fund_approved(
        db, release=release, project=project, milestone=milestone
    )
    return await _load_and_serialize_single(db, release_uuid, ipfs_service)


async def reject_fund_release(
    db: AsyncSession,
    *,
    release_id: uuid.UUID,
    payload: FundReleaseRejectRequest,
    actor: User,
    relayer: BlockchainRelayer,
    ipfs_service: IPFSStorageService,
) -> FundReleaseResponse:
    """Reject a `Pending Admin Decision` fund release, retaining history permanently."""
    if actor.role != UserRole.GOVERNMENT_ADMIN.value:
        raise AppError(
            status_code=403,
            detail="Only Government Admins can reject fund releases.",
            error_code="FORBIDDEN_ROLE",
        )

    release, project, milestone = await _load_release_for_mutation(db, release_id)
    if project.status != ProjectStatus.ACTIVE.value:
        raise AppError(
            status_code=400,
            detail="Fund releases can only be rejected on Active projects.",
            error_code="PROJECT_NOT_ACTIVE",
        )
    if project.on_chain_id is None or milestone.on_chain_id is None:
        raise AppError(
            status_code=400,
            detail="Project or milestone is missing its on-chain identifier.",
            error_code="ENTITY_NOT_ANCHORED",
        )
    if release.status != FundReleaseStatus.PENDING_ADMIN_DECISION.value:
        raise AppError(
            status_code=400,
            detail=(
                f"Cannot reject a fund release in '{release.status}' status. "
                "Department Officer verification must be completed first."
            ),
            error_code="INVALID_RELEASE_STATE",
        )

    on_chain_project_id = int(project.on_chain_id)
    on_chain_milestone_id = int(milestone.on_chain_id)
    reason_text = payload.reason
    project_uuid = project.id
    release_uuid = release.id

    async def stage_db() -> FundRelease:
        release.status = FundReleaseStatus.REJECTED.value
        release.approved_amount = Decimal("0.00")
        release.rejection_reason = reason_text
        release.decided_at = datetime.now(UTC)
        return release

    async def relay_tx(_staged: FundRelease) -> RelayReceipt:
        return await relayer.reject_fund_release(
            project_id=on_chain_project_id,
            milestone_id=on_chain_milestone_id,
            rejection_reason=reason_text,
        )

    async def finalize_db(staged: FundRelease, receipt: RelayReceipt) -> None:
        staged.tx_hash = receipt.tx_hash

    _, receipt = await execute_with_blockchain_rollback(
        db,
        stage_db=stage_db,
        relay_tx=relay_tx,
        finalize_db=finalize_db,
    )

    _lifecycle_logger.info(
        "Gov Admin %s rejected fund release %s (project=%s, tx=%s).",
        actor.id,
        release_uuid,
        project_uuid,
        receipt.tx_hash,
    )
    await notification_service.notify_fund_rejected(
        db, release=release, project=project, milestone=milestone
    )
    return await _load_and_serialize_single(db, release_uuid, ipfs_service)


async def get_fund_release_detail(
    db: AsyncSession,
    *,
    release_id: uuid.UUID,
    current_user: User,
    ipfs_service: IPFSStorageService,
) -> FundReleaseResponse:
    """Retrieve a single fund release with role-scoped visibility and attached documents."""
    if current_user.role == UserRole.PLATFORM_ADMIN.value:
        raise AppError(
            status_code=403,
            detail="Platform Admin does not have access to operational fund releases.",
            error_code="FORBIDDEN_ROLE",
        )

    release = (
        await db.execute(
            select(FundRelease)
            .options(selectinload(FundRelease.contractor))
            .where(FundRelease.id == release_id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if release is None:
        raise AppError(
            status_code=404,
            detail="Fund release request not found.",
            error_code="FUND_RELEASE_NOT_FOUND",
        )

    project = (
        await db.execute(select(Project).where(Project.id == release.project_id))
    ).scalar_one_or_none()
    if project is None:
        raise AppError(
            status_code=404,
            detail="Project not found.",
            error_code="PROJECT_NOT_FOUND",
        )

    _assert_project_visibility(project, current_user)
    if (
        current_user.role == UserRole.CONTRACTOR.value
        and release.contractor_id != current_user.id
    ):
        raise AppError(
            status_code=403,
            detail=(
                "Contractors can only view fund release requests submitted by their own account."
            ),
            error_code="FORBIDDEN_RELEASE_ACCESS",
        )

    hydrated = await _hydrate_and_serialize_releases(db, [release], ipfs_service)
    return hydrated[0]


async def list_fund_releases(
    db: AsyncSession,
    *,
    current_user: User,
    ipfs_service: IPFSStorageService,
    project_id: uuid.UUID | None = None,
    milestone_id: uuid.UUID | None = None,
    status_filter: FundReleaseStatus | None = None,
    page: int = 1,
    page_size: int = 50,
) -> FundReleaseListResponse:
    """List fund release requests scoped to the caller's role and optional filters."""
    if current_user.role == UserRole.PLATFORM_ADMIN.value:
        raise AppError(
            status_code=403,
            detail="Platform Admin does not have access to operational fund releases.",
            error_code="FORBIDDEN_ROLE",
        )

    if project_id is not None:
        project = (
            await db.execute(select(Project).where(Project.id == project_id))
        ).scalar_one_or_none()
        if project is None:
            raise AppError(
                status_code=404,
                detail="Project not found.",
                error_code="PROJECT_NOT_FOUND",
            )
        _assert_project_visibility(project, current_user)

    filters = []
    if project_id is not None:
        filters.append(FundRelease.project_id == project_id)
    if milestone_id is not None:
        filters.append(FundRelease.milestone_id == milestone_id)
    if status_filter is not None:
        filters.append(FundRelease.status == status_filter.value)

    if current_user.role == UserRole.DEPARTMENT_OFFICER.value:
        assigned_subquery = select(Project.id).where(
            Project.assigned_officer_id == current_user.id
        )
        filters.append(FundRelease.project_id.in_(assigned_subquery))
    elif current_user.role == UserRole.CONTRACTOR.value:
        visible_projects_subquery = select(Project.id).where(
            Project.status != ProjectStatus.DRAFT.value
        )
        filters.append(FundRelease.project_id.in_(visible_projects_subquery))
        filters.append(FundRelease.contractor_id == current_user.id)

    count_stmt = select(func.count(FundRelease.id))
    if filters:
        count_stmt = count_stmt.where(*filters)
    total = int((await db.execute(count_stmt)).scalar_one())

    offset = (page - 1) * page_size
    list_stmt = (
        select(FundRelease)
        .options(selectinload(FundRelease.contractor))
        .order_by(FundRelease.created_at.desc())
        .offset(offset)
        .limit(page_size)
    )
    if filters:
        list_stmt = list_stmt.where(*filters)

    rows = list((await db.execute(list_stmt)).scalars().all())
    items = await _hydrate_and_serialize_releases(db, rows, ipfs_service)

    return FundReleaseListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
    )
