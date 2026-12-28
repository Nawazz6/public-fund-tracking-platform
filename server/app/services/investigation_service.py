"""Government Admin escalations and Auditor findings (FRD §§20-21).

A case is an AI flag, an escalation, or a flag together with the escalations linked to it. One
finding closes the whole case.
"""

import uuid
from collections.abc import Collection
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.blockchain.verifier import WalletTransactionVerifier
from app.core.exceptions import AppError
from app.core.logging import get_stream_logger
from app.ipfs.pinata import IPFSStorageService
from app.models.ai_flag import AIFlag
from app.models.audit_finding import AuditFinding
from app.models.document import Document
from app.models.enums import (
    AuditOutcome,
    DocumentEntityType,
    InvestigationStatus,
    ProjectStatus,
)
from app.models.escalation import Escalation
from app.models.project import Project
from app.models.system_state import SystemState
from app.models.user import User
from app.notifications.service import notify_audit_finding, notify_escalation
from app.schemas.ai_risk import FindingSummary, LinkedEscalation
from app.schemas.investigation import (
    EscalationCreateRequest,
    EscalationDetail,
    EscalationListResponse,
    EscalationSummary,
    FindingCreateRequest,
    FindingDetail,
    FindingListItem,
    FindingListResponse,
    FindingPrepareRequest,
    FindingPrepareResponse,
    PublishSummaryRequest,
)
from app.services.document_service import _serialize_document
from app.services.sequence_service import allocate_on_chain_id

_lifecycle_logger = get_stream_logger("app.lifecycle")

ACTIVE_STATUSES = (InvestigationStatus.OPEN.value, InvestigationStatus.UNDER_REVIEW.value)
_FINDING_SEQUENCE = "audit_findings"

# outcome -> (contract `findingOutcome`, final case status)
_OUTCOMES = {
    AuditOutcome.REVIEWED_NO_ACTION: (0, InvestigationStatus.REVIEWED_NO_ACTION),
    AuditOutcome.ESCALATED_EXTERNAL: (1, InvestigationStatus.ESCALATED_EXTERNALLY),
}


@dataclass(slots=True)
class Case:
    """The open records one finding would close, locked for update."""

    project_id: uuid.UUID
    flag: AIFlag | None
    escalations: list[Escalation]
    # The flag named on-chain, even when it was closed before a linked escalation arrived
    flag_id: uuid.UUID | None
    flag_on_chain_id: int

    @property
    def records(self) -> list[AIFlag | Escalation]:
        return [*([self.flag] if self.flag else []), *self.escalations]


def _not_found(what: str, code: str) -> AppError:
    return AppError(status_code=404, detail=f"{what} not found.", error_code=code)


