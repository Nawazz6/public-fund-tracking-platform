import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.public import router
from app.db.session import get_db
from app.models.ai_flag import AIFlag
from app.models.audit_finding import AuditFinding
from app.models.blockchain_event import BlockchainEvent
from app.models.document import Document
from app.models.enums import FundReleaseStatus, ProjectStatus
from app.models.escalation import Escalation
from app.models.fund_release import FundRelease
from app.models.milestone import Milestone
from app.models.progress import ProjectProgress
from app.models.project import Project
from tests.test_fund_releases import CONTRACTOR_WALLET, RELAYER_WALLET, _seed_fund_release_fixture

AUDITOR_WALLET = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"
EXTERNAL = "Escalated to External Authorities"
SUMMARY = "Money was released ahead of the work. The case went to external authorities."

PROJECT_KEYS = {
    "id",
    "project_code",
    "name",
    "category",
    "state",
    "city",
    "region_district",
    "status",
    "currency",
    "total_budget",
    "released_amount",
    "financial_utilization_pct",
    "physical_progress_pct",
    "overdue_milestone_count",
}


class Portal:
    """One project with every kind of private record, plus the text that must never leak."""

    def __init__(self, client: AsyncClient, db: AsyncSession, actors, project, finding) -> None:
        self.client, self.db, self.actors = client, db, actors
        self.project, self.finding = project, finding
        self.base = f"/api/v1/public/projects/{project.id}"
        self.gov = actors["gov"][1]
        self.private = [
            *(value for user, _ in actors.values() for value in (user.email, user.full_name)),
            *(str(user.id) for user, _ in actors.values()),
            CONTRACTOR_WALLET,
            RELAYER_WALLET,
            AUDITOR_WALLET,
            "PRIVATE-",
            "bafyprivate",
            "AI-CAP-01",
            "risk_score",
            "0x" + "e" * 60,
            "deliverable",
            "Cast 20 deep foundation piles",
            "FundReleaseRequested",
            "OfficerVerified",
            "FundReleaseRejected",
            "AIAnomalyRecorded",
        ]

    async def get(self, path: str = "", **params):
        res = await self.client.get(self.base + path, params=params)
        assert res.status_code == 200, res.text
        return res.json()

    async def publish(self, headers=None, **body):
        return await self.client.patch(
            f"/api/v1/auditor/findings/{self.finding.id}/publish-summary",
            headers=self.gov if headers is None else headers,
            json=body,
        )


