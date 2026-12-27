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
from app.models.enums import MilestoneStatus, ProjectStatus, UserRole
from app.models.milestone import Milestone
from app.models.project import Project
from app.models.user import User


def _receipt(tx_byte: int, block: int = 20) -> RelayReceipt:
    return RelayReceipt(
        tx_hash="0x" + f"{tx_byte:02x}" * 32,
        block_number=block,
        gas_used=110_000,
        status=1,
    )


def _make_mock_relayer() -> AsyncMock:
    relayer = AsyncMock()
    relayer.define_milestone.return_value = _receipt(0xB1, block=21)
    return relayer


async def _seed_actors_and_projects(
    db: AsyncSession,
) -> tuple[dict[str, tuple[User, dict[str, str]]], Project, Project]:
    specs = [
        ("gov", "gov.mile@publicfunds.local", "Meera Patel", UserRole.GOVERNMENT_ADMIN),
        ("officer", "officer.mile@publicfunds.local", "Eren Yeager", UserRole.DEPARTMENT_OFFICER),
        (
            "other_officer",
            "officer2.mile@publicfunds.local",
            "Neha Kulkarni",
            UserRole.DEPARTMENT_OFFICER,
        ),
        ("contractor", "contractor.mile@publicfunds.local", "Apex Infra", UserRole.CONTRACTOR),
        ("auditor", "auditor.mile@publicfunds.local", "Kiran Rao", UserRole.AUDITOR),
        ("padmin", "padmin.mile@publicfunds.local", "Platform Admin", UserRole.PLATFORM_ADMIN),
    ]
    actors: dict[str, tuple[User, dict[str, str]]] = {}
    for key, email, name, role in specs:
        user = User(
            email=email,
            password_hash=hash_password("TestPass@123"),
            full_name=name,
            role=role.value,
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

    gov_user, _ = actors["gov"]
    officer_user, _ = actors["officer"]

    active_project = Project(
        on_chain_id=101,
        project_code="PRJ-MILE-ACT",
        name="Western Corridor Flyover",
        description="Four-lane urban flyover with pedestrian walkways.",
        category="Roads",
        state="Maharashtra",
        city="Pune",
        region_district="Pune",
        site_address="Baner Road Junction, Pune 411045",
        currency="INR",
        total_budget=Decimal("1000000.00"),
        allocated_budget=Decimal("600000.00"),
        disbursed_amount=Decimal("0.00"),
        start_date=date(2026, 1, 15),
        expected_end_date=date(2026, 12, 31),
        status=ProjectStatus.ACTIVE.value,
        assigned_officer_id=officer_user.id,
        created_by=gov_user.id,
    )
    draft_project = Project(
        on_chain_id=102,
        project_code="PRJ-MILE-DRF",
        name="Draft Water Pipeline",
        description="Draft municipal water pipeline project.",
        category="Water",
        state="Maharashtra",
        city="Nashik",
        region_district="Nashik",
        site_address="Gangapur Road, Nashik 422005",
        currency="INR",
        total_budget=Decimal("500000.00"),
        allocated_budget=Decimal("0.00"),
        disbursed_amount=Decimal("0.00"),
        start_date=date(2026, 2, 1),
        expected_end_date=date(2026, 10, 1),
        status=ProjectStatus.DRAFT.value,
        assigned_officer_id=officer_user.id,
        created_by=gov_user.id,
    )
    db.add_all([active_project, draft_project])
    await db.commit()
    return actors, active_project, draft_project


async def test_milestone_define_budget_cap_progress_monotonic_and_officer_completion(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    actors, active_project, _ = await _seed_actors_and_projects(db_session)
    _, officer_headers = actors["officer"]

    mock_relayer = _make_mock_relayer()
    test_app.dependency_overrides[get_blockchain_relayer] = lambda: mock_relayer

    # 1. Define Milestone 1 -> anchors MilestoneDefined on-chain with exact minor units
    m1_res = await api_client.post(
        f"/api/v1/projects/{active_project.id}/milestones",
        headers=officer_headers,
        json={
            "name": "Foundation & Piling",
            "deliverable_description": "Complete 24 reinforced concrete foundation piles.",
            "budget_portion": "400000.00",
            "due_date": "2026-06-01",
        },
    )
    assert m1_res.status_code == 201
    m1 = m1_res.json()
    assert m1["status"] == "Active"
    assert m1["on_chain_id"] >= 1
    assert m1["physical_progress_pct"] == 0
    assert m1["latest_tx_hash"] == _receipt(0xB1).tx_hash
    mock_relayer.define_milestone.assert_awaited_once_with(
        project_id=101,
        milestone_id=m1["on_chain_id"],
        budget_portion=40_000_000,
        due_date_iso="2026-06-01",
    )

    # 2. Budget cap check: remaining allocated budget is 200,000.00
    over_res = await api_client.post(
        f"/api/v1/projects/{active_project.id}/milestones",
        headers=officer_headers,
        json={
            "name": "Deck Girder Launch",
            "deliverable_description": "Install precast concrete deck girders across piers.",
            "budget_portion": "200000.01",
            "due_date": "2026-09-15",
        },
    )
    assert over_res.status_code == 400
    assert over_res.json()["error_code"] == "MILESTONE_BUDGET_EXCEEDS_ALLOCATED"

    # Due date before project start date rejected with 422
    bad_date = await api_client.post(
        f"/api/v1/projects/{active_project.id}/milestones",
        headers=officer_headers,
        json={
            "name": "Early Survey",
            "deliverable_description": "Geotechnical survey prior to start date.",
            "budget_portion": "50000.00",
            "due_date": "2026-01-01",
        },
    )
    assert bad_date.status_code == 422
    assert bad_date.json()["error_code"] == "INVALID_DUE_DATE"

    # Define Milestone 2 within remaining allocated budget
    m2_res = await api_client.post(
        f"/api/v1/projects/{active_project.id}/milestones",
        headers=officer_headers,
        json={
            "name": "Pier Cap Construction",
            "deliverable_description": "Cast and cure pier caps for all 12 spans.",
            "budget_portion": "200000.00",
            "due_date": "2026-08-30",
        },
    )
    assert m2_res.status_code == 201
    m2 = m2_res.json()

    # 3. Record monotonic physical progress on Milestone 1 (35% -> 75%)
    p1 = await api_client.post(
        f"/api/v1/milestones/{m1['id']}/progress",
        headers=officer_headers,
        json={
            "progress_percentage": 35,
            "description": "Completed excavation and first 9 foundation piles.",
        },
    )
    assert p1.status_code == 201
    assert p1.json()["progress_percentage"] == 35
    assert p1.json()["recorder"]["full_name"] == "Eren Yeager"

    p2 = await api_client.post(
        f"/api/v1/milestones/{m1['id']}/progress",
        headers=officer_headers,
        json={
            "progress_percentage": 75,
            "description": "18 of 24 piles poured and load-tested on site.",
        },
    )
    assert p2.status_code == 201

    # Decreasing physical progress rejected with 400
    decrease = await api_client.post(
        f"/api/v1/milestones/{m1['id']}/progress",
        headers=officer_headers,
        json={
            "progress_percentage": 60,
            "description": "Attempted backward progress adjustment.",
        },
    )
    assert decrease.status_code == 400
    assert decrease.json()["error_code"] == "PROGRESS_CANNOT_DECREASE"

    # Progress history returns newest-first entries
    hist_res = await api_client.get(
        f"/api/v1/milestones/{m1['id']}/progress",
        headers=officer_headers,
    )
    assert hist_res.status_code == 200
    hist = hist_res.json()
    assert len(hist) == 2
    assert hist[0]["progress_percentage"] == 75
    assert hist[1]["progress_percentage"] == 35

    # List milestones & Project detail both compute physical progress separately from financial %
    list_res = await api_client.get(
        f"/api/v1/projects/{active_project.id}/milestones",
        headers=officer_headers,
    )
    assert list_res.status_code == 200
    list_body = list_res.json()
    assert list_body["total"] == 2
    assert Decimal(list_body["total_milestone_budget"]) == Decimal("600000.00")
    assert Decimal(list_body["remaining_milestone_budget"]) == Decimal("0.00")
    assert list_body["project_physical_progress_pct"] == 37.5

    proj_res = await api_client.get(
        f"/api/v1/projects/{active_project.id}",
        headers=officer_headers,
    )
    assert proj_res.status_code == 200
    assert proj_res.json()["physical_progress_pct"] == 37.5
    assert proj_res.json()["financial_utilization_pct"] == 0.0

    # 4. Explicit Officer completion (PostgreSQL transition only; no extra relayer call)
    relay_calls_before = mock_relayer.define_milestone.await_count
    complete_res = await api_client.post(
        f"/api/v1/milestones/{m1['id']}/complete",
        headers=officer_headers,
    )
    assert complete_res.status_code == 200
    assert complete_res.json()["status"] == "Completed"
    assert complete_res.json()["completed_at"] is not None
    assert mock_relayer.define_milestone.await_count == relay_calls_before

    # Completed milestone cannot accept new progress or be completed again
    after_done = await api_client.post(
        f"/api/v1/milestones/{m1['id']}/progress",
        headers=officer_headers,
        json={"progress_percentage": 100, "description": "Late progress entry."},
    )
    assert after_done.status_code == 400
    assert after_done.json()["error_code"] == "MILESTONE_ALREADY_COMPLETED"

    # Missed/Overdue milestone CAN still be completed explicitly by the Officer
    m2_row = (
        await db_session.execute(select(Milestone).where(Milestone.id == m2["id"]))
    ).scalar_one()
    m2_row.status = MilestoneStatus.MISSED_OVERDUE.value
    await db_session.commit()

    m2_complete = await api_client.post(
        f"/api/v1/milestones/{m2['id']}/complete",
        headers=officer_headers,
    )
    assert m2_complete.status_code == 200
    assert m2_complete.json()["status"] == "Completed"


async def test_milestone_creation_rolls_back_on_relayer_failure_and_blocks_draft_project(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    actors, active_project, draft_project = await _seed_actors_and_projects(db_session)
    _, officer_headers = actors["officer"]
    active_project_id = active_project.id
    draft_project_id = draft_project.id

    failing_relayer = _make_mock_relayer()
    failing_relayer.define_milestone.side_effect = AppError(
        status_code=502,
        detail="Hardhat node unreachable.",
        error_code="BLOCKCHAIN_UNAVAILABLE",
    )
    test_app.dependency_overrides[get_blockchain_relayer] = lambda: failing_relayer

    # Draft project cannot define milestones
    draft_res = await api_client.post(
        f"/api/v1/projects/{draft_project_id}/milestones",
        headers=officer_headers,
        json={
            "name": "Draft Milestone",
            "deliverable_description": "Should be rejected while project is in Draft.",
            "budget_portion": "50000.00",
            "due_date": "2026-06-01",
        },
    )
    assert draft_res.status_code == 400
    assert draft_res.json()["error_code"] == "PROJECT_NOT_ACTIVE"

    # Relayer failure rolls back staged milestone row
    fail_res = await api_client.post(
        f"/api/v1/projects/{active_project_id}/milestones",
        headers=officer_headers,
        json={
            "name": "Rollback Milestone",
            "deliverable_description": "Must roll back if Hardhat defineMilestone fails.",
            "budget_portion": "100000.00",
            "due_date": "2026-07-01",
        },
    )
    assert fail_res.status_code == 502
    assert fail_res.json()["error_code"] == "BLOCKCHAIN_UNAVAILABLE"

    stored = (
        await db_session.execute(
            select(Milestone).where(Milestone.project_id == active_project_id)
        )
    ).scalars().all()
    assert stored == []


async def test_milestone_rbac_enforces_assigned_officer_only_and_role_visibility(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    actors, active_project, _ = await _seed_actors_and_projects(db_session)
    _, gov_headers = actors["gov"]
    _, officer_headers = actors["officer"]
    _, other_officer_headers = actors["other_officer"]
    _, contractor_headers = actors["contractor"]
    _, auditor_headers = actors["auditor"]
    _, padmin_headers = actors["padmin"]

    test_app.dependency_overrides[get_blockchain_relayer] = _make_mock_relayer

    # Non-officers and unassigned officer are blocked from defining milestones
    for headers in (
        gov_headers,
        other_officer_headers,
        contractor_headers,
        auditor_headers,
        padmin_headers,
    ):
        denied = await api_client.post(
            f"/api/v1/projects/{active_project.id}/milestones",
            headers=headers,
            json={
                "name": "Unauthorized Milestone",
                "deliverable_description": "Should be rejected by milestone RBAC.",
                "budget_portion": "100000.00",
                "due_date": "2026-07-01",
            },
        )
        assert denied.status_code == 403

    # Assigned officer creates a milestone
    created = await api_client.post(
        f"/api/v1/projects/{active_project.id}/milestones",
        headers=officer_headers,
        json={
            "name": "Authorized Milestone",
            "deliverable_description": "Created cleanly by assigned Department Officer.",
            "budget_portion": "150000.00",
            "due_date": "2026-07-01",
        },
    )
    assert created.status_code == 201
    milestone_id = created.json()["id"]

    # Non-assigned roles cannot log progress or complete milestone
    for headers in (
        gov_headers,
        other_officer_headers,
        contractor_headers,
        auditor_headers,
        padmin_headers,
    ):
        p_denied = await api_client.post(
            f"/api/v1/milestones/{milestone_id}/progress",
            headers=headers,
            json={"progress_percentage": 20, "description": "Unauthorized update."},
        )
        assert p_denied.status_code == 403

        c_denied = await api_client.post(
            f"/api/v1/milestones/{milestone_id}/complete",
            headers=headers,
        )
        assert c_denied.status_code == 403

    # Gov Admin, Contractor, Auditor, and assigned Officer can read milestones
    for headers in (gov_headers, officer_headers, contractor_headers, auditor_headers):
        ok_list = await api_client.get(
            f"/api/v1/projects/{active_project.id}/milestones", headers=headers
        )
        assert ok_list.status_code == 200
        assert ok_list.json()["total"] == 1

        ok_detail = await api_client.get(
            f"/api/v1/milestones/{milestone_id}", headers=headers
        )
        assert ok_detail.status_code == 200

    # Platform Admin and unassigned Officer cannot read milestones
    for headers in (padmin_headers, other_officer_headers):
        blocked = await api_client.get(
            f"/api/v1/projects/{active_project.id}/milestones", headers=headers
        )
        assert blocked.status_code == 403

    # Trimmed min_length validation rejects whitespace-padded short text with 422
    padded_short = await api_client.post(
        f"/api/v1/projects/{active_project.id}/milestones",
        headers=officer_headers,
        json={
            "name": "  ab  ",
            "deliverable_description": "Valid deliverable text for milestone.",
            "budget_portion": "50000.00",
            "due_date": "2026-07-01",
        },
    )
    assert padded_short.status_code == 422

    padded_note = await api_client.post(
        f"/api/v1/milestones/{milestone_id}/progress",
        headers=officer_headers,
        json={"progress_percentage": 10, "description": "  ok  "},
    )
    assert padded_note.status_code == 422