async def _lock_flag(db: AsyncSession, flag_id: uuid.UUID) -> AIFlag:
    flag = (
        await db.execute(
            select(AIFlag)
            .where(AIFlag.id == flag_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if flag is None:
        raise _not_found("AI risk flag", "AI_FLAG_NOT_FOUND")
    return flag


async def _lock_case(
    db: AsyncSession, *, flag_id: uuid.UUID | None, escalation_id: uuid.UUID | None
) -> Case:
    """Lock a case, always the flag before its escalations so two requests cannot deadlock."""
    if escalation_id is not None:
        row = (
            await db.execute(select(Escalation.flag_id).where(Escalation.id == escalation_id))
        ).one_or_none()
        if row is None:
            raise _not_found("Escalation", "ESCALATION_NOT_FOUND")
        flag_id = row.flag_id

    flag = await _lock_flag(db, flag_id) if flag_id is not None else None
    # An escalation whose flag is already closed is its own case
    joint = flag is not None and (escalation_id is None or flag.status in ACTIVE_STATUSES)
    condition = Escalation.flag_id == flag.id if joint else Escalation.id == escalation_id
    escalations = list(
        (
            await db.execute(
                select(Escalation)
                .where(condition, Escalation.status.in_(ACTIVE_STATUSES))
                .order_by(Escalation.created_at, Escalation.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
        )
        .scalars()
        .all()
    )
    if joint and flag.status not in ACTIVE_STATUSES or not joint and not escalations:
        raise AppError(
            status_code=409,
            detail="This case is already closed.",
            error_code="CASE_CLOSED",
        )
    return Case(
        project_id=flag.project_id if flag else escalations[0].project_id,
        flag=flag if joint else None,
        escalations=escalations,
        flag_id=flag.id if flag else None,
        flag_on_chain_id=int(flag.on_chain_id or 0) if flag else 0,
    )


async def start_review(
    db: AsyncSession,
    *,
    actor: User,
    flag_id: uuid.UUID | None = None,
    escalation_id: uuid.UUID | None = None,
) -> None:
    """Move every open record of a case to Under Review (FRD-AUD-002). Safe to repeat."""
    case = await _lock_case(db, flag_id=flag_id, escalation_id=escalation_id)
    opened = [r for r in case.records if r.status == InvestigationStatus.OPEN.value]
    for record in opened:
        record.status = InvestigationStatus.UNDER_REVIEW.value
    await db.commit()
    if opened:
        _lifecycle_logger.info(
            "Auditor %s started reviewing flag=%s escalation=%s.", actor.id, flag_id, escalation_id
        )


# --- Escalations --------------------------------------------------------------------------


async def create_escalation(
    db: AsyncSession, *, payload: EscalationCreateRequest, actor: User
) -> EscalationDetail:
    """Save a permanent escalation and alert Auditors (FRD-ESC-001)."""
    project = await db.get(Project, payload.project_id, populate_existing=True)
    if project is None:
        raise _not_found("Project", "PROJECT_NOT_FOUND")
    if project.status != ProjectStatus.ACTIVE.value:
        raise AppError(
            status_code=400,
            detail="Only Active projects can be escalated to an Auditor.",
            error_code="PROJECT_NOT_ACTIVE",
        )
    if payload.flag_id is not None:
        flag = await _lock_flag(db, payload.flag_id)
        if flag.project_id != project.id:
            raise AppError(
                status_code=400,
                detail="The linked AI flag belongs to a different project.",
                error_code="FLAG_PROJECT_MISMATCH",
            )
        if flag.status not in ACTIVE_STATUSES:
            raise AppError(
                status_code=409,
                detail="The linked AI flag is already closed. Escalate without linking it.",
                error_code="FLAG_CLOSED",
            )

    escalation = Escalation(
        project_id=project.id,
        flag_id=payload.flag_id,
        reason=payload.reason,
        escalated_by=actor.id,
        status=InvestigationStatus.OPEN.value,
    )
    db.add(escalation)
    await db.flush()
    # Plain values: a failed alert rolls the session back, which expires ORM attributes
    escalation_id = escalation.id
    project_code, project_name = project.project_code, project.name
    await db.commit()
    _lifecycle_logger.info(
        "Government Admin %s escalated project %s (escalation=%s, flag=%s).",
        actor.id,
        payload.project_id,
        escalation_id,
        payload.flag_id,
    )
    await notify_escalation(
        db,
        escalation_id=escalation_id,
        project_code=project_code,
        project_name=project_name,
        reason=payload.reason,
        flag_id=payload.flag_id,
    )
    return await get_escalation(db, escalation_id)


def _escalation_query():
    return select(Escalation).options(
        selectinload(Escalation.project),
        selectinload(Escalation.escalator),
        selectinload(Escalation.flag),
    ).execution_options(populate_existing=True)


async def _findings_for(
    db: AsyncSession, escalations: Collection[Escalation]
) -> dict[uuid.UUID, AuditFinding]:
    """Match closed escalations to the finding that closed them, directly or via their flag."""
    closed = [e for e in escalations if e.status not in ACTIVE_STATUSES]
    if not closed:
        return {}
    findings = (
        await db.execute(
            select(AuditFinding)
            .options(selectinload(AuditFinding.auditor))
            .where(
                or_(
                    AuditFinding.escalation_id.in_([e.id for e in closed]),
                    AuditFinding.flag_id.in_([e.flag_id for e in closed if e.flag_id]),
                )
            )
            .order_by(AuditFinding.created_at)
            .execution_options(populate_existing=True)
        )
    ).scalars().all()
    by_escalation = {f.escalation_id: f for f in findings if f.escalation_id}
    by_flag: dict[uuid.UUID | None, AuditFinding] = {}
    for finding in findings:
        by_flag.setdefault(finding.flag_id, finding)
    matched = {e.id: by_escalation.get(e.id) or by_flag.get(e.flag_id) for e in closed}
    return {key: finding for key, finding in matched.items() if finding is not None}


async def list_escalations(
    db: AsyncSession,
    *,
    status: InvestigationStatus | None = None,
    active_only: bool = False,
    page: int,
    limit: int,
) -> EscalationListResponse:
    """List every escalation, newest first."""
    conditions = [Escalation.status == status.value] if status is not None else []
    if active_only:
        conditions.append(Escalation.status.in_(ACTIVE_STATUSES))
    total = (
        await db.execute(select(func.count()).select_from(Escalation).where(*conditions))
    ).scalar_one()
    rows = (
        await db.execute(
            _escalation_query()
            .where(*conditions)
            .order_by(Escalation.created_at.desc(), Escalation.id)
            .offset((page - 1) * limit)
            .limit(limit)
        )
    ).scalars().all()
    findings = await _findings_for(db, rows)
    items = [
        EscalationSummary.model_validate(row).model_copy(
            update={"finding_id": findings[row.id].id if row.id in findings else None}
        )
        for row in rows
    ]
    return EscalationListResponse(items=items, total=total, page=page, limit=limit)


async def get_escalation(db: AsyncSession, escalation_id: uuid.UUID) -> EscalationDetail:
    escalation = (
        await db.execute(_escalation_query().where(Escalation.id == escalation_id))
    ).scalar_one_or_none()
    if escalation is None:
        raise _not_found("Escalation", "ESCALATION_NOT_FOUND")
    finding = (await _findings_for(db, [escalation])).get(escalation.id)
    return EscalationDetail.model_validate(escalation).model_copy(
        update={
            "finding_id": finding.id if finding else None,
            "finding": FindingSummary.model_validate(finding) if finding else None,
        }
    )


async def get_flag_context(
    db: AsyncSession, flag_id: uuid.UUID
) -> tuple[list[LinkedEscalation], FindingSummary | None]:
    """Return the escalations linked to a flag and the finding that closed it."""
    escalations = (
        await db.execute(
            _escalation_query()
            .where(Escalation.flag_id == flag_id)
            .order_by(Escalation.created_at, Escalation.id)
        )
    ).scalars().all()
    finding = (
        await db.execute(
            select(AuditFinding)
            .options(selectinload(AuditFinding.auditor))
            .where(AuditFinding.flag_id == flag_id)
            .order_by(AuditFinding.created_at)
            .limit(1)
        )
    ).scalar_one_or_none()
    return (
        [LinkedEscalation.model_validate(item) for item in escalations],
        FindingSummary.model_validate(finding) if finding else None,
    )


# --- Findings -----------------------------------------------------------------------------


async def _lock_report(
    db: AsyncSession, *, document_id: uuid.UUID, project_id: uuid.UUID, actor: User
) -> Document:
    document = (
        await db.execute(
            select(Document)
            .where(Document.id == document_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if document is None:
        raise _not_found("Audit report document", "DOCUMENT_NOT_FOUND")
    if (
        document.entity_type != DocumentEntityType.AUDIT_REPORT.value
        or document.uploaded_by != actor.id
        or document.project_id != project_id
    ):
        raise AppError(
            status_code=400,
            detail="Attach an audit report that you uploaded for this project.",
            error_code="INVALID_REPORT_DOCUMENT",
        )
    already_used = (
        await db.execute(select(AuditFinding.id).where(AuditFinding.id == document.entity_id))
    ).scalar_one_or_none()
    if already_used is not None:
        raise AppError(
            status_code=409,
            detail="This audit report already belongs to another finding. Upload it again.",
            error_code="DOCUMENT_ALREADY_LINKED",
        )
    return document


async def _load_on_chain_project(db: AsyncSession, project_id: uuid.UUID) -> Project:
    project = await db.get(Project, project_id, populate_existing=True)
    if project is None or project.on_chain_id is None:
        raise AppError(
            status_code=409,
            detail="This project is not recorded on the blockchain.",
            error_code="PROJECT_NOT_ANCHORED",
        )
    return project


async def prepare_finding(
    db: AsyncSession, *, payload: FindingPrepareRequest, actor: User
) -> FindingPrepareResponse:
    """Check everything before the Auditor signs and reserve the on-chain finding number."""
    if not actor.wallet_address:
        raise AppError(
            status_code=403,
            detail="Your account does not have a registered Ethereum wallet address.",
            error_code="WALLET_NOT_REGISTERED",
        )
    case = await _lock_case(db, flag_id=payload.flag_id, escalation_id=payload.escalation_id)
    if any(record.status == InvestigationStatus.OPEN.value for record in case.records):
        raise AppError(
            status_code=409,
            detail="This case has something you have not opened yet. Reload the page to review it.",
            error_code="CASE_NOT_UNDER_REVIEW",
        )
    project = await _load_on_chain_project(db, case.project_id)
    document = await _lock_report(
        db, document_id=payload.report_document_id, project_id=project.id, actor=actor
    )
    prepared = FindingPrepareResponse(
        project_id=int(project.on_chain_id),
        finding_id=await allocate_on_chain_id(
            db, entity_key=_FINDING_SEQUENCE, model_cls=AuditFinding
        ),
        flag_id=case.flag_on_chain_id,
        finding_outcome=_OUTCOMES[payload.outcome][0],
        report_cid=document.ipfs_cid,
    )
    await db.commit()
    return prepared


async def record_finding(
    db: AsyncSession,
    *,
    payload: FindingCreateRequest,
    actor: User,
    verifier: WalletTransactionVerifier,
    ipfs_service: IPFSStorageService,
) -> FindingDetail:
    """Verify the Auditor's mined transaction, then save the finding and close the case."""

    async def already_saved() -> uuid.UUID | None:
        return (
            await db.execute(
                select(AuditFinding.id).where(
                    AuditFinding.tx_hash == payload.tx_hash, AuditFinding.auditor_id == actor.id
                )
            )
        ).scalar_one_or_none()

    # A retry after a lost response returns the saved finding instead of an error
    if (saved_id := await already_saved()) is not None:
        return await get_finding(db, saved_id, ipfs_service)
    try:
        case = await _lock_case(db, flag_id=payload.flag_id, escalation_id=payload.escalation_id)
    except AppError:
        # The first attempt may have finished while this one waited for the lock
        if (saved_id := await already_saved()) is not None:
            return await get_finding(db, saved_id, ipfs_service)
        raise

    reserved_up_to = (
        await db.execute(
            select(SystemState.value_int).where(SystemState.key == f"seq_{_FINDING_SEQUENCE}")
        )
    ).scalar_one_or_none() or 0
    taken = (
        await db.execute(
            select(AuditFinding.id).where(AuditFinding.on_chain_id == payload.finding_id)
        )
    ).scalar_one_or_none()
    if payload.finding_id > reserved_up_to or taken is not None:
        raise AppError(
            status_code=409,
            detail="This finding number was not reserved or is already used.",
            error_code="INVALID_FINDING_NUMBER",
        )

    project = await _load_on_chain_project(db, case.project_id)
    document = await _lock_report(
        db, document_id=payload.report_document_id, project_id=project.id, actor=actor
    )
    outcome_code, final_status = _OUTCOMES[payload.outcome]
    verified = await verifier.verify_audit_finding(
        tx_hash=payload.tx_hash,
        expected_auditor_wallet=actor.wallet_address,
        expected_project_id=int(project.on_chain_id),
        expected_finding_id=payload.finding_id,
        expected_flag_id=case.flag_on_chain_id,
        expected_finding_outcome=outcome_code,
        expected_report_cid=document.ipfs_cid,
    )

    # An escalation added while the Auditor was signing stays open for its own review
    reviewed = [e for e in case.escalations if e.status == InvestigationStatus.UNDER_REVIEW.value]
    finding = AuditFinding(
        on_chain_id=payload.finding_id,
        project_id=project.id,
        flag_id=case.flag_id,
        escalation_id=reviewed[0].id if reviewed else None,
        auditor_id=actor.id,
        auditor_wallet=verified.auditor_wallet,
        outcome=payload.outcome.value,
        report_narrative=payload.report_narrative,
        report_ipfs_cid=document.ipfs_cid,
        tx_hash=verified.tx_hash.lower(),
    )
    db.add(finding)
    await db.flush()
    document.entity_id = finding.id
    for record in [*([case.flag] if case.flag else []), *reviewed]:
        record.status = final_status.value
    finding_id, auditor_id = finding.id, actor.id
    project_code, project_name = project.project_code, project.name
    await db.commit()

    _lifecycle_logger.info(
        "Auditor %s recorded finding %s (flag=%s, escalations=%d, outcome=%s, tx=%s).",
        auditor_id,
        finding_id,
        payload.flag_id,
        len(reviewed),
        payload.outcome.value,
        verified.tx_hash,
    )
    await notify_audit_finding(
        db,
        finding_id=finding_id,
        project_code=project_code,
        project_name=project_name,
        outcome=payload.outcome.value,
    )
    return await get_finding(db, finding_id, ipfs_service)


async def list_findings(
    db: AsyncSession, *, project_id: uuid.UUID | None = None, page: int, limit: int
) -> FindingListResponse:
    """List recorded findings, newest first, optionally for one project."""
    conditions = [AuditFinding.project_id == project_id] if project_id is not None else []
    total = (
        await db.execute(select(func.count()).select_from(AuditFinding).where(*conditions))
    ).scalar_one()
    rows = (
        await db.execute(
            select(AuditFinding)
            .options(selectinload(AuditFinding.auditor), selectinload(AuditFinding.project))
            .where(*conditions)
            .order_by(AuditFinding.created_at.desc(), AuditFinding.id)
            .offset((page - 1) * limit)
            .limit(limit)
            .execution_options(populate_existing=True)
        )
    ).scalars().all()
    return FindingListResponse(
        items=[FindingListItem.model_validate(row) for row in rows],
        total=total,
        page=page,
        limit=limit,
    )


async def publish_summary(
    db: AsyncSession,
    *,
    finding_id: uuid.UUID,
    payload: PublishSummaryRequest,
    actor: User,
    ipfs_service: IPFSStorageService,
) -> FindingDetail:
    """Publish, edit or withdraw the public summary of a finding (FRD-CIT-005).

    The Auditor's signed conclusion never changes. Withdrawing keeps the text so it can be reused.
    """
    finding = (
        await db.execute(
            select(AuditFinding)
            .where(AuditFinding.id == finding_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if finding is None:
        raise _not_found("Audit finding", "FINDING_NOT_FOUND")
    if payload.is_published:
        finding.public_summary = payload.public_summary
        finding.published_at = datetime.now(UTC)
        finding.published_by = actor.id
    finding.is_published = payload.is_published
    actor_id = actor.id
    await db.commit()
    _lifecycle_logger.info(
        "Government Admin %s %s the public summary of finding %s.",
        actor_id,
        "published" if payload.is_published else "withdrew",
        finding_id,
    )
    return await get_finding(db, finding_id, ipfs_service)


async def get_finding(
    db: AsyncSession, finding_id: uuid.UUID, ipfs_service: IPFSStorageService
) -> FindingDetail:
    finding = (
        await db.execute(
            select(AuditFinding)
            .options(
                selectinload(AuditFinding.auditor),
                selectinload(AuditFinding.project),
                selectinload(AuditFinding.flag),
                selectinload(AuditFinding.publisher),
            )
            .where(AuditFinding.id == finding_id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if finding is None:
        raise _not_found("Audit finding", "FINDING_NOT_FOUND")
    document = (
        await db.execute(
            select(Document)
            .options(selectinload(Document.uploader))
            .where(Document.entity_id == finding.id)
            .execution_options(populate_existing=True)
        )
    ).scalars().first()
    linked = [Escalation.id == finding.escalation_id]
    if finding.flag_id is not None:
        linked.append(Escalation.flag_id == finding.flag_id)
    candidates = (
        await db.execute(_escalation_query().where(or_(*linked)).order_by(Escalation.created_at))
    ).scalars().all()
    closed_by = await _findings_for(db, candidates)
    return FindingDetail(
        **FindingSummary.model_validate(finding).model_dump(),
        report_narrative=finding.report_narrative,
        is_published=finding.is_published,
        public_summary=finding.public_summary,
        published_at=finding.published_at,
        publisher=finding.publisher,
        report_document=_serialize_document(document, ipfs_service) if document else None,
        project=finding.project,
        flag=finding.flag,
        escalation_reasons=[
            item.reason
            for item in candidates
            if item.id in closed_by and closed_by[item.id].id == finding.id
        ],
    )