@pytest.fixture
async def portal(api_client: AsyncClient, db_session: AsyncSession) -> Portal:
    db = db_session
    actors, project, m1, m2 = await _seed_fund_release_fixture(db)
    contractor, officer = actors["contractor"][0], actors["officer"][0]
    auditor, gov = actors["auditor"][0], actors["gov"][0]
    db.add_all(
        [
            FundRelease(
                project_id=project.id,
                milestone_id=m1.id,
                contractor_id=contractor.id,
                contractor_wallet=CONTRACTOR_WALLET,
                requested_amount=Decimal(requested),
                approved_amount=Decimal(approved),
                status=status.value,
                officer_notes="PRIVATE-officer-notes",
                rejection_reason=reason,
                tx_hash="0x" + "e" * 63 + digit,
            )
            for requested, approved, status, reason, digit in (
                ("250000.00", "200000.50", FundReleaseStatus.APPROVED, None, "1"),
                ("98765.00", "0.00", FundReleaseStatus.REJECTED, "PRIVATE-reason", "2"),
                ("87654.00", "0.00", FundReleaseStatus.PENDING, None, "3"),
            )
        ]
    )
    db.add(
        ProjectProgress(
            project_id=project.id,
            milestone_id=m1.id,
            progress_percentage=50,
            description="PRIVATE-progress-note",
            recorded_by=officer.id,
        )
    )
    flag = AIFlag(
        on_chain_id=9300,
        project_id=project.id,
        trigger_event_type="FundReleaseApproved",
        risk_score=83,
        anomaly_types=["AI-CAP-01"],
        contributing_factors=[{"narrative": "PRIVATE-ai-factor"}],
    )
    db.add(flag)
    await db.flush()
    escalation = Escalation(
        project_id=project.id, flag_id=flag.id, reason="PRIVATE-concern", escalated_by=gov.id
    )
    db.add(escalation)
    await db.flush()
    finding = AuditFinding(
        on_chain_id=9400,
        project_id=project.id,
        flag_id=flag.id,
        escalation_id=escalation.id,
        auditor_id=auditor.id,
        auditor_wallet=AUDITOR_WALLET,
        outcome=EXTERNAL,
        report_narrative="PRIVATE-conclusion",
        report_ipfs_cid="bafyprivatereport",
        tx_hash="0x" + "e" * 63 + "4",
    )
    db.add(finding)
    db.add(
        Document(
            project_id=project.id,
            entity_type="FUND_RELEASE_EVIDENCE",
            entity_id=project.id,
            file_name="PRIVATE-invoice.pdf",
            file_size_bytes=100,
            mime_type="application/pdf",
            ipfs_cid="bafyprivateinvoice",
            uploaded_by=contractor.id,
        )
    )
    start = datetime(2026, 2, 1, tzinfo=UTC)
    events = [
        ("ProjectCreated", {"totalBudget": 100_000_000, "name": project.name}),
        ("BudgetAllocated", {"amount": 70_000_000, "authority": RELAYER_WALLET}),
        ("MilestoneDefined", {"milestoneId": 4001, "budgetPortion": 40_000_000}),
        (
            "FundReleaseRequested",
            {
                "milestoneId": 4001,
                "contractor": CONTRACTOR_WALLET,
                "evidenceCids": "bafyprivateinvoice",
                "requestedAmount": 25_000_000,
            },
        ),
        ("OfficerVerified", {"milestoneId": 4001, "reportCid": "bafyprivateofficer"}),
        (
            "FundReleaseApproved",
            {"milestoneId": 4001, "approvedAmount": 20_000_050, "authority": RELAYER_WALLET},
        ),
        ("FundReleaseRejected", {"milestoneId": 4001, "rejectionReasonHash": "PRIVATE-hash"}),
        ("AIAnomalyRecorded", {"flagId": 9300, "riskScore": 83, "anomalyType": "AI-CAP-01"}),
        (
            "AuditFindingRecorded",
            {
                "findingId": 9400,
                "flagId": 9300,
                "reportCid": "bafyprivatereport",
                "auditorWallet": AUDITOR_WALLET,
                "findingOutcome": 1,
            },
        ),
    ]
    db.add_all(
        [
            BlockchainEvent(
                event_type=name,
                project_id=project.id,
                entity_id=m2.id,
                tx_hash="0x" + "e" * 62 + f"{index:02d}",
                block_number=index,
                block_timestamp=start + timedelta(days=index),
                log_index=0,
                event_data={"projectId": 401, **data},
            )
            for index, (name, data) in enumerate(events, start=1)
        ]
    )
    await db.commit()
    return Portal(api_client, db, actors, project, finding)


async def _add_project(db: AsyncSession, portal: Portal, **overrides) -> Project:
    values = {
        "project_code": f"PRJ-{uuid.uuid4().hex[:8].upper()}",
        "name": "Village Clinic",
        "description": "A new primary health clinic.",
        "category": "Healthcare",
        "state": "Kerala",
        "city": "Kochi",
        "region_district": "Ernakulam",
        "site_address": "12 Hospital Road",
        "currency": "INR",
        "total_budget": Decimal("500000.00"),
        "start_date": date(2026, 1, 1),
        "expected_end_date": date(2026, 12, 31),
        "status": ProjectStatus.ACTIVE.value,
        "created_by": portal.actors["gov"][0].id,
    }
    project = Project(**{**values, **overrides})
    db.add(project)
    await db.commit()
    return project


def test_public_routes_are_read_only_and_need_no_login() -> None:
    assert len(router.routes) == 6
    for route in router.routes:
        assert route.methods == {"GET"}
        # The database session is the only dependency, so there is no account to read
        assert [dep.call for dep in route.dependant.dependencies] == [get_db]


async def test_project_page_shows_only_approved_fields(portal: Portal) -> None:
    detail = await portal.get()
    assert set(detail) == PROJECT_KEYS | {
        "description",
        "site_address",
        "allocated_budget",
        "milestones",
    }
    assert Decimal(detail["released_amount"]) == Decimal("200000.50")
    assert detail["financial_utilization_pct"] == 20.0
    assert detail["physical_progress_pct"] == 25.0
    assert detail["site_address"] == "Hinjawadi Phase 2, Pune 411057"
    assert detail["milestones"] == [
        {"name": "Pile Foundation & Caps", "due_date": "2026-06-15", "status": "Active"},
        {"name": "Precast Girder Erection", "due_date": "2026-09-30", "status": "Active"},
    ]


