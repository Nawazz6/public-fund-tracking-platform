import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.blockchain.relayer import get_blockchain_relayer
from app.blockchain.verifier import get_wallet_verifier
from app.core.config import Settings
from app.ipfs.pinata import get_ipfs_service
from app.models.enums import (
    DocumentEntityType,
    MilestoneStatus,
    NotificationEventType,
    ProjectStatus,
)
from app.models.milestone import Milestone
from app.models.notification import Notification
from app.notifications import service as notification_service
from app.tasks import scheduler as scheduler_module
from app.tasks.scheduler import (
    DEADLINE_CHECK_JOB_ID,
    build_scheduler,
    mark_overdue_milestones,
    run_deadline_check,
)
from tests.test_fund_releases import (
    _local_ipfs_service,
    _make_mock_relayer,
    _make_mock_verifier,
    _seed_fund_release_fixture,
    _tx_hash,
    _upload_pdf,
)


@pytest.fixture
def release_app(test_app: FastAPI, tmp_path: Path) -> FastAPI:
    relayer = _make_mock_relayer()
    verifier = _make_mock_verifier()
    test_app.dependency_overrides[get_blockchain_relayer] = lambda: relayer
    test_app.dependency_overrides[get_wallet_verifier] = lambda: verifier
    test_app.dependency_overrides[get_ipfs_service] = lambda: _local_ipfs_service(tmp_path)
    return test_app


@pytest.fixture
def broken_inserts(monkeypatch: pytest.MonkeyPatch) -> None:
    """Make every notification INSERT fail with a genuine PostgreSQL NOT NULL error."""

    def _invalid_notification(**kwargs: object) -> Notification:
        return Notification(**{**kwargs, "message": None})

    monkeypatch.setattr(notification_service, "Notification", _invalid_notification)


async def _submit(api_client: AsyncClient, headers, project_id, milestone_id, tx_byte: int):
    evidence = await _upload_pdf(
        api_client,
        headers=headers,
        entity_type=DocumentEntityType.FUND_RELEASE_EVIDENCE,
        project_id=str(project_id),
        filename="invoice.pdf",
        extra_tag=bytes([tx_byte]),
    )
    return await api_client.post(
        "/api/v1/fund-releases",
        headers=headers,
        json={
            "milestone_id": str(milestone_id),
            "requested_amount": "150000.00",
            "tx_hash": _tx_hash(tx_byte),
            "document_ids": [evidence["id"]],
        },
    )


async def _verify(api_client: AsyncClient, headers, project_id, release_id):
    report = await _upload_pdf(
        api_client,
        headers=headers,
        entity_type=DocumentEntityType.OFFICER_REPORT,
        project_id=str(project_id),
        filename="report.pdf",
        extra_tag=str(release_id).encode(),
    )
    return await api_client.post(
        f"/api/v1/fund-releases/{release_id}/verify",
        headers=headers,
        json={"recommendation": "Recommended", "report_document_id": report["id"]},
    )


async def _inbox(api_client: AsyncClient, headers) -> list[dict]:
    res = await api_client.get("/api/v1/notifications", headers=headers)
    assert res.status_code == 200
    return res.json()["items"]


async def _count_all(db: AsyncSession) -> int:
    return (await db.execute(select(func.count()).select_from(Notification))).scalar_one()


async def _set_due_dates(db: AsyncSession, *pairs: tuple[Milestone, date]) -> None:
    for milestone, due in pairs:
        milestone.due_date = due
    await db.commit()


async def test_release_lifecycle_notifies_the_right_people(
    release_app: FastAPI, api_client: AsyncClient, db_session: AsyncSession
) -> None:
    actors, project, m1, m2 = await _seed_fund_release_fixture(db_session)
    officer, gov = actors["officer"][1], actors["gov"][1]
    contractor = actors["contractor"][1]

    submitted = await _submit(api_client, contractor, project.id, m1.id, 0x21)
    assert submitted.status_code == 201
    [alert] = await _inbox(api_client, officer)
    assert alert["event_type"] == "FUND_SUBMITTED"
    assert alert["link_url"] == "/releases/review"
    assert alert["is_read"] is False
    assert "INR 150,000.00" in alert["message"]
    assert m1.name in alert["message"]

    verified = await _verify(api_client, officer, project.id, submitted.json()["id"])
    assert verified.status_code == 200
    [alert] = await _inbox(api_client, gov)
    assert alert["event_type"] == "FUND_VERIFIED"
    assert "Recommended" in alert["message"]

    approved = await api_client.post(
        f"/api/v1/fund-releases/{submitted.json()['id']}/approve", headers=gov
    )
    assert approved.status_code == 200
    [alert] = await _inbox(api_client, contractor)
    assert alert["event_type"] == "FUND_APPROVED"
    assert alert["link_url"] == f"/projects/{project.id}/manage?tab=finances"

    second = await _submit(api_client, contractor, project.id, m2.id, 0x22)
    await _verify(api_client, officer, project.id, second.json()["id"])
    rejected = await api_client.post(
        f"/api/v1/fund-releases/{second.json()['id']}/reject",
        headers=gov,
        json={"reason": "Invoice total does not match the bill of quantities."},
    )
    assert rejected.status_code == 200
    rejection = next(
        n for n in await _inbox(api_client, contractor) if n["event_type"] == "FUND_REJECTED"
    )
    assert "Invoice total does not match the bill of quantities." in rejection["message"]
    assert rejection["link_url"] == (
        f"/releases/submit?projectId={project.id}&milestoneId={m2.id}"
    )

    # Uninvolved users receive nothing
    for key in ("other_officer", "contractor2", "auditor", "padmin"):
        assert await _inbox(api_client, actors[key][1]) == []


