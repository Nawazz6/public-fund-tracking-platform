from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.dashboard import get_system_status
from app.models.ai_flag import AIFlag
from app.models.audit_finding import AuditFinding
from app.models.enums import FundReleaseStatus, MilestoneStatus, ProjectStatus
from app.models.escalation import Escalation
from app.models.fund_release import FundRelease
from app.models.milestone import Milestone
from app.models.progress import ProjectProgress
from app.models.project import Project
from app.schemas.dashboard import SystemStatus
from tests.test_fund_releases import CONTRACTOR_WALLET, _seed_fund_release_fixture

BASE = "/api/v1/dashboard"
ROLE_KEYS = {
    "government": "gov",
    "officer": "officer",
    "contractor": "contractor",
    "auditor": "auditor",
    "platform": "padmin",
}
START = datetime(2026, 2, 1, tzinfo=UTC)


LEVELS = {30: "LOW", 69: "HIGH", 70: "MEDIUM", 95: "HIGH"}


def _factor(severity: str) -> dict[str, str]:
    return {
        "capability": "AI-CAP-01",
        "name": "Financial-Physical Mismatch",
        "severity": severity,
        "metric_observed": "gap",
        "narrative": "Money is ahead of the work.",
    }


class World:
    def __init__(self, client, db, actors, project, other, m1, m2) -> None:
        self.client, self.db, self.actors = client, db, actors
        self.project, self.other, self.m1, self.m2 = project, other, m1, m2

    async def get(self, path: str, actor: str, expect: int = 200):
        res = await self.client.get(path, headers=self.actors[actor][1])
        assert res.status_code == expect, res.text
        return res.json()

    def release(self, status: FundReleaseStatus, day: int, *, by="contractor", **values):
        self.db.add(
            FundRelease(
                **{
                    "project_id": self.project.id,
                    "milestone_id": self.m1.id,
                    "contractor_id": self.actors[by][0].id,
                    "contractor_wallet": CONTRACTOR_WALLET,
                    "requested_amount": Decimal("1000.00"),
                    "approved_amount": Decimal("0.00"),
                    "status": status.value,
                    "created_at": START + timedelta(days=day),
                    "decided_at": START + timedelta(days=day),
                    **values,
                }
            )
        )


@pytest.fixture
async def world(api_client: AsyncClient, db_session: AsyncSession) -> World:
    db = db_session
    actors, project, m1, m2 = await _seed_fund_release_fixture(db)
    today = date.today()
    project.created_at = START
    m1.created_at = m2.created_at = START + timedelta(days=1)
    m1.status, m1.due_date = MilestoneStatus.MISSED_OVERDUE.value, today - timedelta(days=10)
    m2.due_date = today + timedelta(days=5)
    other = Project(
        project_code="PRJ-OTHER-1",
        name="Other Officer Dam",
        description="Assigned to someone else.",
        category="Water",
        state="Kerala",
        city="Kochi",
        region_district="Ernakulam",
        site_address="1 Dam Road",
        currency="USD",
        total_budget=Decimal("5000.00"),
        start_date=date(2026, 1, 1),
        expected_end_date=date(2027, 12, 31),
        status=ProjectStatus.ACTIVE.value,
        assigned_officer_id=actors["other_officer"][0].id,
        created_by=actors["gov"][0].id,
    )
    db.add(other)
    await db.flush()
    db.add(
        Milestone(
            project_id=other.id,
            name="Other milestone",
            deliverable_description="Wall",
            budget_portion=Decimal("1000.00"),
            due_date=today - timedelta(days=30),
            status=MilestoneStatus.MISSED_OVERDUE.value,
        )
    )
    await db.flush()
    return World(api_client, db, actors, project, other, m1, m2)


async def test_each_dashboard_is_only_for_its_own_role(world: World, test_app) -> None:
    test_app.dependency_overrides[get_system_status] = lambda: SystemStatus(
        database=True, blockchain=False, ai_model=False
    )
    for path, owner in ROLE_KEYS.items():
        assert (await world.client.get(f"{BASE}/{path}")).status_code == 401
        for actor in ROLE_KEYS.values():
            await world.get(f"{BASE}/{path}", actor, 200 if actor == owner else 403)