async def test_nothing_private_leaks_before_or_after_publishing(portal: Portal) -> None:
    async def everything_public() -> str:
        pages = ["/api/v1/public/overview", "/api/v1/public/projects", portal.base]
        pages += [f"{portal.base}/timeline", f"{portal.base}/audit-summary"]
        pages += [f"{portal.base}/progress-history"]
        responses = [await portal.client.get(page) for page in pages]
        assert [res.status_code for res in responses] == [200] * 6
        return "\n".join(res.text for res in responses)

    before = await everything_public()
    assert EXTERNAL not in before
    assert "AuditFindingRecorded" not in before
    assert (await portal.publish(public_summary=SUMMARY)).status_code == 200
    after = await everything_public()
    assert SUMMARY in after
    for text in (before, after):
        leaked = [secret for secret in portal.private if secret.lower() in text.lower()]
        assert leaked == []
        # Amounts that were only requested are private too
        assert not any(amount in text for amount in ("250000", "98765", "87654"))


async def test_timeline_shows_approved_payments_and_hides_the_rest(portal: Portal) -> None:
    timeline = await portal.get("/timeline")
    assert timeline["currency"] == "INR"
    assert [
        (item["event_type"], item["block_number"], Decimal(item["amount"]), item["milestone_name"])
        for item in timeline["items"]
    ] == [
        ("FundReleaseApproved", 6, Decimal("200000.50"), "Pile Foundation & Caps"),
        ("BudgetAllocated", 2, Decimal("700000"), None),
        ("ProjectCreated", 1, Decimal("1000000"), None),
    ]
    assert set(timeline["items"][0]) == {
        "event_type",
        "occurred_at",
        "block_number",
        "amount",
        "milestone_name",
        "outcome",
    }
    second = await portal.get("/timeline", page=2, limit=2)
    assert (second["total"], [i["event_type"] for i in second["items"]]) == (3, ["ProjectCreated"])


async def test_publish_edit_and_withdraw_a_finding(portal: Portal) -> None:
    assert (await portal.get("/audit-summary"))["items"] == []

    published = await portal.publish(public_summary=f"  {SUMMARY}  ")
    assert published.status_code == 200, published.text
    body = published.json()
    assert (body["is_published"], body["public_summary"]) == (True, SUMMARY)
    assert body["publisher"]["full_name"] == "Meera Patel"
    assert body["published_at"] is not None
    # The signed conclusion is untouched
    assert body["report_narrative"] == "PRIVATE-conclusion"

    [item] = (await portal.get("/audit-summary"))["items"]
    assert set(item) == {"outcome", "summary", "audited_at"}
    assert (item["outcome"], item["summary"]) == (EXTERNAL, SUMMARY)
    newest = (await portal.get("/timeline"))["items"][0]
    assert (newest["event_type"], newest["outcome"]) == ("AuditFindingRecorded", EXTERNAL)
    assert newest["amount"] is None

    await portal.publish(public_summary="Shorter text.")
    assert (await portal.get("/audit-summary"))["items"][0]["summary"] == "Shorter text."

    withdrawn = (await portal.publish(is_published=False)).json()
    assert (withdrawn["is_published"], withdrawn["public_summary"]) == (False, "Shorter text.")
    assert (await portal.get("/audit-summary"))["items"] == []
    assert (await portal.get("/timeline"))["items"][0]["event_type"] == "FundReleaseApproved"


async def test_only_the_government_admin_can_publish(portal: Portal) -> None:
    for role in ("auditor", "officer", "contractor", "padmin"):
        refused = await portal.publish(portal.actors[role][1], public_summary=SUMMARY)
        assert refused.status_code == 403
    assert (await portal.publish({}, public_summary=SUMMARY)).status_code == 401
    invalid = [
        {},
        {"public_summary": "   "},
        {"public_summary": "x" * 1001},
        {"is_published": False, "public_summary": SUMMARY},
        {"public_summary": SUMMARY, "outcome": "Changed"},
    ]
    for payload in invalid:
        assert (await portal.publish(**payload)).status_code == 422
    missing = await portal.client.patch(
        f"/api/v1/auditor/findings/{uuid.uuid4()}/publish-summary",
        headers=portal.gov,
        json={"public_summary": SUMMARY},
    )
    assert missing.json()["error_code"] == "FINDING_NOT_FOUND"
    assert (await portal.get("/audit-summary"))["items"] == []


async def test_findings_list_is_for_the_auditor_and_government_admin(portal: Portal) -> None:
    for role in ("gov", "auditor"):
        listed = await portal.client.get("/api/v1/auditor/findings", headers=portal.actors[role][1])
        assert listed.json()["total"] == 1
        [item] = listed.json()["items"]
        assert (item["id"], item["is_published"]) == (str(portal.finding.id), False)
        assert item["project"]["name"] == portal.project.name
    for role in ("officer", "contractor", "padmin"):
        refused = await portal.client.get(
            "/api/v1/auditor/findings", headers=portal.actors[role][1]
        )
        assert refused.status_code == 403


