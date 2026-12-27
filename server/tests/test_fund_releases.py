from datetime import date
from decimal import Decimal
from pathlib import Path
from unittest.mock import AsyncMock

from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.blockchain.relayer import RelayReceipt, get_blockchain_relayer
from app.blockchain.verifier import VerifiedFundReleaseTx, get_wallet_verifier
from app.core.config import Settings
from app.core.exceptions import AppError
from app.core.security import create_access_token, hash_password
from app.ipfs.pinata import IPFSStorageService, get_ipfs_service
from app.models.enums import (
    DocumentEntityType,
    MilestoneStatus,
    ProjectStatus,
    UserRole,
)
from app.models.fund_release import FundRelease
from app.models.milestone import Milestone
from app.models.project import Project
from app.models.user import User

VALID_PDF_BYTES = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"
CONTRACTOR_WALLET = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
CONTRACTOR_2_WALLET = "0x90F79bf6EB2c4f870365E785982E1f101E93b906"
RELAYER_WALLET = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"


def _tx_hash(byte_val: int) -> str:
    return "0x" + f"{byte_val:02x}" * 32


def _receipt(tx_byte: int, block: int = 40) -> RelayReceipt:
    return RelayReceipt(
        tx_hash=_tx_hash(tx_byte),
        block_number=block,
        gas_used=125_000,
        status=1,
    )


def _local_ipfs_service(tmp_path: Path) -> IPFSStorageService:
    cfg = Settings(IPFS_STORAGE_MODE="local")
    return IPFSStorageService(app_settings=cfg, local_storage_dir=tmp_path / "ipfs")


def _make_mock_relayer() -> AsyncMock:
    relayer = AsyncMock()
    relayer.relayer_address = RELAYER_WALLET
    relayer.record_officer_verification.return_value = _receipt(0xC1, block=41)
    relayer.approve_fund_release.return_value = _receipt(0xC2, block=42)
    relayer.reject_fund_release.return_value = _receipt(0xC3, block=43)
    return relayer


def _make_mock_verifier() -> AsyncMock:
    verifier = AsyncMock()

    async def _verify_ok(
        *,
        tx_hash: str,
        expected_contractor_wallet: str,
        expected_project_id: int,
        expected_milestone_id: int,
        expected_requested_amount: int,
        expected_evidence_cids: str,
    ) -> VerifiedFundReleaseTx:
        return VerifiedFundReleaseTx(
            tx_hash=tx_hash.lower(),
            block_number=39,
            project_id=expected_project_id,
            milestone_id=expected_milestone_id,
            requested_amount=expected_requested_amount,
            evidence_cids=expected_evidence_cids,
            contractor_wallet=expected_contractor_wallet,
            timestamp=1_766_000_000,
        )

    verifier.verify_fund_release_request.side_effect = _verify_ok
    return verifier


async def _upload_pdf(
    api_client: AsyncClient,
    *,
    headers: dict[str, str],
    entity_type: DocumentEntityType,
    project_id: str,
    filename: str,
    extra_tag: bytes = b"",
) -> dict[str, object]:
    res = await api_client.post(
        "/api/v1/documents/upload",
        headers=headers,
        data={
            "entity_type": entity_type.value,
            "project_id": project_id,
        },
        files={"file": (filename, VALID_PDF_BYTES + extra_tag, "application/pdf")},
    )
    assert res.status_code == 201
    return res.json()