async def test_government_totals_and_projects_at_risk(world: World) -> None:
    S = FundReleaseStatus
    world.release(S.APPROVED, 3, approved_amount=Decimal("200000.00"))
    world.release(S.PENDING_ADMIN_DECISION, 9)
    world.release(S.PENDING_ADMIN_DECISION, 5, by="contractor2")
    world.release(S.PENDING, 6)
    for number, (score, status) in enumerate(
        [(92, "Open"), (66, "Under Review"), (99, "Escalated Externally")]
    ):
        world.db.add(
            AIFlag(
                on_chain_id=9500 + number,
                project_id=world.project.id,
                trigger_event_type="FundReleaseApproved",
                risk_score=score,
                anomaly_types=["AI-CAP-01"],
                contributing_factors=[_factor("HIGH" if score == 92 else "MEDIUM")],
                status=status,
                created_at=START + timedelta(days=number),
            )
        )
    world.db.add(
        Escalation(
            project_id=world.project.id,
            reason="Check this",
            escalated_by=world.actors["gov"][0].id,
        )
    )
    await world.db.commit()

    data = await world.get(f"{BASE}/government", "gov")
    assert data["active_project_count"] == 2
    assert data["pending_approval_count"] == 2
    assert data["active_flag_count"] == 2
    assert data["overdue_milestone_count"] == 2
    assert data["open_escalation_count"] == 1
    assert "do not establish fraud" in data["disclaimer"]
    # Rupees and dollars are never added together
    assert [
        (t["currency"], Decimal(t["total_budget"]), Decimal(t["released_amount"]))
        for t in data["totals"]
    ] == [("INR", Decimal(1000000), Decimal(200000)), ("USD", Decimal(5000), Decimal(0))]
    # The longest-waiting request comes first
    assert [r["contractor_name"] for r in data["pending_approvals"]] == [
        "Zenith Builders",
        "Apex Infra",
    ]
    projects = {p["name"]: p for p in data["projects"]}
    risky = projects[world.project.name]
    assert (risky["active_flag_count"], risky["highest_active_score"]) == (2, 92)
    assert risky["highest_active_severity"] == "HIGH"
    assert risky["latest_risk_score"] == 99
    assert risky["financial_utilization_pct"] == 20.0
    assert projects["Other Officer Dam"]["latest_risk_score"] is None
    assert [m["days_overdue"] for m in data["overdue_milestones"]] == [30, 10]


async def test_officer_sees_only_assigned_projects_and_no_ai_results(world: World) -> None:
    world.release(FundReleaseStatus.PENDING, 4)
    world.release(FundReleaseStatus.UNDER_REVIEW, 2)
    world.release(FundReleaseStatus.PENDING_ADMIN_DECISION, 1)
    await world.db.commit()

    res = await world.client.get(f"{BASE}/officer", headers=world.actors["officer"][1])
    data = res.json()
    assert "Other" not in res.text
    assert "risk" not in res.text.lower()
    assert [p["name"] for p in data["projects"]] == [world.project.name]
    assert data["pending_verification_count"] == 2
    assert [r["status"] for r in data["pending_verifications"]] == ["Under Review", "Pending"]
    assert (data["due_soon_count"], data["overdue_milestone_count"]) == (1, 1)
    assert data["due_soon_milestones"][0]["days_overdue"] == -5

    other = await world.get(f"{BASE}/officer", "other_officer")
    assert other["pending_verification_count"] == 0
    assert [p["name"] for p in other["projects"]] == ["Other Officer Dam"]


async def test_contractor_sees_only_own_requests(world: World) -> None:
    S = FundReleaseStatus
    world.release(S.REJECTED, 1, rejection_reason="Old problem")
    world.release(S.APPROVED, 2, approved_amount=Decimal("10.00"))
    world.release(S.REJECTED, 3, rejection_reason="Blurry invoice", milestone_id=world.m2.id)
    world.release(S.PENDING, 4)
    world.release(S.REJECTED, 5, by="contractor2", rejection_reason="Someone else")
    await world.db.commit()

    res = await world.client.get(f"{BASE}/contractor", headers=world.actors["contractor"][1])
    data = res.json()
    assert "Someone else" not in res.text and "Zenith" not in res.text
    assert "risk" not in res.text.lower()
    assert (data["in_progress_count"], data["approved_count"], data["rejected_count"]) == (1, 1, 2)
    # The first rejection was answered by a newer request, so only one still needs work
    assert [r["rejection_reason"] for r in data["releases_to_fix"]] == ["Blurry invoice"]
    assert [r["status"] for r in data["recent_releases"]] == [
        "Pending",
        "Rejected",
        "Approved",
        "Rejected",
    ]
    assert data["open_milestone_count"] == 3


