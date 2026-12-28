import dataclasses
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from unittest.mock import AsyncMock

import joblib
import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sklearn.ensemble import IsolationForest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import hooks as ai_hooks
from app.ai import inference, model_loader
from app.ai.features import (
    MODEL_FEATURES,
    DuplicateMatch,
    MilestoneSnapshot,
    ProjectSnapshot,
    ReleaseSnapshot,
    build_features,
    compute_features,
)
from app.ai.inference import analyze_project, run_ai_analysis
from app.ai.rules import ModelReading, assess, blend, combine_rule_scores
from app.blockchain.relayer import get_blockchain_relayer
from app.core.config import Settings
from app.core.exceptions import AppError
from app.ipfs.pinata import get_ipfs_service
from app.models.ai_flag import AIFlag
from app.models.document import Document
from app.models.enums import FundReleaseStatus, InvestigationStatus, MilestoneStatus
from app.models.fund_release import FundRelease
from app.models.notification import Notification
from app.models.progress import ProjectProgress
from app.schemas.ai_risk import AI_DISCLAIMER
from tests.test_fund_releases import (
    CONTRACTOR_WALLET,
    _local_ipfs_service,
    _make_mock_relayer,
    _receipt,
    _seed_fund_release_fixture,
)

NOW = datetime(2026, 7, 1, tzinfo=UTC)
CONTRACTOR = uuid.uuid4()


