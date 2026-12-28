"""Background risk analysis for one project (TRD §17, Implementation Plan §25.1 I)."""

import asyncio
import time
import uuid
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.ai.features import build_features
from app.ai.model_loader import get_risk_model
from app.ai.rules import RiskAssessment, assess
from app.blockchain.relayer import (
    BlockchainRelayer,
    RelayReceipt,
    execute_with_blockchain_rollback,
)
from app.core.config import get_settings
from app.core.logging import get_stream_logger
from app.db.session import AsyncSessionLocal
from app.models.ai_flag import AIFlag
from app.models.enums import InvestigationStatus
from app.models.project import Project
from app.notifications.service import notify_ai_flag
from app.services.sequence_service import allocate_on_chain_id

_ai_logger = get_stream_logger("app.ai")

# A repeat check adds a flag only for a new problem type or a clearly higher score
REFLAG_SCORE_INCREASE = 10

_ACTIVE_STATUSES = (InvestigationStatus.OPEN.value, InvestigationStatus.UNDER_REVIEW.value)


@dataclass(frozen=True, slots=True)
class AnalysisResult:
    assessment: RiskAssessment
    outcome: str
    flag: AIFlag | None = None


async def assess_project(db: AsyncSession, project: Project) -> RiskAssessment:
    """Score a project without saving anything."""
    features = await build_features(db, project)
    model = get_risk_model()
    reading = await asyncio.to_thread(model.score, features) if model else None
    return assess(features, reading)


async def _is_already_flagged(
    db: AsyncSession, project_id: uuid.UUID, assessment: RiskAssessment
) -> bool:
    active = (
        await db.execute(
            select(AIFlag.risk_score, AIFlag.anomaly_types).where(
                AIFlag.project_id == project_id, AIFlag.status.in_(_ACTIVE_STATUSES)
            )
        )
    ).all()
    if not active:
        return False
    known_types = {capability for _, types in active for capability in types}
    highest = max(score for score, _ in active)
    return (
        set(assessment.anomaly_types) <= known_types
        and assessment.risk_score < highest + REFLAG_SCORE_INCREASE
    )


async def analyze_project(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    trigger_event: str,
    relayer: BlockchainRelayer,
) -> AnalysisResult:
    """Score a project and, when warranted, save, anchor and announce one AI flag."""
    # Overlapping checks of one project wait here, so they cannot both create the same flag.
    # The lock ends with the transaction and does not block the project's own workflows.
    await db.execute(
        select(func.pg_advisory_xact_lock(func.hashtextextended(f"ai:{project_id}", 0)))
    )
    project = await db.get(Project, project_id, populate_existing=True)
    if project is None or project.on_chain_id is None:
        raise ValueError(f"Project {project_id} is missing or not anchored on-chain.")

    assessment = await assess_project(db, project)
    if assessment.risk_score < get_settings().AI_RISK_THRESHOLD or not assessment.anomaly_types:
        await db.rollback()
        return AnalysisResult(assessment, "below threshold")
    if await _is_already_flagged(db, project_id, assessment):
        await db.rollback()
        return AnalysisResult(assessment, "already flagged")

    # Plain values: ORM attributes expire if the blockchain write rolls the session back.
    on_chain_project_id = int(project.on_chain_id)
    project_code, project_name = project.project_code, project.name

    async def stage_db() -> AIFlag:
        flag = AIFlag(
            on_chain_id=await allocate_on_chain_id(db, entity_key="ai_flags", model_cls=AIFlag),
            project_id=project_id,
            trigger_event_type=trigger_event,
            risk_score=assessment.risk_score,
            anomaly_types=assessment.anomaly_types,
            contributing_factors=assessment.factors_json(),
            status=InvestigationStatus.OPEN.value,
        )
        db.add(flag)
        return flag

    async def relay_tx(flag: AIFlag) -> RelayReceipt:
        return await relayer.record_ai_anomaly(
            project_id=on_chain_project_id,
            flag_id=int(flag.on_chain_id),
            risk_score=flag.risk_score,
            anomaly_type=flag.anomaly_types[0],
        )

    async def finalize_db(flag: AIFlag, receipt: RelayReceipt) -> None:
        flag.tx_hash = receipt.tx_hash

    flag, _ = await execute_with_blockchain_rollback(
        db, stage_db=stage_db, relay_tx=relay_tx, finalize_db=finalize_db
    )
    await notify_ai_flag(
        db,
        flag_id=flag.id,
        project_code=project_code,
        project_name=project_name,
        risk_score=assessment.risk_score,
    )
    return AnalysisResult(assessment, "flag created", flag)


async def run_ai_analysis(
    project_id: uuid.UUID,
    trigger_event: str,
    relayer: BlockchainRelayer,
    session_factory: async_sessionmaker[AsyncSession] = AsyncSessionLocal,
) -> None:
    """Background entry point: a failure is logged and never reaches the caller (FRD-AI-008)."""
    started = time.perf_counter()
    try:
        async with session_factory() as db:
            result = await analyze_project(
                db, project_id=project_id, trigger_event=trigger_event, relayer=relayer
            )
        _ai_logger.info(
            "AI analysis: project=%s event=%s score=%d rules=%.1f model=%s types=%s "
            "outcome='%s' (%.0fms)",
            project_id,
            trigger_event,
            result.assessment.risk_score,
            result.assessment.rule_score,
            result.assessment.model_score,
            ",".join(result.assessment.anomaly_types) or "none",
            result.outcome,
            (time.perf_counter() - started) * 1000,
        )
    except Exception:
        _ai_logger.exception(
            "AI analysis failed: project=%s event=%s", project_id, trigger_event
        )