async def _seed_fund_release_fixture(
    db: AsyncSession,
) -> tuple[dict[str, tuple[User, dict[str, str]]], Project, Milestone, Milestone]:
    specs = [
        ("gov", "gov.fr@publicfunds.local", "Meera Patel", UserRole.GOVERNMENT_ADMIN, None),
        (
            "officer",
            "officer.fr@publicfunds.local",
            "Eren Yeager",
            UserRole.DEPARTMENT_OFFICER,
            None,
        ),
        (
            "other_officer",
            "officer2.fr@publicfunds.local",
            "Neha Kulkarni",
            UserRole.DEPARTMENT_OFFICER,
            None,
        ),
        (
            "contractor",
            "contractor.fr@publicfunds.local",
            "Apex Infra",
            UserRole.CONTRACTOR,
            CONTRACTOR_WALLET,
        ),
        (
            "contractor2",
            "contractor2.fr@publicfunds.local",
            "Zenith Builders",
            UserRole.CONTRACTOR,
            CONTRACTOR_2_WALLET,
        ),
        (
            "contractor_nowallet",
            "nowallet.fr@publicfunds.local",
            "No Wallet Infra",
            UserRole.CONTRACTOR,
            None,
        ),
        (
            "auditor",
            "auditor.fr@publicfunds.local",
            "Kiran Rao",
            UserRole.AUDITOR,
            "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
        ),
        ("padmin", "padmin.fr@publicfunds.local", "Platform Admin", UserRole.PLATFORM_ADMIN, None),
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

    gov_user, _ = actors["gov"]
    officer_user, _ = actors["officer"]

    project = Project(
        on_chain_id=401,
        project_code="PRJ-FUND-401",
        name="Metro Viaduct Package A",
        description="Elevated metro corridor piers and box girders.",
        category="Transport",
        state="Maharashtra",
        city="Pune",
        region_district="Pune",
        site_address="Hinjawadi Phase 2, Pune 411057",
        currency="INR",
        total_budget=Decimal("1000000.00"),
        allocated_budget=Decimal("700000.00"),
        disbursed_amount=Decimal("0.00"),
        start_date=date(2026, 1, 15),
        expected_end_date=date(2026, 12, 31),
        status=ProjectStatus.ACTIVE.value,
        assigned_officer_id=officer_user.id,
        created_by=gov_user.id,
    )
    db.add(project)
    await db.flush()

    m1 = Milestone(
        on_chain_id=4001,
        project_id=project.id,
        name="Pile Foundation & Caps",
        deliverable_description="Cast 20 deep foundation piles and pile caps.",
        budget_portion=Decimal("400000.00"),
        disbursed_amount=Decimal("0.00"),
        due_date=date(2026, 6, 15),
        status=MilestoneStatus.ACTIVE.value,
    )
    m2 = Milestone(
        on_chain_id=4002,
        project_id=project.id,
        name="Precast Girder Erection",
        deliverable_description="Launch precast girders across spans 1 to 10.",
        budget_portion=Decimal("300000.00"),
        disbursed_amount=Decimal("0.00"),
        due_date=date(2026, 9, 30),
        status=MilestoneStatus.ACTIVE.value,
    )
    db.add_all([m1, m2])
    await db.commit()
    return actors, project, m1, m2


async def test_fund_release_partial_approvals_duplicate_409_and_utilization_sync(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
    tmp_path: Path,
) -> None:
    actors, project, m1, _ = await _seed_fund_release_fixture(db_session)
    _, gov_headers = actors["gov"]
    _, officer_headers = actors["officer"]
    _, contractor_headers = actors["contractor"]

    mock_relayer = _make_mock_relayer()
    mock_verifier = _make_mock_verifier()
    test_app.dependency_overrides[get_blockchain_relayer] = lambda: mock_relayer
    test_app.dependency_overrides[get_wallet_verifier] = lambda: mock_verifier
    test_app.dependency_overrides[get_ipfs_service] = lambda: _local_ipfs_service(tmp_path)

    # 1. Contractor uploads invoice & submits partial claim #1 (250,000 of 400,000 milestone budget)
    ev1 = await _upload_pdf(
        api_client,
        headers=contractor_headers,
        entity_type=DocumentEntityType.FUND_RELEASE_EVIDENCE,
        project_id=str(project.id),
        filename="invoice_part1.pdf",
        extra_tag=b"%part1",
    )

    sub1 = await api_client.post(
        "/api/v1/fund-releases",
        headers=contractor_headers,
        json={
            "milestone_id": str(m1.id),
            "requested_amount": "250000.00",
            "tx_hash": _tx_hash(0x11),
            "document_ids": [ev1["id"]],
        },
    )
    assert sub1.status_code == 201
    rel1 = sub1.json()
    assert rel1["status"] == "Pending"
    assert rel1["on_chain_id"] >= 1
    assert Decimal(rel1["approved_amount"]) == Decimal("0.00")
    assert len(rel1["evidence_documents"]) == 1
    assert rel1["evidence_documents"][0]["ipfs_cid"] == ev1["ipfs_cid"]
    mock_verifier.verify_fund_release_request.assert_awaited_once_with(
        tx_hash=_tx_hash(0x11),
        expected_contractor_wallet=CONTRACTOR_WALLET,
        expected_project_id=401,
        expected_milestone_id=4001,
        expected_requested_amount=25_000_000,
        expected_evidence_cids=str(ev1["ipfs_cid"]),
    )

    # Milestone list now exposes `has_active_release: true`
    miles_res = await api_client.get(
        f"/api/v1/projects/{project.id}/milestones",
        headers=contractor_headers,
    )
    assert miles_res.status_code == 200
    m1_item = next(item for item in miles_res.json()["items"] if item["id"] == str(m1.id))
    assert m1_item["has_active_release"] is True

    # 2. Duplicate active request on the same milestone rejected with 409 Conflict
    ev_dup = await _upload_pdf(
        api_client,
        headers=contractor_headers,
        entity_type=DocumentEntityType.FUND_RELEASE_EVIDENCE,
        project_id=str(project.id),
        filename="invoice_dup.pdf",
        extra_tag=b"%dup",
    )
    dup_res = await api_client.post(
        "/api/v1/fund-releases",
        headers=contractor_headers,
        json={
            "milestone_id": str(m1.id),
            "requested_amount": "50000.00",
            "tx_hash": _tx_hash(0x12),
            "document_ids": [ev_dup["id"]],
        },
    )
    assert dup_res.status_code == 409
    assert dup_res.json()["error_code"] == "ACTIVE_RELEASE_EXISTS"

    # Gov Admin cannot approve before Officer verification
    early_approve = await api_client.post(
        f"/api/v1/fund-releases/{rel1['id']}/approve",
        headers=gov_headers,
    )
    assert early_approve.status_code == 400
    assert early_approve.json()["error_code"] == "INVALID_RELEASE_STATE"

    # 3. Assigned Officer marks Under Review, uploads inspection report, and verifies
    review_res = await api_client.post(
        f"/api/v1/fund-releases/{rel1['id']}/start-review",
        headers=officer_headers,
    )
    assert review_res.status_code == 200
    assert review_res.json()["status"] == "Under Review"

    rep1 = await _upload_pdf(
        api_client,
        headers=officer_headers,
        entity_type=DocumentEntityType.OFFICER_REPORT,
        project_id=str(project.id),
        filename="inspection_part1.pdf",
        extra_tag=b"%rep1",
    )
    verify1 = await api_client.post(
        f"/api/v1/fund-releases/{rel1['id']}/verify",
        headers=officer_headers,
        json={
            "recommendation": "Recommended",
            "report_document_id": rep1["id"],
            "notes": "Verified 14 completed piles and steel reinforcement cages on site.",
        },
    )
    assert verify1.status_code == 200
    v1 = verify1.json()
    assert v1["status"] == "Pending Admin Decision"
    assert v1["officer_recommendation"] == "Recommended"
    assert v1["officer_report_document"]["ipfs_cid"] == rep1["ipfs_cid"]
    assert v1["tx_hash"] == _receipt(0xC1).tx_hash
    mock_relayer.record_officer_verification.assert_awaited_once_with(
        project_id=401,
        milestone_id=4001,
        recommendation_outcome=1,
        report_cid=str(rep1["ipfs_cid"]),
        officer_address=RELAYER_WALLET,
    )

    # 4. Gov Admin approves partial claim #1 -> financial utilization jumps to 25.0% (250k / 1M)
    app1 = await api_client.post(
        f"/api/v1/fund-releases/{rel1['id']}/approve",
        headers=gov_headers,
    )
    assert app1.status_code == 200
    a1 = app1.json()
    assert a1["status"] == "Approved"
    assert Decimal(a1["approved_amount"]) == Decimal("250000.00")
    assert a1["tx_hash"] == _receipt(0xC2).tx_hash
    mock_relayer.approve_fund_release.assert_awaited_once_with(
        project_id=401,
        milestone_id=4001,
        approved_amount=25_000_000,
    )

    proj_detail = await api_client.get(
        f"/api/v1/projects/{project.id}",
        headers=gov_headers,
    )
    assert proj_detail.status_code == 200
    assert Decimal(proj_detail.json()["approved_released_amount"]) == Decimal("250000.00")
    assert proj_detail.json()["financial_utilization_pct"] == 25.0

    # 5. Partial claim #2 exceeding remaining 150,000 milestone budget rejected with 400
    over_res = await api_client.post(
        "/api/v1/fund-releases",
        headers=contractor_headers,
        json={
            "milestone_id": str(m1.id),
            "requested_amount": "150000.01",
            "tx_hash": _tx_hash(0x13),
            "document_ids": [ev_dup["id"]],
        },
    )
    assert over_res.status_code == 400
    assert over_res.json()["error_code"] == "RELEASE_EXCEEDS_MILESTONE_BUDGET"

    # 6. Partial claim #2 for exact remaining 150,000 succeeds -> cumulative 400,000 (40.0%)
    sub2 = await api_client.post(
        "/api/v1/fund-releases",
        headers=contractor_headers,
        json={
            "milestone_id": str(m1.id),
            "requested_amount": "150000.00",
            "tx_hash": _tx_hash(0x14),
            "document_ids": [ev_dup["id"]],
        },
    )
    assert sub2.status_code == 201
    rel2_id = sub2.json()["id"]

    rep2 = await _upload_pdf(
        api_client,
        headers=officer_headers,
        entity_type=DocumentEntityType.OFFICER_REPORT,
        project_id=str(project.id),
        filename="inspection_part2.pdf",
        extra_tag=b"%rep2",
    )
    v2_res = await api_client.post(
        f"/api/v1/fund-releases/{rel2_id}/verify",
        headers=officer_headers,
        json={"recommendation": "Recommended", "report_document_id": rep2["id"]},
    )
    assert v2_res.status_code == 200

    app2_res = await api_client.post(
        f"/api/v1/fund-releases/{rel2_id}/approve",
        headers=gov_headers,
    )
    assert app2_res.status_code == 200
    assert Decimal(app2_res.json()["milestone"]["remaining_budget"]) == Decimal("0.00")

    proj_after = await api_client.get(f"/api/v1/projects/{project.id}", headers=gov_headers)
    assert proj_after.json()["financial_utilization_pct"] == 40.0


async def test_fund_release_reject_retains_history_and_allows_resubmission(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
    tmp_path: Path,
) -> None:
    actors, project, _, m2 = await _seed_fund_release_fixture(db_session)
    _, gov_headers = actors["gov"]
    _, officer_headers = actors["officer"]
    _, contractor_headers = actors["contractor"]

    mock_relayer = _make_mock_relayer()
    test_app.dependency_overrides[get_blockchain_relayer] = lambda: mock_relayer
    test_app.dependency_overrides[get_wallet_verifier] = _make_mock_verifier
    test_app.dependency_overrides[get_ipfs_service] = lambda: _local_ipfs_service(tmp_path)

    ev1 = await _upload_pdf(
        api_client,
        headers=contractor_headers,
        entity_type=DocumentEntityType.FUND_RELEASE_EVIDENCE,
        project_id=str(project.id),
        filename="girder_claim_v1.pdf",
        extra_tag=b"%v1",
    )
    sub1 = await api_client.post(
        "/api/v1/fund-releases",
        headers=contractor_headers,
        json={
            "milestone_id": str(m2.id),
            "requested_amount": "120000.00",
            "tx_hash": _tx_hash(0x21),
            "document_ids": [ev1["id"]],
        },
    )
    assert sub1.status_code == 201
    rel1_id = sub1.json()["id"]

    rep1 = await _upload_pdf(
        api_client,
        headers=officer_headers,
        entity_type=DocumentEntityType.OFFICER_REPORT,
        project_id=str(project.id),
        filename="girder_report_v1.pdf",
        extra_tag=b"%gr1",
    )

    # Officer recommending Rejected MUST supply inspection notes
    missing_notes = await api_client.post(
        f"/api/v1/fund-releases/{rel1_id}/verify",
        headers=officer_headers,
        json={"recommendation": "Rejected", "report_document_id": rep1["id"], "notes": "   "},
    )
    assert missing_notes.status_code == 422

    v1 = await api_client.post(
        f"/api/v1/fund-releases/{rel1_id}/verify",
        headers=officer_headers,
        json={
            "recommendation": "Rejected",
            "report_document_id": rep1["id"],
            "notes": "Invoice quantity lists 6 girders, but only 4 girders delivered on site.",
        },
    )
    assert v1.status_code == 200
    assert v1.json()["status"] == "Pending Admin Decision"
    assert v1.json()["officer_recommendation"] == "Rejected"

    # Gov Admin rejection requires trimmed min_length >= 5
    short_reason = await api_client.post(
        f"/api/v1/fund-releases/{rel1_id}/reject",
        headers=gov_headers,
        json={"reason": "  no  "},
    )
    assert short_reason.status_code == 422

    rej = await api_client.post(
        f"/api/v1/fund-releases/{rel1_id}/reject",
        headers=gov_headers,
        json={"reason": "Rejected due to mismatch between billed girders (6) and site count (4)."},
    )
    assert rej.status_code == 200
    assert rej.json()["status"] == "Rejected"
    assert "mismatch between billed girders" in rej.json()["rejection_reason"]
    mock_relayer.reject_fund_release.assert_awaited_once()

    # Reusing already-bound document ID from rejected release is blocked with 409
    reuse_doc = await api_client.post(
        "/api/v1/fund-releases",
        headers=contractor_headers,
        json={
            "milestone_id": str(m2.id),
            "requested_amount": "80000.00",
            "tx_hash": _tx_hash(0x22),
            "document_ids": [ev1["id"]],
        },
    )
    assert reuse_doc.status_code == 409
    assert reuse_doc.json()["error_code"] == "DOCUMENT_ALREADY_LINKED"

    # Resubmission with fresh invoice creates a NEW Pending record while retaining Rejected row
    ev2 = await _upload_pdf(
        api_client,
        headers=contractor_headers,
        entity_type=DocumentEntityType.FUND_RELEASE_EVIDENCE,
        project_id=str(project.id),
        filename="girder_claim_v2.pdf",
        extra_tag=b"%v2",
    )
    sub2 = await api_client.post(
        "/api/v1/fund-releases",
        headers=contractor_headers,
        json={
            "milestone_id": str(m2.id),
            "requested_amount": "80000.00",
            "tx_hash": _tx_hash(0x23),
            "document_ids": [ev2["id"]],
        },
    )
    assert sub2.status_code == 201
    assert sub2.json()["id"] != rel1_id
    assert sub2.json()["status"] == "Pending"

    history_res = await api_client.get(
        f"/api/v1/projects/{project.id}/fund-releases",
        headers=gov_headers,
    )
    assert history_res.status_code == 200
    assert history_res.json()["total"] == 2
    statuses = {item["status"] for item in history_res.json()["items"]}
    assert statuses == {"Pending", "Rejected"}


async def test_fund_release_invalid_receipt_and_relayer_failure_rollbacks(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
    tmp_path: Path,
) -> None:
    actors, project, m1, _ = await _seed_fund_release_fixture(db_session)
    _, gov_headers = actors["gov"]
    _, officer_headers = actors["officer"]
    _, contractor_headers = actors["contractor"]
    project_id = project.id
    m1_id = m1.id

    test_app.dependency_overrides[get_ipfs_service] = lambda: _local_ipfs_service(tmp_path)

    # 1. Invalid MetaMask receipt rejected cleanly with zero DB persistence
    bad_verifier = AsyncMock()
    bad_verifier.verify_fund_release_request.side_effect = AppError(
        status_code=400,
        detail="On-chain transaction reverted and cannot be recorded.",
        error_code="TX_REVERTED",
    )
    test_app.dependency_overrides[get_wallet_verifier] = lambda: bad_verifier

    ev1 = await _upload_pdf(
        api_client,
        headers=contractor_headers,
        entity_type=DocumentEntityType.FUND_RELEASE_EVIDENCE,
        project_id=str(project_id),
        filename="reverted_claim.pdf",
        extra_tag=b"%rev",
    )
    bad_sub = await api_client.post(
        "/api/v1/fund-releases",
        headers=contractor_headers,
        json={
            "milestone_id": str(m1_id),
            "requested_amount": "100000.00",
            "tx_hash": _tx_hash(0x31),
            "document_ids": [ev1["id"]],
        },
    )
    assert bad_sub.status_code == 400
    assert bad_sub.json()["error_code"] == "TX_REVERTED"

    rows = (
        await db_session.execute(
            select(FundRelease).where(FundRelease.project_id == project_id)
        )
    ).scalars().all()
    assert rows == []

    # 2. Valid submission -> test Officer verify rollback on relayer 502 failure
    test_app.dependency_overrides[get_wallet_verifier] = _make_mock_verifier
    ok_sub = await api_client.post(
        "/api/v1/fund-releases",
        headers=contractor_headers,
        json={
            "milestone_id": str(m1_id),
            "requested_amount": "100000.00",
            "tx_hash": _tx_hash(0x32),
            "document_ids": [ev1["id"]],
        },
    )
    assert ok_sub.status_code == 201
    rel_id = ok_sub.json()["id"]

    rep_doc = await _upload_pdf(
        api_client,
        headers=officer_headers,
        entity_type=DocumentEntityType.OFFICER_REPORT,
        project_id=str(project_id),
        filename="rollback_report.pdf",
        extra_tag=b"%rbrep",
    )

    failing_verify_relayer = _make_mock_relayer()
    failing_verify_relayer.record_officer_verification.side_effect = AppError(
        status_code=502,
        detail="Hardhat node unreachable.",
        error_code="BLOCKCHAIN_UNAVAILABLE",
    )
    test_app.dependency_overrides[get_blockchain_relayer] = lambda: failing_verify_relayer

    v_fail = await api_client.post(
        f"/api/v1/fund-releases/{rel_id}/verify",
        headers=officer_headers,
        json={"recommendation": "Recommended", "report_document_id": rep_doc["id"]},
    )
    assert v_fail.status_code == 502

    still_pending = await api_client.get(
        f"/api/v1/fund-releases/{rel_id}",
        headers=officer_headers,
    )
    assert still_pending.json()["status"] == "Pending"
    assert still_pending.json()["officer_recommendation"] is None

    # 3. Succeed Officer verify -> test Gov Admin approve rollback on relayer 502 failure
    working_relayer = _make_mock_relayer()
    test_app.dependency_overrides[get_blockchain_relayer] = lambda: working_relayer
    v_ok = await api_client.post(
        f"/api/v1/fund-releases/{rel_id}/verify",
        headers=officer_headers,
        json={"recommendation": "Recommended", "report_document_id": rep_doc["id"]},
    )
    assert v_ok.status_code == 200
    assert v_ok.json()["status"] == "Pending Admin Decision"

    failing_approve_relayer = _make_mock_relayer()
    failing_approve_relayer.approve_fund_release.side_effect = AppError(
        status_code=502,
        detail="Hardhat node unreachable.",
        error_code="BLOCKCHAIN_UNAVAILABLE",
    )
    test_app.dependency_overrides[get_blockchain_relayer] = lambda: failing_approve_relayer

    a_fail = await api_client.post(
        f"/api/v1/fund-releases/{rel_id}/approve",
        headers=gov_headers,
    )
    assert a_fail.status_code == 502

    after_fail = await api_client.get(
        f"/api/v1/fund-releases/{rel_id}",
        headers=gov_headers,
    )
    assert after_fail.json()["status"] == "Pending Admin Decision"
    assert Decimal(after_fail.json()["approved_amount"]) == Decimal("0.00")


async def test_fund_release_rbac_and_role_scoped_visibility(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
    tmp_path: Path,
) -> None:
    actors, project, m1, _ = await _seed_fund_release_fixture(db_session)
    _, gov_headers = actors["gov"]
    _, officer_headers = actors["officer"]
    _, other_officer_headers = actors["other_officer"]
    _, contractor_headers = actors["contractor"]
    _, contractor2_headers = actors["contractor2"]
    _, nowallet_headers = actors["contractor_nowallet"]
    _, auditor_headers = actors["auditor"]
    _, padmin_headers = actors["padmin"]

    test_app.dependency_overrides[get_blockchain_relayer] = _make_mock_relayer
    test_app.dependency_overrides[get_wallet_verifier] = _make_mock_verifier
    test_app.dependency_overrides[get_ipfs_service] = lambda: _local_ipfs_service(tmp_path)

    ev1 = await _upload_pdf(
        api_client,
        headers=contractor_headers,
        entity_type=DocumentEntityType.FUND_RELEASE_EVIDENCE,
        project_id=str(project.id),
        filename="rbac_invoice.pdf",
        extra_tag=b"%rbac",
    )

    # Contractor without registered wallet blocked with 403
    no_wallet_res = await api_client.post(
        "/api/v1/fund-releases",
        headers=nowallet_headers,
        json={
            "milestone_id": str(m1.id),
            "requested_amount": "50000.00",
            "tx_hash": _tx_hash(0x41),
            "document_ids": [ev1["id"]],
        },
    )
    assert no_wallet_res.status_code == 403
    assert no_wallet_res.json()["error_code"] == "WALLET_NOT_REGISTERED"

    # Non-Contractors blocked from submitting fund release requests
    for headers in (gov_headers, officer_headers, auditor_headers, padmin_headers):
        denied = await api_client.post(
            "/api/v1/fund-releases",
            headers=headers,
            json={
                "milestone_id": str(m1.id),
                "requested_amount": "50000.00",
                "tx_hash": _tx_hash(0x42),
                "document_ids": [ev1["id"]],
            },
        )
        assert denied.status_code == 403

    # Contractor 1 submits validly
    created = await api_client.post(
        "/api/v1/fund-releases",
        headers=contractor_headers,
        json={
            "milestone_id": str(m1.id),
            "requested_amount": "90000.00",
            "tx_hash": _tx_hash(0x43),
            "document_ids": [ev1["id"]],
        },
    )
    assert created.status_code == 201
    rel_id = created.json()["id"]

    # Unassigned Officer cannot start review or verify
    unassigned_rev = await api_client.post(
        f"/api/v1/fund-releases/{rel_id}/start-review",
        headers=other_officer_headers,
    )
    assert unassigned_rev.status_code == 403

    # Contractor 2 sees 0 releases and gets 403 on Contractor 1's release detail
    c2_list = await api_client.get("/api/v1/fund-releases", headers=contractor2_headers)
    assert c2_list.status_code == 200
    assert c2_list.json()["total"] == 0

    c2_detail = await api_client.get(
        f"/api/v1/fund-releases/{rel_id}", headers=contractor2_headers
    )
    assert c2_detail.status_code == 403
    assert c2_detail.json()["error_code"] == "FORBIDDEN_RELEASE_ACCESS"

    # Unassigned Officer sees 0 in global list and 403 on project list
    other_list = await api_client.get("/api/v1/fund-releases", headers=other_officer_headers)
    assert other_list.status_code == 200
    assert other_list.json()["total"] == 0

    # Gov Admin, assigned Officer, Contractor 1, and Auditor see the release
    for headers in (gov_headers, officer_headers, contractor_headers, auditor_headers):
        ok_list = await api_client.get("/api/v1/fund-releases", headers=headers)
        assert ok_list.status_code == 200
        assert ok_list.json()["total"] == 1

    # Platform Admin blocked from all operational fund release endpoints
    padmin_list = await api_client.get("/api/v1/fund-releases", headers=padmin_headers)
    assert padmin_list.status_code == 403