@pytest.fixture(autouse=True)
def no_model(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(model_loader, "_model", None)


@pytest.fixture
def relayer() -> AsyncMock:
    mock = _make_mock_relayer()
    mock.record_ai_anomaly.return_value = _receipt(0xA1, block=50)
    return mock


def _milestone(**overrides) -> MilestoneSnapshot:
    values = {
        "name": "Piers",
        "budget": 500.0,
        "disbursed": 200.0,
        "progress_pct": 50.0,
        "status": MilestoneStatus.ACTIVE.value,
        "due_at": NOW + timedelta(days=60),
        "last_activity_at": NOW - timedelta(days=5),
    }
    return MilestoneSnapshot(**{**values, **overrides})


def _request(amount: float, days_ago: float, *cids: str, contractor=CONTRACTOR):
    return ReleaseSnapshot(
        release_id=uuid.uuid4(),
        label=f"request of {amount:.0f}",
        contractor_id=contractor,
        amount=amount,
        created_at=NOW - timedelta(days=days_ago),
        evidence_cids=frozenset(cids),
    )


def _features(milestones=None, releases=(), related=(), **overrides):
    values = {
        "total_budget": 1000.0,
        "start_at": NOW - timedelta(days=100),
        "end_at": NOW + timedelta(days=100),
        "as_of": NOW,
        "milestones": [_milestone()] if milestones is None else milestones,
        "releases": list(releases),
        "related_releases": list(related),
    }
    return compute_features(ProjectSnapshot(**{**values, **overrides}))


def _types(features) -> list[str]:
    return assess(features, None).anomaly_types


async def _add_release(
    db: AsyncSession,
    project,
    milestone,
    contractor_id,
    *,
    amount="100000.00",
    status=FundReleaseStatus.APPROVED,
    cid: str | None = None,
) -> FundRelease:
    release = FundRelease(
        project_id=project.id,
        milestone_id=milestone.id,
        contractor_id=contractor_id,
        contractor_wallet=CONTRACTOR_WALLET,
        requested_amount=Decimal(amount),
        approved_amount=Decimal(amount if status is FundReleaseStatus.APPROVED else 0),
        status=status.value,
    )
    db.add(release)
    await db.flush()
    db.add(
        Document(
            project_id=project.id,
            entity_type="FUND_RELEASE_EVIDENCE",
            entity_id=release.id,
            file_name="invoice.pdf",
            file_size_bytes=10,
            mime_type="application/pdf",
            ipfs_cid=cid or f"cid-{uuid.uuid4()}",
            uploaded_by=contractor_id,
        )
    )
    await db.commit()
    return release


async def _seed_overpaid(db: AsyncSession):
    """One milestone fully paid with no physical progress: a clear mismatch."""
    actors, project, m1, m2 = await _seed_fund_release_fixture(db)
    future = date.today() + timedelta(days=60)
    m1.due_date = m2.due_date = project.expected_end_date = future
    project.start_date = date.today() - timedelta(days=60)
    contractor = actors["contractor"][0]
    await _add_release(db, project, m1, contractor.id, amount="400000.00")
    return actors, project, m1, m2


async def _flags(db: AsyncSession) -> list[AIFlag]:
    return list((await db.execute(select(AIFlag).order_by(AIFlag.on_chain_id))).scalars())


# --- Features and rules -------------------------------------------------------------------


def test_healthy_project_has_no_signals() -> None:
    features = _features(releases=[_request(200, 10, "a")])
    assert features.financial_utilization_pct == 20
    assert features.physical_progress_pct == 50
    assert features.projected_spend_pct == 40
    assert features.days_since_last_progress == 5
    assert assess(features, None).risk_score == 0


def test_project_without_milestones_or_start_is_safe() -> None:
    features = _features(milestones=[], start_at=NOW + timedelta(days=30))
    assert features.days_since_last_progress == 0
    assert assess(features, None).factors == []


def test_mismatch_is_found_in_a_small_milestone_hidden_by_project_totals() -> None:
    small = _milestone(name="Drainage", budget=50.0, disbursed=50.0, progress_pct=20.0)
    features = _features(milestones=[small])
    assert features.financial_utilization_pct == 5  # below progress at project level
    assert features.util_vs_progress_gap == 80
    [factor] = assess(features, None).factors
    assert factor.capability == "AI-CAP-01"
    assert factor.severity == "HIGH"
    assert factor.metric_observed == "Milestone 'Drainage': 100% paid, 20% complete"


def test_completed_milestone_counts_as_fully_done() -> None:
    done = _milestone(disbursed=500.0, status=MilestoneStatus.COMPLETED.value)
    assert _types(_features(milestones=[done])) == []


def test_overrun_needs_spending_ahead_of_time_and_work() -> None:
    fast = {"start_at": NOW - timedelta(days=20), "end_at": NOW + timedelta(days=80)}
    behind = _milestone(budget=1000.0, disbursed=500.0, progress_pct=40.0)
    ahead = dataclasses.replace(behind, progress_pct=50.0)
    assert _features(milestones=[behind], **fast).projected_spend_pct == 250
    assert "AI-CAP-02" in _types(_features(milestones=[behind], **fast))
    assert "AI-CAP-02" not in _types(_features(milestones=[ahead], **fast))


def test_delay_uses_scheduler_status_and_grows_with_lateness() -> None:
    late = MilestoneStatus.MISSED_OVERDUE.value
    one_day = _features([_milestone(status=late, due_at=NOW - timedelta(days=1))])
    result = assess(one_day, None)
    assert one_day.milestone_overdue_count == 1
    assert result.risk_score < 30
    assert result.anomaly_types == []  # shown as a low factor, not a problem type
    assert result.factors[0].severity == "LOW"

    month = _features([_milestone(status=late, due_at=NOW - timedelta(days=40))])
    assert month.days_overdue == 40
    assert _types(month) == ["AI-CAP-03"]
    assert assess(month, None).risk_score >= 65

    # A past date alone is not enough: only the scheduler decides that a milestone is overdue
    assert _features([_milestone(due_at=NOW - timedelta(days=40))]).milestone_overdue_count == 0


def test_delay_reports_missing_progress_updates() -> None:
    idle = _features([_milestone(last_activity_at=NOW - timedelta(days=90))])
    [factor] = assess(idle, None).factors
    assert factor.capability == "AI-CAP-03"
    assert "90 days without a progress update" in factor.metric_observed


def test_duplicate_invoice_detection() -> None:
    def capability(*releases, related=()):
        return _types(_features(releases=releases, related=related))

    other = uuid.uuid4()
    # The same file is a duplicate whatever the amount, date or contractor
    assert capability(_request(10, 90, "x"), _request(50, 1, "x", "y")) == ["AI-CAP-04"]
    assert capability(
        _request(10, 90, "x"), related=[_request(70, 1, "x", contractor=other)]
    ) == ["AI-CAP-04"]
    # Different files: contractor, amount and date must all nearly match
    assert capability(_request(100, 1, "a"), _request(100, 1, "b")) == ["AI-CAP-04"]
    assert capability(_request(100, 1, "a"), _request(100, 8, "b")) == []
    assert capability(_request(100, 1, "a"), _request(90, 1, "b")) == []
    assert capability(_request(100, 1, "a"), _request(100, 1, "b", contractor=other)) == []


def test_spending_pattern_rules() -> None:
    many = [_request(10 + index * 3, index * 4) for index in range(6)]
    features = _features(releases=many)
    assert features.recent_request_count == 6
    assert _types(features) == ["AI-CAP-05"]

    burst = _features(releases=[_request(480, 3), _request(300, 20)])
    assert burst.spending_pace_ratio >= 3
    assert "AI-CAP-05" in _types(burst)


# --- Scoring ------------------------------------------------------------------------------


def test_strongest_signal_leads_and_score_stays_in_range() -> None:
    assert combine_rule_scores([]) == 0
    assert combine_rule_scores([80, 20]) == 83
    assert combine_rule_scores([100, 90, 90, 90, 75]) == 100
    assert blend(100, 100) == 100
    assert blend(80, None) == 80


def test_model_adjusts_but_cannot_flag_alone() -> None:
    healthy = _features()
    result = assess(healthy, ModelReading(100, ("spending pace",)))
    assert result.risk_score == 20
    assert result.anomaly_types == ["AI-CAP-05"]
    assert "spending pace" in result.factors[0].narrative

    burst = _features(releases=[_request(480, 3), _request(300, 20)])
    both = assess(burst, ModelReading(90))
    assert [f.capability for f in both.factors].count("AI-CAP-05") == 1


def test_model_loads_scores_and_falls_back(tmp_path: Path) -> None:
    cfg = Settings(AI_MODEL_PATH=str(tmp_path / "model.joblib"))
    assert model_loader.load_risk_model(cfg) is None  # missing

    (tmp_path / "model.joblib").write_bytes(b"not a model")
    assert model_loader.load_risk_model(cfg) is None  # corrupted

    size = len(MODEL_FEATURES)
    forest = IsolationForest(n_estimators=20, random_state=1).fit(
        [[(row * (col + 3)) % 17 for col in range(size)] for row in range(100)]
    )
    artifact = {
        "forest": forest,
        "features": list(MODEL_FEATURES),
        "typical_raw": 0.4,
        "extreme_raw": 0.6,
        "medians": [8.0] * size,
        "spreads": [8.0] * size,
    }
    joblib.dump({**artifact, "features": ["old"]}, tmp_path / "model.joblib")
    assert model_loader.load_risk_model(cfg) is None  # trained on other features

    joblib.dump(artifact, tmp_path / "model.joblib")
    model = model_loader.load_risk_model(cfg)
    assert model is not None and model_loader.get_risk_model() is model
    reading = model.score(_features())
    assert 0 <= reading.score <= 100
    assert 1 <= len(reading.unusual) <= 2


# --- Database and lifecycle ---------------------------------------------------------------


async def test_build_features_reads_the_database(db_session: AsyncSession) -> None:
    actors, project, m1, m2 = await _seed_fund_release_fixture(db_session)
    contractor, officer = actors["contractor"][0], actors["officer"][0]
    m2.status = MilestoneStatus.MISSED_OVERDUE.value
    m2.due_date = date.today() - timedelta(days=12)
    db_session.add(
        ProjectProgress(
            project_id=project.id, milestone_id=m1.id, progress_percentage=40,
            recorded_by=officer.id,
        )
    )
    await _add_release(db_session, project, m1, contractor.id, amount="250000.00", cid="same")
    # Rejected requests must not count: honest resubmissions reuse the same evidence
    await _add_release(
        db_session, project, m1, contractor.id, amount="250000.00", cid="same",
        status=FundReleaseStatus.REJECTED,
    )

    features = await build_features(db_session, project)

    assert features.financial_utilization_pct == 25
    assert features.physical_progress_pct == 20
    assert features.util_vs_progress_gap == 22.5  # milestone 1: 62.5% paid, 40% complete
    assert features.milestone_overdue_count == 1
    assert features.days_overdue in (11, 12, 13)  # database and test clocks may differ by a day
    assert features.overdue_milestone == m2.name
    assert features.recent_request_count == 1
    assert features.duplicate is None

    await _add_release(db_session, project, m2, contractor.id, amount="9000.00", cid="same")
    duplicate = (await build_features(db_session, project)).duplicate
    assert isinstance(duplicate, DuplicateMatch) and duplicate.shared_file
    assert "INR 250,000.00 for 'Pile Foundation & Caps'" in duplicate.first + duplicate.second


async def test_high_score_creates_anchors_and_announces_one_flag(
    db_session: AsyncSession, relayer: AsyncMock
) -> None:
    actors, project, *_ = await _seed_overpaid(db_session)

    result = await analyze_project(
        db_session, project_id=project.id, trigger_event="FundReleaseApproved", relayer=relayer
    )

    assert result.outcome == "flag created"
    [flag] = await _flags(db_session)
    assert flag.status == InvestigationStatus.OPEN.value
    assert flag.risk_score >= 65
    assert flag.anomaly_types[0] == "AI-CAP-01"
    assert flag.trigger_event_type == "FundReleaseApproved"
    assert flag.tx_hash == relayer.record_ai_anomaly.return_value.tx_hash
    relayer.record_ai_anomaly.assert_awaited_once_with(
        project_id=401,
        flag_id=flag.on_chain_id,
        risk_score=flag.risk_score,
        anomaly_type="AI-CAP-01",
    )
    [alert] = (await db_session.execute(select(Notification))).scalars().all()
    assert alert.user_id == actors["auditor"][0].id
    assert alert.link_url == f"/auditor/investigate/{flag.id}"


async def test_repeat_checks_add_a_flag_only_for_something_new(
    db_session: AsyncSession, relayer: AsyncMock
) -> None:
    actors, project, m1, m2 = await _seed_overpaid(db_session)
    kwargs = {"project_id": project.id, "trigger_event": "OfficerVerified", "relayer": relayer}

    assert (await analyze_project(db_session, **kwargs)).outcome == "flag created"
    assert (await analyze_project(db_session, **kwargs)).outcome == "already flagged"

    # A new problem type (the "already flagged" rollback expired the test's own objects)
    contractor = actors["contractor"][0]
    for item in (project, m2, contractor):
        await db_session.refresh(item)
    for _ in range(2):
        await _add_release(db_session, project, m2, contractor.id, amount="1000.00", cid="dup")
    assert (await analyze_project(db_session, **kwargs)).outcome == "flag created"
    assert (await analyze_project(db_session, **kwargs)).outcome == "already flagged"

    # The same problems with a score at least 10 higher
    flags = await _flags(db_session)
    for flag in flags:
        flag.risk_score = 85
    await db_session.commit()
    assert (await analyze_project(db_session, **kwargs)).outcome == "flag created"
    assert len(await _flags(db_session)) == 3


async def test_low_score_saves_nothing(db_session: AsyncSession, relayer: AsyncMock) -> None:
    _, project, m1, m2 = await _seed_fund_release_fixture(db_session)
    m1.due_date = m2.due_date = date.today() + timedelta(days=60)
    await db_session.commit()

    result = await analyze_project(
        db_session, project_id=project.id, trigger_event="MilestoneDefined", relayer=relayer
    )

    assert result.outcome == "below threshold"
    assert await _flags(db_session) == []
    relayer.record_ai_anomaly.assert_not_awaited()


async def test_blockchain_failure_is_swallowed_and_leaves_no_flag(
    db_session: AsyncSession, relayer: AsyncMock
) -> None:
    _, project, *_ = await _seed_overpaid(db_session)
    project_id = project.id
    relayer.record_ai_anomaly.side_effect = AppError(
        status_code=502, detail="down", error_code="BLOCKCHAIN_UNAVAILABLE"
    )

    @asynccontextmanager
    async def factory() -> AsyncIterator[AsyncSession]:
        yield db_session

    await run_ai_analysis(project_id, "FundReleaseApproved", relayer, factory)

    relayer.record_ai_anomaly.assert_awaited_once()
    assert await _flags(db_session) == []
    count = select(func.count()).select_from(Notification)
    assert (await db_session.execute(count)).scalar_one() == 0


@pytest.mark.parametrize("ai_breaks", [False, True])
async def test_approval_succeeds_and_triggers_the_check(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
    relayer: AsyncMock,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    ai_breaks: bool,
) -> None:
    actors, project, m1, _ = await _seed_fund_release_fixture(db_session)
    release = await _add_release(
        db_session, project, m1, actors["contractor"][0].id,
        amount="400000.00", status=FundReleaseStatus.PENDING_ADMIN_DECISION,
    )
    release.officer_recommendation = "Recommended"
    await db_session.commit()

    @asynccontextmanager
    async def factory() -> AsyncIterator[AsyncSession]:
        yield db_session

    async def analysis(project_id, trigger_event, relayer):
        await run_ai_analysis(project_id, trigger_event, relayer, factory)

    monkeypatch.setattr(ai_hooks, "run_ai_analysis", analysis)
    if ai_breaks:
        monkeypatch.setattr(inference, "build_features", AsyncMock(side_effect=RuntimeError))
    test_app.dependency_overrides[get_blockchain_relayer] = lambda: relayer
    test_app.dependency_overrides[get_ipfs_service] = lambda: _local_ipfs_service(tmp_path)

    response = await api_client.post(
        f"/api/v1/fund-releases/{release.id}/approve", headers=actors["gov"][1]
    )

    assert response.status_code == 200
    assert response.json()["status"] == "Approved"
    assert len(await _flags(db_session)) == (0 if ai_breaks else 1)


# --- API ----------------------------------------------------------------------------------


async def test_flag_api_sorting_filter_disclaimer_and_access(
    api_client: AsyncClient, db_session: AsyncSession
) -> None:
    actors, project, *_ = await _seed_fund_release_fixture(db_session)
    factor = {
        "capability": "AI-CAP-01",
        "name": "Financial-Physical Mismatch",
        "severity": "HIGH",
        "metric_observed": "Financial: 80%, Physical: 25%",
        "narrative": "Financial utilization is ahead.",
    }
    for index, (score, status) in enumerate(
        [
            (70, InvestigationStatus.OPEN),
            (95, InvestigationStatus.OPEN),
            (80, InvestigationStatus.REVIEWED_NO_ACTION),
        ]
    ):
        db_session.add(
            AIFlag(
                on_chain_id=9100 + index,
                project_id=project.id,
                trigger_event_type="OfficerVerified",
                risk_score=score,
                anomaly_types=["AI-CAP-01"],
                contributing_factors=[factor],
                status=status.value,
            )
        )
    await db_session.commit()
    auditor = actors["auditor"][1]
    url = "/api/v1/ai-risk/flags"

    body = (await api_client.get(url, headers=auditor)).json()
    assert [item["risk_score"] for item in body["items"]] == [95, 80, 70]
    assert body["total"] == 3
    assert body["disclaimer"] == AI_DISCLAIMER
    assert body["items"][0]["project"]["project_code"] == project.project_code

    closed = await api_client.get(
        url, headers=auditor, params={"status": "Reviewed — No Action"}
    )
    assert [item["risk_score"] for item in closed.json()["items"]] == [80]
    second = await api_client.get(url, headers=auditor, params={"page": 2, "limit": 2})
    assert [item["risk_score"] for item in second.json()["items"]] == [70]

    detail_url = f"{url}/{body['items'][0]['id']}"
    detail = (await api_client.get(detail_url, headers=auditor)).json()
    assert detail["contributing_factors"] == [factor]
    assert detail["disclaimer"] == AI_DISCLAIMER
    assert detail["status"] == "Open"  # viewing changes nothing

    expected = {"gov": (403, 200), "officer": (403, 403), "contractor": (403, 403),
                "padmin": (403, 403)}
    for role, codes in expected.items():
        headers = actors[role][1]
        listed = await api_client.get(url, headers=headers)
        shown = await api_client.get(detail_url, headers=headers)
        assert (listed.status_code, shown.status_code) == codes, role
    assert (await api_client.get(url)).status_code == 401
    missing = await api_client.get(f"{url}/{uuid.uuid4()}", headers=auditor)
    assert missing.status_code == 404
