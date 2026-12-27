from datetime import date
from decimal import Decimal
from unittest.mock import AsyncMock

from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.blockchain.relayer import RelayReceipt, get_blockchain_relayer
from app.core.exceptions import AppError
from app.core.security import create_access_token, hash_password
from app.models.enums import FundReleaseStatus, MilestoneStatus, UserRole
from app.models.fund_release import FundRelease
from app.models.milestone import Milestone
from app.models.progress import ProjectProgress
from app.models.project import Project
from app.models.user import User


def _receipt(tx_byte: int, block: int = 10) -> RelayReceipt:
    return RelayReceipt(
        tx_hash="0x" + f"{tx_byte:02x}" * 32,
        block_number=block,
        gas_used=95_000,
        status=1,
    )


def _make_mock_relayer() -> AsyncMock:
    relayer = AsyncMock()
    relayer.create_project.return_value = _receipt(0xA1, block=11)
    relayer.allocate_budget.return_value = _receipt(0xA2, block=12)
    relayer.complete_project.return_value = _receipt(0xA3, block=13)
    return relayer


async def _seed_actors(db: AsyncSession) -> dict[str, tuple[User, dict[str, str]]]:
    specs = [
        ("gov", "gov.proj@publicfunds.local", "Meera Patel", UserRole.GOVERNMENT_ADMIN, None),
        (
            "officer",
            "officer.proj@publicfunds.local",
            "Rajesh Sharma",
            UserRole.DEPARTMENT_OFFICER,
            None,
        ),
        (
            "other_officer",
            "officer2.proj@publicfunds.local",
            "Neha Kulkarni",
            UserRole.DEPARTMENT_OFFICER,
            None,
        ),
        (
            "contractor",
            "contractor.proj@publicfunds.local",
            "Apex Infra",
            UserRole.CONTRACTOR,
            "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        ),
        (
            "auditor",
            "auditor.proj@publicfunds.local",
            "Kiran Rao",
            UserRole.AUDITOR,
            "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
        ),
        (
            "padmin",
            "padmin.proj@publicfunds.local",
            "Platform Admin",
            UserRole.PLATFORM_ADMIN,
            None,
        ),
    ]
    actors: dict[str, tuple[User, dict[str, str]]] = {}
    for key, email, name, role, wallet in specs:
        user = User(
            email=email,
            password_hash=hash_password("TestPass@123"),
            full_name=name,
            role=role.value,
            wallet_address=wallet,
            is_active=True,
        )
        db.add(user)
        await db.flush()
        token, _ = create_access_token(
            user_id=user.id,
            email=user.email,
            role=user.role,
            full_name=user.full_name,
        )
        actors[key] = (user, {"Authorization": f"Bearer {token}"})
    await db.commit()
    return actors


async def test_project_full_draft_active_completed_lifecycle_and_metrics(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    actors = await _seed_actors(db_session)
    _, gov_headers = actors["gov"]
    officer, _ = actors["officer"]
    contractor, _ = actors["contractor"]

    mock_relayer = _make_mock_relayer()
    test_app.dependency_overrides[get_blockchain_relayer] = lambda: mock_relayer

    # 1. List assignable officers
    officers_res = await api_client.get("/api/v1/projects/officers", headers=gov_headers)
    assert officers_res.status_code == 200
    assert len(officers_res.json()) == 2

    # 2. Create project -> Draft + ProjectCreated relayed with exact minor units (x100)
    create_res = await api_client.post(
        "/api/v1/projects",
        headers=gov_headers,
        json={
            "project_code": "PRJ-RD-101",
            "name": "East Ring Road Upgrade",
            "description": (
                "Four-lane resurfacing and stormwater drainage upgrade along East Ring Road."
            ),
            "category": "Roads",
            "state": "Maharashtra",
            "city": "Pune",
            "region_district": "Pune District",
            "site_address": "Survey No. 42, East Ring Road Corridor, Hadapsar, Pune 411028",
            "total_budget": "1000000.00",
            "start_date": "2026-01-15",
            "expected_end_date": "2026-12-31",
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    project_id = created["id"]
    assert created["status"] == "Draft"
    assert created["currency"] == "INR"
    assert created["state"] == "Maharashtra"
    assert created["city"] == "Pune"
    assert created["site_address"].startswith("Survey No. 42")
    assert created["on_chain_id"] >= 1
    assert created["latest_tx_hash"] == _receipt(0xA1).tx_hash
    mock_relayer.create_project.assert_awaited_once_with(
        project_id=created["on_chain_id"],
        total_budget=100_000_000,
        name="East Ring Road Upgrade",
    )

    # 3. Allocate partial budget -> still Draft until officer assigned
    alloc_res = await api_client.post(
        f"/api/v1/projects/{project_id}/budget",
        headers=gov_headers,
        json={"amount": "600000.00"},
    )
    assert alloc_res.status_code == 200
    assert alloc_res.json()["status"] == "Draft"
    assert Decimal(alloc_res.json()["allocated_budget"]) == Decimal("600000.00")

    # Over-budget allocation rejected with 400
    over_res = await api_client.post(
        f"/api/v1/projects/{project_id}/budget",
        headers=gov_headers,
        json={"amount": "400000.01"},
    )
    assert over_res.status_code == 400
    assert over_res.json()["error_code"] == "BUDGET_EXCEEDS_TOTAL"

    # Non-officer assignment rejected with 400
    bad_officer = await api_client.patch(
        f"/api/v1/projects/{project_id}/assign-officer",
        headers=gov_headers,
        json={"officer_id": str(contractor.id)},
    )
    assert bad_officer.status_code == 400
    assert bad_officer.json()["error_code"] == "INVALID_OFFICER_ACCOUNT"

    # 4. Assign active Department Officer -> auto-transitions Draft -> Active
    assign_res = await api_client.patch(
        f"/api/v1/projects/{project_id}/assign-officer",
        headers=gov_headers,
        json={"officer_id": str(officer.id)},
    )
    assert assign_res.status_code == 200
    assert assign_res.json()["status"] == "Active"
    assert assign_res.json()["assigned_officer"]["id"] == str(officer.id)

    # 5. Update metadata while Active (and enforce trimmed min_length on create/update)
    padded_patch = await api_client.patch(
        f"/api/v1/projects/{project_id}",
        headers=gov_headers,
        json={"site_address": "   abc   ", "state": "   x   "},
    )
    assert padded_patch.status_code == 422

    patch_res = await api_client.patch(
        f"/api/v1/projects/{project_id}",
        headers=gov_headers,
        json={"region_district": "  Pune Metro  ", "city": "  Pimpri-Chinchwad  ", "state": None},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["region_district"] == "Pune Metro"
    assert patch_res.json()["city"] == "Pimpri-Chinchwad"
    assert patch_res.json()["state"] == "Maharashtra"

    # 6. Completion preconditions (PDQ-05): Active milestone blocks completion
    m1 = Milestone(
        on_chain_id=1001,
        project_id=created["id"],
        name="Subgrade Compaction",
        deliverable_description="Subgrade compacted over 8km.",
        budget_portion=Decimal("400000.00"),
        due_date=date(2026, 5, 1),
        status=MilestoneStatus.ACTIVE.value,
    )
    m2 = Milestone(
        on_chain_id=1002,
        project_id=created["id"],
        name="Drainage Culverts",
        deliverable_description="Stormwater culverts installed.",
        budget_portion=Decimal("200000.00"),
        due_date=date(2026, 6, 1),
        status=MilestoneStatus.MISSED_OVERDUE.value,
    )
    db_session.add_all([m1, m2])
    await db_session.flush()

    db_session.add(
        ProjectProgress(
            project_id=created["id"],
            milestone_id=m1.id,
            progress_percentage=80,
            description="80% subgrade done",
            recorded_by=officer.id,
        )
    )
    fr_pending = FundRelease(
        on_chain_id=5001,
        project_id=created["id"],
        milestone_id=m1.id,
        contractor_id=contractor.id,
        contractor_wallet=contractor.wallet_address or "",
        requested_amount=Decimal("250000.00"),
        approved_amount=Decimal("0.00"),
        status=FundReleaseStatus.PENDING.value,
    )
    db_session.add(fr_pending)
    await db_session.commit()

    blocked_milestone = await api_client.post(
        f"/api/v1/projects/{project_id}/complete",
        headers=gov_headers,
    )
    assert blocked_milestone.status_code == 400
    assert blocked_milestone.json()["error_code"] == "ACTIVE_MILESTONES_REMAIN"

    # Mark m1 Completed, leaving m2 Missed/Overdue (allowed!) -> now blocked only by pending release
    m1.status = MilestoneStatus.COMPLETED.value
    await db_session.commit()

    blocked_release = await api_client.post(
        f"/api/v1/projects/{project_id}/complete",
        headers=gov_headers,
    )
    assert blocked_release.status_code == 400
    assert blocked_release.json()["error_code"] == "PENDING_RELEASES_REMAIN"

    # Approve fund release ($250k of $1M total = 25.0% financial utilization)
    fr_pending.status = FundReleaseStatus.APPROVED.value
    fr_pending.approved_amount = Decimal("250000.00")
    await db_session.commit()

    # 7. Complete project succeeds (even with Missed/Overdue milestone m2!)
    complete_res = await api_client.post(
        f"/api/v1/projects/{project_id}/complete",
        headers=gov_headers,
    )
    assert complete_res.status_code == 200
    completed = complete_res.json()
    assert completed["status"] == "Completed"
    assert completed["financial_utilization_pct"] == 25.0
    assert completed["physical_progress_pct"] == 40.0  # avg(80, 0)
    assert completed["overdue_milestone_count"] == 1
    assert completed["completed_milestone_count"] == 1
    assert completed["latest_tx_hash"] == _receipt(0xA3).tx_hash
    mock_relayer.complete_project.assert_awaited_once_with(
        project_id=created["on_chain_id"]
    )

    # Completed project is read-only
    readonly_patch = await api_client.patch(
        f"/api/v1/projects/{project_id}",
        headers=gov_headers,
        json={"name": "Should Fail"},
    )
    assert readonly_patch.status_code == 400
    assert readonly_patch.json()["error_code"] == "PROJECT_COMPLETED_READONLY"


async def test_project_creation_rolls_back_when_blockchain_relayer_fails(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    actors = await _seed_actors(db_session)
    _, gov_headers = actors["gov"]

    failing_relayer = _make_mock_relayer()
    failing_relayer.create_project.side_effect = AppError(
        status_code=502,
        detail="Hardhat node unreachable.",
        error_code="BLOCKCHAIN_UNAVAILABLE",
    )
    test_app.dependency_overrides[get_blockchain_relayer] = lambda: failing_relayer

    res = await api_client.post(
        "/api/v1/projects",
        headers=gov_headers,
        json={
            "project_code": "PRJ-ROLLBACK-1",
            "name": "Should Roll Back Project",
            "description": "This project must never persist if Hardhat relay fails.",
            "category": "Water",
            "state": "Maharashtra",
            "city": "Nashik",
            "region_district": "Nashik",
            "site_address": "Plot 9, Godavari Water Treatment Plant, Nashik",
            "total_budget": "500000.00",
            "start_date": "2026-02-01",
            "expected_end_date": "2026-08-01",
        },
    )
    assert res.status_code == 502
    assert res.json()["error_code"] == "BLOCKCHAIN_UNAVAILABLE"

    stored = (
        await db_session.execute(
            select(Project).where(Project.project_code == "PRJ-ROLLBACK-1")
        )
    ).scalar_one_or_none()
    assert stored is None


async def test_project_rbac_and_role_scoped_visibility(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    actors = await _seed_actors(db_session)
    _, gov_headers = actors["gov"]
    officer, officer_headers = actors["officer"]
    _, other_officer_headers = actors["other_officer"]
    _, contractor_headers = actors["contractor"]
    _, auditor_headers = actors["auditor"]
    _, padmin_headers = actors["padmin"]

    test_app.dependency_overrides[get_blockchain_relayer] = _make_mock_relayer

    # Non-Gov-Admin blocked from creating project
    for headers in (officer_headers, contractor_headers, auditor_headers, padmin_headers):
        denied = await api_client.post(
            "/api/v1/projects",
            headers=headers,
            json={
                "name": "Unauthorized Project",
                "description": "Should be rejected by server-side RBAC.",
                "category": "Education",
                "state": "Maharashtra",
                "city": "Nagpur",
                "region_district": "Nagpur",
                "site_address": "Sector 4, Civil Lines, Nagpur",
                "total_budget": "100000.00",
                "start_date": "2026-01-01",
                "expected_end_date": "2026-06-01",
            },
        )
        assert denied.status_code == 403

    # Platform Admin blocked from listing projects (PDQ-07)
    padmin_list = await api_client.get("/api/v1/projects", headers=padmin_headers)
    assert padmin_list.status_code == 403

    # Create Draft project and Active project (assigned to `officer`)
    draft_res = await api_client.post(
        "/api/v1/projects",
        headers=gov_headers,
        json={
            "project_code": "PRJ-DRAFT-1",
            "name": "Draft Primary School",
            "description": "New classroom wing currently in draft stage.",
            "category": "Education",
            "state": "Maharashtra",
            "city": "Satara",
            "region_district": "Satara",
            "site_address": "Ward 3, Station Road, Satara 415001",
            "currency": "USD",
            "total_budget": "300000.00",
            "start_date": "2026-03-01",
            "expected_end_date": "2026-11-01",
        },
    )
    assert draft_res.status_code == 201
    assert draft_res.json()["currency"] == "USD"
    draft_id = draft_res.json()["id"]

    active_res = await api_client.post(
        "/api/v1/projects",
        headers=gov_headers,
        json={
            "project_code": "PRJ-ACT-1",
            "name": "Active Rural Clinic",
            "description": "District primary healthcare center modernization.",
            "category": "Healthcare",
            "state": "Maharashtra",
            "city": "Kolhapur",
            "region_district": "Kolhapur",
            "site_address": "Main Hospital Road, Karvir, Kolhapur 416002",
            "total_budget": "800000.00",
            "start_date": "2026-02-01",
            "expected_end_date": "2026-10-01",
        },
    )
    assert active_res.status_code == 201
    active_id = active_res.json()["id"]

    # Assign officer first, then allocate budget -> auto-transitions Draft -> Active
    r1 = await api_client.post(
        f"/api/v1/projects/{active_id}/assign-officer",
        headers=gov_headers,
        json={"officer_id": str(officer.id)},
    )
    assert r1.status_code == 200
    assert r1.json()["status"] == "Draft"

    r2 = await api_client.post(
        f"/api/v1/projects/{active_id}/budget",
        headers=gov_headers,
        json={"amount": "800000.00"},
    )
    assert r2.status_code == 200
    assert r2.json()["status"] == "Active"

    # Auditor sees both Draft and Active
    auditor_list = await api_client.get("/api/v1/projects", headers=auditor_headers)
    assert auditor_list.status_code == 200
    assert auditor_list.json()["total"] == 2

    # Contractor sees only Active (not Draft) and gets 403 on Draft detail
    contractor_list = await api_client.get("/api/v1/projects", headers=contractor_headers)
    assert contractor_list.status_code == 200
    assert contractor_list.json()["total"] == 1
    assert contractor_list.json()["items"][0]["id"] == active_id

    contractor_draft = await api_client.get(
        f"/api/v1/projects/{draft_id}", headers=contractor_headers
    )
    assert contractor_draft.status_code == 403

    # Assigned Officer sees active_id; other Officer sees 0 and gets 403 on active_id
    officer_list = await api_client.get("/api/v1/projects", headers=officer_headers)
    assert officer_list.status_code == 200
    assert officer_list.json()["total"] == 1
    assert officer_list.json()["items"][0]["id"] == active_id

    other_list = await api_client.get("/api/v1/projects", headers=other_officer_headers)
    assert other_list.status_code == 200
    assert other_list.json()["total"] == 0

    other_detail = await api_client.get(
        f"/api/v1/projects/{active_id}", headers=other_officer_headers
    )
    assert other_detail.status_code == 403