async def test_auditor_workload_and_findings_of_one_project(world: World) -> None:
    auditor = world.actors["auditor"][0]
    flags = [
        AIFlag(
            on_chain_id=9600 + score,
            project_id=world.project.id,
            trigger_event_type="FundReleaseApproved",
            risk_score=score,
            anomaly_types=["AI-CAP-01"],
            # The strongest factor decides the level, not the score
            contributing_factors=[_factor(level) for level in ("LOW", LEVELS[score])],
            status=status,
        )
        for score, status in [(30, "Open"), (69, "Open"), (70, "Under Review")]
        + [(95, "Reviewed — No Action")]
    ]
    escalations = [
        Escalation(
            project_id=world.project.id,
            reason=f"Reason {status}",
            escalated_by=world.actors["gov"][0].id,
            status=status,
        )
        for status in ("Open", "Escalated Externally")
    ]
    world.db.add_all([*flags, *escalations])
    await world.db.flush()
    # An open escalation about the only flag of a project must not break the flag list
    escalations[0].flag_id = flags[2].id
    escalations[0].project_id = flags[2].project_id = world.other.id
    world.db.add(
        AuditFinding(
            on_chain_id=9700,
            project_id=world.project.id,
            flag_id=flags[3].id,
            auditor_id=auditor.id,
            auditor_wallet=auditor.wallet_address,
            outcome="Reviewed — No Action Required",
            report_narrative="Fine.",
            report_ipfs_cid="bafyreport",
            tx_hash="0x" + "a" * 64,
        )
    )
    await world.db.commit()
    world.db.expunge_all()  # A real request starts with nothing loaded

    data = await world.get(f"{BASE}/auditor", "auditor")
    assert data["severity"] == {"low": 1, "medium": 1, "high": 1}
    assert data["active_flag_count"] == 3
    assert [f["risk_score"] for f in data["flags"]] == [70, 69, 30]
    assert data["open_escalation_count"] == 1
    assert [e["reason"] for e in data["escalations"]] == ["Reason Open"]
    assert data["finding_count"] == 1

    url = "/api/v1/auditor/findings?project_id="
    mine = await world.get(url + str(world.project.id), "gov")
    assert [f["report_ipfs_cid"] for f in mine["items"]] == ["bafyreport"]
    assert (await world.get(url + str(world.other.id), "gov"))["total"] == 0


async def test_platform_dashboard_has_accounts_but_no_money(world: World, test_app) -> None:
    test_app.dependency_overrides[get_system_status] = lambda: SystemStatus(
        database=True, blockchain=False, ai_model=True
    )
    world.actors["contractor2"][0].is_active = False
    await world.db.commit()
    res = await world.client.get(f"{BASE}/platform", headers=world.actors["padmin"][1])
    data = res.json()
    assert (data["user_count"], data["active_user_count"], data["project_count"]) == (8, 7, 2)
    assert {"role": "CONTRACTOR", "active": 2, "inactive": 1} in data["roles"]
    assert data["system"] == {"database": True, "blockchain": False, "ai_model": True}
    for private in ("budget", "amount", "risk", "flag", world.project.name):
        assert private not in res.text


async def test_progress_history_replays_money_and_work(world: World) -> None:
    release = FundReleaseStatus.APPROVED
    world.release(release, 2, approved_amount=Decimal("100000.00"))
    world.release(release, 6, approved_amount=Decimal("150000.00"))
    world.release(FundReleaseStatus.REJECTED, 7)
    # A later, lower entry never moves the work backwards
    for day, percent in ((4, 40), (5, 30), (8, 60)):
        world.db.add(
            ProjectProgress(
                project_id=world.project.id,
                milestone_id=world.m1.id,
                progress_percentage=percent,
                description="PRIVATE-note",
                recorded_by=world.actors["officer"][0].id,
                created_at=START + timedelta(days=day),
            )
        )
    # Completed without any progress entry counts as fully done
    world.m2.status = MilestoneStatus.COMPLETED.value
    world.m2.completed_at = START + timedelta(days=9)
    await world.db.commit()

    path = f"/projects/{world.project.id}/progress-history"
    items = (await world.get("/api/v1" + path, "officer"))["items"]
    assert [(i["financial_pct"], i["physical_pct"]) for i in items] == [
        (0.0, 0.0),
        (10.0, 0.0),
        (10.0, 20.0),
        (25.0, 20.0),
        (25.0, 30.0),
        (25.0, 80.0),
        (25.0, 80.0),
    ]
    detail = await world.get(f"/api/v1/projects/{world.project.id}", "officer")
    assert items[-1]["physical_pct"] == detail["physical_progress_pct"]
    assert items[-1]["financial_pct"] == detail["financial_utilization_pct"]

    await world.get("/api/v1" + path, "other_officer", 403)
    await world.get("/api/v1" + path, "padmin", 403)
    public = (await world.client.get("/api/v1/public" + path)).json()
    assert [set(item) for item in public["items"]] == [
        {"at", "financial_pct", "physical_pct"}
    ] * 7


async def test_progress_history_of_an_empty_project_and_a_draft(world: World) -> None:
    path = f"/projects/{world.other.id}/progress-history"
    items = (await world.get("/api/v1" + path, "gov"))["items"]
    assert [(i["financial_pct"], i["physical_pct"]) for i in items] == [(0.0, 0.0)] * 2
    world.other.status = ProjectStatus.DRAFT.value
    await world.db.commit()
    assert (await world.client.get("/api/v1/public" + path)).status_code == 404