async def test_drafts_look_like_missing_projects(portal: Portal, db_session: AsyncSession) -> None:
    draft = await _add_project(db_session, portal, name="Secret Draft", status="Draft")
    for path in ("", "/timeline", "/audit-summary"):
        hidden = await portal.client.get(f"/api/v1/public/projects/{draft.id}{path}")
        missing = await portal.client.get(f"/api/v1/public/projects/{uuid.uuid4()}{path}")
        assert hidden.status_code == missing.status_code == 404
        assert hidden.json()["detail"] == missing.json()["detail"]
    listed = await portal.client.get("/api/v1/public/projects", params={"search": "Secret"})
    assert listed.json()["total"] == 0
    refused = await portal.client.get("/api/v1/public/projects", params={"status": "Draft"})
    assert refused.status_code == 422
    overview = (await portal.client.get("/api/v1/public/overview")).json()
    assert (overview["project_count"], overview["categories"]) == (1, ["Transport"])


async def test_list_filters_search_and_pages(portal: Portal, db_session: AsyncSession) -> None:
    clinic = await _add_project(db_session, portal, status=ProjectStatus.COMPLETED.value)
    await _add_project(db_session, portal, name="100% Solar", category="Energy", currency="USD")

    async def names(**params) -> list[str]:
        res = await portal.client.get("/api/v1/public/projects", params=params)
        assert res.status_code == 200, res.text
        assert all(set(item) == PROJECT_KEYS for item in res.json()["items"])
        return sorted(item["name"] for item in res.json()["items"])

    metro = portal.project.name
    assert await names() == ["100% Solar", metro, "Village Clinic"]
    assert await names(region="Pune") == [metro]
    assert await names(category="Healthcare") == ["Village Clinic"]
    assert await names(status="Completed") == ["Village Clinic"]
    assert await names(region="Ernakulam", status="Active") == ["100% Solar"]
    assert await names(search=" hinjawadi ") == [metro]
    assert await names(search=clinic.project_code.lower()) == ["Village Clinic"]
    # Search text is matched as typed, never as a pattern
    assert await names(search="%") == ["100% Solar"]
    assert await names(search="_") == []
    assert len(await names(limit=2)) == 2
    assert len(await names(limit=2, page=2)) == 1
    for bad in ({"limit": 51}, {"page": 0}, {"search": "\x00"}):
        res = await portal.client.get("/api/v1/public/projects", params=bad)
        assert res.status_code == 422


async def test_overdue_projects_are_counted_and_filtered(
    portal: Portal, db_session: AsyncSession
) -> None:
    late = await _add_project(db_session, portal)
    draft = await _add_project(db_session, portal, name="Secret Draft", status="Draft")
    for project, status in ((late, "Missed/Overdue"), (late, "Active"), (draft, "Missed/Overdue")):
        db_session.add(
            Milestone(
                project_id=project.id,
                name="Walls",
                deliverable_description="Build the walls.",
                due_date=date(2026, 6, 15),
                budget_portion=Decimal("1000.00"),
                status=status,
            )
        )
    await db_session.commit()

    listed = (await portal.client.get("/api/v1/public/projects")).json()["items"]
    counts = {item["name"]: item["overdue_milestone_count"] for item in listed}
    assert counts == {"Village Clinic": 1, portal.project.name: 0}
    only_late = await portal.client.get("/api/v1/public/projects", params={"overdue": "true"})
    assert [item["name"] for item in only_late.json()["items"]] == ["Village Clinic"]
    detail = await portal.client.get(f"/api/v1/public/projects/{late.id}")
    assert detail.json()["overdue_milestone_count"] == 1
    overview = (await portal.client.get("/api/v1/public/overview")).json()
    assert overview["overdue_project_count"] == 1
    assert overview["cities"] == ["Kochi", "Pune"]


async def test_overview_keeps_currencies_apart(portal: Portal, db_session: AsyncSession) -> None:
    await _add_project(db_session, portal, status=ProjectStatus.COMPLETED.value)
    await _add_project(db_session, portal, currency="USD", total_budget=Decimal("900.00"))
    overview = (await portal.client.get("/api/v1/public/overview")).json()
    assert (overview["project_count"], overview["completed_count"]) == (3, 1)
    assert [
        (row["currency"], Decimal(row["total_budget"]), Decimal(row["released_amount"]))
        for row in overview["totals"]
    ] == [("INR", 1_500_000, Decimal("200000.50")), ("USD", 900, 0)]
    assert overview["regions"] == ["Ernakulam", "Pune"]
    assert overview["categories"] == ["Healthcare", "Transport"]
