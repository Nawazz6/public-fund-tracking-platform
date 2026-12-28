import uuid
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.inference import _is_already_flagged
from app.ai.rules import RiskAssessment
from app.blockchain.verifier import VerifiedAuditFindingTx, get_wallet_verifier
from app.core.exceptions import AppError
from app.ipfs.pinata import get_ipfs_service
from app.models.ai_flag import AIFlag
from app.models.audit_finding import AuditFinding
from app.models.enums import DocumentEntityType, InvestigationStatus, ProjectStatus
from app.models.escalation import Escalation
from app.models.notification import Notification
from app.models.project import Project
from tests.test_fund_releases import (
    _local_ipfs_service,
    _seed_fund_release_fixture,
    _upload_pdf,
)

AUDITOR_WALLET = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"
NO_ACTION = "Reviewed — No Action Required"
EXTERNAL = "Escalated to External Authorities"


@pytest.fixture
def verifier(test_app: FastAPI, tmp_path: Path) -> AsyncMock:
    async def verify(**expected) -> VerifiedAuditFindingTx:
        return VerifiedAuditFindingTx(
            tx_hash=expected["tx_hash"],
            block_number=60,
            project_id=expected["expected_project_id"],
            finding_id=expected["expected_finding_id"],
            flag_id=expected["expected_flag_id"],
            auditor_wallet=expected["expected_auditor_wallet"],
            finding_outcome=expected["expected_finding_outcome"],
            report_cid=expected["expected_report_cid"],
            timestamp=1_766_000_000,
        )

    mock = AsyncMock()
    mock.verify_audit_finding.side_effect = verify
    ipfs = _local_ipfs_service(tmp_path)
    test_app.dependency_overrides[get_wallet_verifier] = lambda: mock
    test_app.dependency_overrides[get_ipfs_service] = lambda: ipfs
    return mock


class Desk:
    """The Auditor and Government Admin actions used by most tests."""

    def __init__(self, client: AsyncClient, actors, project) -> None:
        self.client, self.actors = client, actors
        self.project_id = str(project.id)
        self.auditor, self.gov = actors["auditor"][1], actors["gov"][1]
        self.uploads = 0

    async def escalate(self, reason: str = "Unusual spending.", flag_id=None):
        body = {"project_id": self.project_id, "reason": reason}
        if flag_id:
            body["flag_id"] = str(flag_id)
        return await self.client.post("/api/v1/escalations", headers=self.gov, json=body)

    async def open(self, path: str) -> dict:
        res = await self.client.post(f"/api/v1/{path}/start-review", headers=self.auditor)
        assert res.status_code == 200, res.text
        return res.json()

    async def conclusion(self, *, outcome: str = NO_ACTION, **case) -> dict:
        self.uploads += 1
        report = await _upload_pdf(
            self.client,
            headers=self.auditor,
            entity_type=DocumentEntityType.AUDIT_REPORT,
            project_id=self.project_id,
            filename="report.pdf",
            extra_tag=str(self.uploads).encode(),
        )
        return {
            **{key: str(value) for key, value in case.items()},
            "outcome": outcome,
            "report_narrative": "Checked the site and the invoices.",
            "report_document_id": report["id"],
        }

    async def prepare(self, body: dict):
        return await self.client.post(
            "/api/v1/auditor/findings/prepare", headers=self.auditor, json=body
        )

    async def submit(self, body: dict, finding_id: int, tx: str = "a"):
        return await self.client.post(
            "/api/v1/auditor/findings",
            headers=self.auditor,
            json={**body, "finding_id": finding_id, "tx_hash": "0x" + tx * 64},
        )


@pytest.fixture
async def desk(api_client: AsyncClient, db_session: AsyncSession, verifier: AsyncMock) -> Desk:
    actors, project, *_ = await _seed_fund_release_fixture(db_session)
    return Desk(api_client, actors, project)


async def _add_flag(db: AsyncSession, project_id: str, *, on_chain_id: int = 9200, score=80):
    flag = AIFlag(
        on_chain_id=on_chain_id,
        project_id=uuid.UUID(project_id),
        trigger_event_type="FundReleaseApproved",
        risk_score=score,
        anomaly_types=["AI-CAP-01"],
        contributing_factors=[],
    )
    db.add(flag)
    await db.commit()
    return flag.id