async def test_failed_notification_never_breaks_the_release_lifecycle(
    release_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
    broken_inserts: None,
) -> None:
    actors, project, m1, _ = await _seed_fund_release_fixture(db_session)
    project_id, milestone_id = project.id, m1.id
    officer, gov = actors["officer"][1], actors["gov"][1]

    submitted = await _submit(
        api_client, actors["contractor"][1], project_id, milestone_id, 0x31
    )
    assert submitted.status_code == 201
    release_id = submitted.json()["id"]
    verified = await _verify(api_client, officer, project_id, release_id)
    assert verified.status_code == 200
    approved = await api_client.post(f"/api/v1/fund-releases/{release_id}/approve", headers=gov)
    assert approved.status_code == 200

    stored = await api_client.get(f"/api/v1/fund-releases/{release_id}", headers=gov)
    assert stored.json()["status"] == "Approved"
    assert await _count_all(db_session) == 0


async def test_overdue_check_is_idempotent_and_skips_ineligible_milestones(
    db_session: AsyncSession,
) -> None:
    actors, project, late, due_today = await _seed_fund_release_fixture(db_session)
    today = (await db_session.execute(select(func.current_date()))).scalar_one()
    await _set_due_dates(
        db_session, (late, today - timedelta(days=1)), (due_today, today)
    )

    assert await mark_overdue_milestones(db_session) == 1
    await db_session.refresh(late)
    await db_session.refresh(due_today)
    assert late.status == MilestoneStatus.MISSED_OVERDUE.value
    assert late.missed_at is not None
    assert due_today.status == MilestoneStatus.ACTIVE.value

    alerts = (await db_session.execute(select(Notification))).scalars().all()
    assert {a.user_id for a in alerts} == {actors["officer"][0].id, actors["gov"][0].id}
    assert len(alerts) == 2
    assert {a.event_type for a in alerts} == {"MILESTONE_OVERDUE"}
    assert alerts[0].link_url == f"/projects/{project.id}/manage?tab=milestones"

    first_missed_at = late.missed_at
    for _ in range(3):
        assert await mark_overdue_milestones(db_session) == 0
    await db_session.refresh(late)
    assert late.missed_at == first_missed_at
    assert await _count_all(db_session) == 2


async def test_overdue_check_ignores_inactive_projects_and_completed_milestones(
    db_session: AsyncSession,
) -> None:
    _, project, m1, m2 = await _seed_fund_release_fixture(db_session)
    await _set_due_dates(db_session, (m1, date(2020, 1, 1)), (m2, date(2020, 1, 1)))
    m1.status = MilestoneStatus.COMPLETED.value
    await db_session.commit()
    project.status = ProjectStatus.COMPLETED.value
    await db_session.commit()
    assert await mark_overdue_milestones(db_session) == 0

    project.status = ProjectStatus.ACTIVE.value
    await db_session.commit()
    assert await mark_overdue_milestones(db_session) == 1
    await db_session.refresh(m1)
    assert m1.status == MilestoneStatus.COMPLETED.value


async def test_overdue_transition_survives_notification_failure(
    db_session: AsyncSession, broken_inserts: None
) -> None:
    _, _, m1, m2 = await _seed_fund_release_fixture(db_session)
    await _set_due_dates(db_session, (m1, date(2020, 1, 1)), (m2, date(2020, 1, 1)))

    assert await mark_overdue_milestones(db_session) == 2
    await db_session.refresh(m1)
    await db_session.refresh(m2)
    assert m1.status == m2.status == MilestoneStatus.MISSED_OVERDUE.value
    assert await _count_all(db_session) == 0