async def _alerts(db: AsyncSession, user_id, event_type: str) -> list[Notification]:
    return list(
        (
            await db.execute(
                select(Notification).where(
                    Notification.user_id == user_id, Notification.event_type == event_type
                )
            )
        ).scalars()
    )


async def test_escalation_is_validated_saved_and_announced(
    desk: Desk, api_client: AsyncClient, db_session: AsyncSession
) -> None:
    for reason in ("", "   "):
        assert (await desk.escalate(reason)).status_code == 422
    created = await desk.escalate("  Work looks slower than payments.  ")
    assert created.status_code == 201
    body = created.json()
    assert body["reason"] == "Work looks slower than payments."
    assert (body["status"], body["flag"], body["finding"]) == ("Open", None, None)
    assert body["escalator"]["full_name"] == "Meera Patel"

    [alert] = await _alerts(db_session, desk.actors["auditor"][0].id, "ESCALATION")
    assert alert.link_url == f"/auditor/escalations/{body['id']}"

    for headers in (desk.auditor, desk.gov):
        listed = (await api_client.get("/api/v1/escalations", headers=headers)).json()
        assert [item["id"] for item in listed["items"]] == [body["id"]]
    closed = await api_client.get(
        "/api/v1/escalations", headers=desk.gov, params={"status": "Escalated Externally"}
    )
    assert closed.json()["total"] == 0


async def test_escalation_rejects_wrong_projects_and_flags(
    desk: Desk, db_session: AsyncSession
) -> None:
    missing = await desk.escalate(flag_id=uuid.uuid4())
    assert missing.status_code == 404

    flag_id = await _add_flag(db_session, desk.project_id)
    flag = await db_session.get(AIFlag, flag_id)
    flag.status = InvestigationStatus.REVIEWED_NO_ACTION.value
    await db_session.commit()
    assert (await desk.escalate(flag_id=flag_id)).json()["error_code"] == "FLAG_CLOSED"

    project = await db_session.get(Project, uuid.UUID(desk.project_id))
    project.status = ProjectStatus.COMPLETED.value
    await db_session.commit()
    assert (await desk.escalate()).json()["error_code"] == "PROJECT_NOT_ACTIVE"


async def test_flag_finding_closes_the_flag_and_linked_escalation(
    desk: Desk, api_client: AsyncClient, db_session: AsyncSession, verifier: AsyncMock
) -> None:
    flag_id = await _add_flag(db_session, desk.project_id)
    escalation = (await desk.escalate("Please look closely.", flag_id=flag_id)).json()
    [alert] = await _alerts(db_session, desk.actors["auditor"][0].id, "ESCALATION")
    assert alert.link_url == f"/auditor/investigate/{flag_id}"
    body = await desk.conclusion(flag_id=flag_id, outcome=EXTERNAL)

    # Nothing can be concluded before the Auditor has opened the case
    assert (await desk.prepare(body)).json()["error_code"] == "CASE_NOT_UNDER_REVIEW"
    opened = await desk.open(f"ai-risk/flags/{flag_id}")
    assert opened["status"] == "Under Review"
    assert [e["status"] for e in opened["escalations"]] == ["Under Review"]

    prepared = await desk.prepare(body)
    assert prepared.status_code == 200, prepared.text
    values = prepared.json()
    assert (values["project_id"], values["flag_id"], values["finding_outcome"]) == (401, 9200, 1)

    saved = await desk.submit(body, values["finding_id"])
    assert saved.status_code == 201, saved.text
    finding = saved.json()
    assert finding["outcome"] == EXTERNAL
    assert finding["auditor_wallet"] == AUDITOR_WALLET
    assert finding["report_ipfs_cid"] == values["report_cid"]
    assert finding["report_document"]["file_name"] == "report.pdf"
    assert finding["escalation_reasons"] == ["Please look closely."]
    verifier.verify_audit_finding.assert_awaited_once_with(
        tx_hash="0x" + "a" * 64,
        expected_auditor_wallet=AUDITOR_WALLET,
        expected_project_id=401,
        expected_finding_id=values["finding_id"],
        expected_flag_id=9200,
        expected_finding_outcome=1,
        expected_report_cid=values["report_cid"],
    )

    flag = (await api_client.get(f"/api/v1/ai-risk/flags/{flag_id}", headers=desk.auditor)).json()
    assert flag["status"] == "Escalated Externally"
    assert flag["finding"]["id"] == finding["id"]
    listed = (await api_client.get("/api/v1/escalations", headers=desk.gov)).json()["items"]
    assert [(e["id"], e["status"], e["finding_id"]) for e in listed] == [
        (escalation["id"], "Escalated Externally", finding["id"])
    ]
    [done] = await _alerts(db_session, desk.actors["gov"][0].id, "AUDIT_FINDING")
    assert done.link_url == f"/findings/{finding['id']}"

    # The case is terminal, but repeating the same save is harmless
    again = await desk.submit(body, values["finding_id"])
    assert (again.status_code, again.json()["id"]) == (201, finding["id"])
    assert (await desk.submit(body, values["finding_id"], tx="b")).status_code == 409
    reopened = await api_client.post(
        f"/api/v1/ai-risk/flags/{flag_id}/start-review", headers=desk.auditor
    )
    assert reopened.json()["error_code"] == "CASE_CLOSED"
    assert len((await db_session.execute(select(AuditFinding))).scalars().all()) == 1