async def test_overdue_alerts_skip_deactivated_users(db_session: AsyncSession) -> None:
    actors, _, m1, m2 = await _seed_fund_release_fixture(db_session)
    await _set_due_dates(db_session, (m1, date(2020, 1, 1)), (m2, date(2999, 1, 1)))
    actors["officer"][0].is_active = False
    await db_session.commit()

    await mark_overdue_milestones(db_session)
    recipients = (await db_session.execute(select(Notification.user_id))).scalars().all()
    assert recipients == [actors["gov"][0].id]


async def test_scheduler_runs_at_startup_and_on_the_configured_interval(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    scheduler = build_scheduler(Settings(DEADLINE_CHECK_INTERVAL_MINUTES=7))
    scheduler.start(paused=True)
    try:
        job = scheduler.get_job(DEADLINE_CHECK_JOB_ID)
        assert job.trigger.interval == timedelta(minutes=7)
        assert job.next_run_time <= datetime.now(UTC)
        assert job.max_instances == 1
    finally:
        scheduler.shutdown(wait=False)

    # A failing tick is logged, not raised, so the scheduler keeps running
    async def _boom(_db: AsyncSession) -> int:
        raise RuntimeError("database offline")

    monkeypatch.setattr(scheduler_module, "mark_overdue_milestones", _boom)
    await run_deadline_check()


async def test_notification_inbox_pagination_read_and_read_all(
    api_client: AsyncClient, db_session: AsyncSession
) -> None:
    actors, *_ = await _seed_fund_release_fixture(db_session)
    officer_user, officer = actors["officer"]
    gov_user, gov = actors["gov"]
    base = datetime(2026, 12, 1, tzinfo=UTC)
    for owner, count in ((officer_user, 3), (gov_user, 1)):
        for index in range(count):
            db_session.add(
                Notification(
                    user_id=owner.id,
                    event_type=NotificationEventType.FUND_SUBMITTED.value,
                    title=f"Alert {index}",
                    message="Message",
                    created_at=base + timedelta(hours=index),
                )
            )
    await db_session.commit()

    page1 = (await api_client.get("/api/v1/notifications?limit=2", headers=officer)).json()
    assert [n["title"] for n in page1["items"]] == ["Alert 2", "Alert 1"]
    assert (page1["total"], page1["unread_count"], page1["limit"]) == (3, 3, 2)
    page2 = await api_client.get("/api/v1/notifications?limit=2&page=2", headers=officer)
    assert [n["title"] for n in page2.json()["items"]] == ["Alert 0"]

    async def unread(headers) -> int:
        res = await api_client.get("/api/v1/notifications/unread-count", headers=headers)
        return res.json()["unread_count"]

    target = page1["items"][0]["id"]
    for _ in range(2):
        res = await api_client.patch(f"/api/v1/notifications/{target}/read", headers=officer)
        assert res.status_code == 200
        assert res.json()["is_read"] is True
    assert await unread(officer) == 2

    # Another user's notification is indistinguishable from a missing one
    for headers, notification_id in ((gov, target), (officer, uuid.uuid4())):
        res = await api_client.patch(
            f"/api/v1/notifications/{notification_id}/read", headers=headers
        )
        assert res.status_code == 404
        assert res.json()["error_code"] == "NOTIFICATION_NOT_FOUND"

    res = await api_client.patch("/api/v1/notifications/read-all", headers=officer)
    assert res.json() == {"updated_count": 2}
    assert await unread(officer) == 0
    assert await unread(gov) == 1

    assert (await api_client.get("/api/v1/notifications")).status_code == 401


async def test_auditor_alert_helpers_for_phases_13_and_14(
    api_client: AsyncClient, db_session: AsyncSession
) -> None:
    actors, project, *_ = await _seed_fund_release_fixture(db_session)
    flag_id = uuid.uuid4()
    common = {"project_code": project.project_code, "project_name": project.name}
    assert (
        await notification_service.notify_ai_flag(
            db_session, flag_id=flag_id, risk_score=82, **common
        )
        == 1
    )
    assert (
        await notification_service.notify_escalation(
            db_session, escalation_id=flag_id, reason="Repeated invoices.", **common
        )
        == 1
    )
    by_type = {n["event_type"]: n for n in await _inbox(api_client, actors["auditor"][1])}
    assert by_type["AI_FLAG"]["link_url"] == f"/auditor/investigate/{flag_id}"
    assert by_type["ESCALATION"]["link_url"] == f"/auditor/escalations/{flag_id}"