async def test_escalation_without_a_flag_is_signed_with_flag_zero(
    desk: Desk, api_client: AsyncClient
) -> None:
    escalation_id = (await desk.escalate()).json()["id"]
    assert (await desk.open(f"escalations/{escalation_id}"))["status"] == "Under Review"
    body = await desk.conclusion(escalation_id=escalation_id)
    values = (await desk.prepare(body)).json()
    assert (values["flag_id"], values["finding_outcome"]) == (0, 0)
    finding = (await desk.submit(body, values["finding_id"])).json()
    assert finding["flag"] is None

    detail = await api_client.get(f"/api/v1/escalations/{escalation_id}", headers=desk.gov)
    assert detail.json()["status"] == "Reviewed — No Action"
    assert detail.json()["finding"]["id"] == finding["id"]


async def test_escalation_added_while_signing_stays_open_for_review(
    desk: Desk, db_session: AsyncSession
) -> None:
    flag_id = await _add_flag(db_session, desk.project_id)
    await desk.open(f"ai-risk/flags/{flag_id}")
    body = await desk.conclusion(flag_id=flag_id)
    values = (await desk.prepare(body)).json()
    late_id = (await desk.escalate("New evidence.", flag_id=flag_id)).json()["id"]
    first = await desk.submit(body, values["finding_id"])
    assert first.json()["escalation_reasons"] == []

    late = await db_session.get(Escalation, uuid.UUID(late_id), populate_existing=True)
    assert late.status == "Open"
    # It is then its own case, still naming the original flag on-chain
    await desk.open(f"escalations/{late_id}")
    body = await desk.conclusion(escalation_id=late_id, outcome=EXTERNAL)
    values = (await desk.prepare(body)).json()
    assert values["flag_id"] == 9200
    second = await desk.submit(body, values["finding_id"], tx="b")
    assert second.json()["escalation_reasons"] == ["New evidence."]
    flag = await db_session.get(AIFlag, flag_id, populate_existing=True)
    assert flag.status == "Reviewed — No Action"


async def test_unverified_or_unreserved_findings_change_nothing(
    desk: Desk, db_session: AsyncSession, verifier: AsyncMock
) -> None:
    flag_id = await _add_flag(db_session, desk.project_id)
    await desk.open(f"ai-risk/flags/{flag_id}")
    body = await desk.conclusion(flag_id=flag_id)
    finding_id = (await desk.prepare(body)).json()["finding_id"]

    guessed = await desk.submit(body, finding_id + 1)
    assert guessed.json()["error_code"] == "INVALID_FINDING_NUMBER"
    verifier.verify_audit_finding.assert_not_awaited()

    verifier.verify_audit_finding.side_effect = AppError(
        status_code=403, detail="Wrong wallet.", error_code="WALLET_MISMATCH"
    )
    assert (await desk.submit(body, finding_id)).json()["error_code"] == "WALLET_MISMATCH"
    assert (await db_session.execute(select(AuditFinding))).scalars().all() == []
    flag = await db_session.get(AIFlag, flag_id, populate_existing=True)
    assert flag.status == "Under Review"


async def test_finding_input_and_report_are_checked_before_signing(
    desk: Desk, db_session: AsyncSession
) -> None:
    flag_id = await _add_flag(db_session, desk.project_id)
    await desk.open(f"ai-risk/flags/{flag_id}")
    body = await desk.conclusion(flag_id=flag_id)
    invalid = [
        {**body, "report_narrative": "  "},
        {**body, "outcome": "Fraud confirmed"},
        {**body, "escalation_id": str(uuid.uuid4())},
        {key: value for key, value in body.items() if key != "flag_id"},
    ]
    for payload in invalid:
        assert (await desk.prepare(payload)).status_code == 422

    evidence = await _upload_pdf(
        desk.client,
        headers=desk.actors["contractor"][1],
        entity_type=DocumentEntityType.FUND_RELEASE_EVIDENCE,
        project_id=desk.project_id,
        filename="invoice.pdf",
    )
    wrong = await desk.prepare({**body, "report_document_id": evidence["id"]})
    assert wrong.json()["error_code"] == "INVALID_REPORT_DOCUMENT"

    # A report belongs to one finding only
    await desk.submit(body, (await desk.prepare(body)).json()["finding_id"])
    other = await _add_flag(db_session, desk.project_id, on_chain_id=9201)
    await desk.open(f"ai-risk/flags/{other}")
    reused = await desk.prepare({**body, "flag_id": str(other)})
    assert reused.json()["error_code"] == "DOCUMENT_ALREADY_LINKED"


async def test_roles(desk: Desk, api_client: AsyncClient, db_session: AsyncSession) -> None:
    flag_id = await _add_flag(db_session, desk.project_id)
    escalation_id = (await desk.escalate()).json()["id"]
    prepare = await desk.conclusion(flag_id=flag_id)
    finding = {**prepare, "finding_id": 1, "tx_hash": "0x" + "a" * 64}
    escalation = {"project_id": desk.project_id, "reason": "Concern"}
    readers, auditor, gov = {"gov", "auditor"}, {"auditor"}, {"gov"}
    checks = [
        ("POST", "/escalations", escalation, gov),
        ("GET", "/escalations", None, readers),
        ("GET", f"/escalations/{escalation_id}", None, readers),
        ("POST", f"/escalations/{escalation_id}/start-review", None, auditor),
        ("POST", f"/ai-risk/flags/{flag_id}/start-review", None, auditor),
        ("GET", f"/ai-risk/flags?project_id={desk.project_id}", None, readers),
        ("POST", "/auditor/findings/prepare", prepare, auditor),
        ("POST", "/auditor/findings", finding, auditor),
        ("GET", f"/auditor/findings/{uuid.uuid4()}", None, readers),
    ]
    for method, path, body, allowed in checks:
        assert (await api_client.request(method, f"/api/v1{path}", json=body)).status_code == 401
        for role in ("gov", "auditor", "officer", "contractor", "padmin"):
            res = await api_client.request(
                method, f"/api/v1{path}", json=body, headers=desk.actors[role][1]
            )
            assert (res.status_code == 403) == (role not in allowed), (role, method, path)


async def test_reviewed_problem_stays_quiet_until_it_changes(
    desk: Desk, db_session: AsyncSession
) -> None:
    flag_id = await _add_flag(db_session, desk.project_id, score=70)
    flag = await db_session.get(AIFlag, flag_id)
    flag.status = InvestigationStatus.REVIEWED_NO_ACTION.value
    await db_session.commit()

    async def quiet(score: int, *types: str) -> bool:
        found = AsyncMock(spec=RiskAssessment, risk_score=score, anomaly_types=list(types))
        return await _is_already_flagged(db_session, uuid.UUID(desk.project_id), found)

    assert await quiet(79, "AI-CAP-01")
    assert not await quiet(80, "AI-CAP-01")
    assert not await quiet(70, "AI-CAP-01", "AI-CAP-04")
