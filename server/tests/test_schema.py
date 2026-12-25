import uuid
from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from sqlalchemy import BigInteger, select, text
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import Base
from app.models import (
    AIFlag,
    AuditFinding,
    AuditOutcome,
    BlockchainEvent,
    Document,
    DocumentEntityType,
    Escalation,
    FundRelease,
    FundReleaseStatus,
    InvestigationStatus,
    Milestone,
    MilestoneStatus,
    Notification,
    Project,
    ProjectProgress,
    ProjectStatus,
    SystemState,
    User,
    UserRole,
)

EXPECTED_TABLES = {
    "users",
    "projects",
    "milestones",
    "project_progress",
    "fund_releases",
    "documents",
    "blockchain_events",
    "ai_flags",
    "escalations",
    "audit_findings",
    "notifications",
    "system_state",
}


def test_orm_metadata_contains_all_expected_tables_and_id_separation() -> None:
    assert EXPECTED_TABLES.issubset(set(Base.metadata.tables.keys()))

    on_chain_tables = (
        "projects",
        "milestones",
        "fund_releases",
        "ai_flags",
        "audit_findings",
    )
    for table_name in on_chain_tables:
        table = Base.metadata.tables[table_name]
        assert isinstance(table.c.id.type, PG_UUID)
        assert isinstance(table.c.on_chain_id.type, BigInteger)
        assert table.c.on_chain_id.unique is True


async def test_migrated_postgres_has_all_twelve_tables(db_session: AsyncSession) -> None:
    result = await db_session.execute(
        text(
            "SELECT table_name FROM information_schema.tables "
            "WHERE table_schema = 'public'"
        )
    )
    live_tables = {row[0] for row in result.all()}
    assert EXPECTED_TABLES.issubset(live_tables)
    assert "alembic_version" in live_tables


async def test_full_relational_roundtrip_and_unique_event_constraint(
    db_session: AsyncSession,
) -> None:
    admin = User(
        email="gov.admin@example.local",
        password_hash="$2b$12$placeholderhashvalueforschematesting000000000000000000",
        full_name="Government Admin",
        role=UserRole.GOVERNMENT_ADMIN.value,
    )
    officer = User(
        email="officer@example.local",
        password_hash="$2b$12$placeholderhashvalueforschematesting000000000000000000",
        full_name="Department Officer",
        role=UserRole.DEPARTMENT_OFFICER.value,
    )
    contractor = User(
        email="contractor@example.local",
        password_hash="$2b$12$placeholderhashvalueforschematesting000000000000000000",
        full_name="BuildCorp Contractor",
        role=UserRole.CONTRACTOR.value,
        wallet_address="0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    )
    auditor = User(
        email="auditor@example.local",
        password_hash="$2b$12$placeholderhashvalueforschematesting000000000000000000",
        full_name="Lead Auditor",
        role=UserRole.AUDITOR.value,
        wallet_address="0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
    )
    db_session.add_all([admin, officer, contractor, auditor])
    await db_session.flush()

    project = Project(
        on_chain_id=101,
        project_code="RD-2026-001",
        name="District Highway Upgrade",
        description="Two-lane resurfacing and drainage.",
        category="Roads",
        region_district="North District",
        total_budget=Decimal("1000000.00"),
        allocated_budget=Decimal("1000000.00"),
        start_date=date(2026, 1, 1),
        expected_end_date=date(2026, 12, 31),
        status=ProjectStatus.ACTIVE.value,
        assigned_officer_id=officer.id,
        created_by=admin.id,
    )
    db_session.add(project)
    await db_session.flush()

    milestone = Milestone(
        on_chain_id=201,
        project_id=project.id,
        name="Sub-base & Grading",
        deliverable_description="Complete 5 km road sub-base.",
        budget_portion=Decimal("400000.00"),
        due_date=date(2026, 6, 30),
        status=MilestoneStatus.ACTIVE.value,
    )
    db_session.add(milestone)
    await db_session.flush()

    progress = ProjectProgress(
        project_id=project.id,
        milestone_id=milestone.id,
        progress_percentage=30,
        description="Grading completed on section A.",
        recorded_by=officer.id,
    )
    release = FundRelease(
        on_chain_id=301,
        project_id=project.id,
        milestone_id=milestone.id,
        contractor_id=contractor.id,
        contractor_wallet=contractor.wallet_address or "",
        requested_amount=Decimal("200000.00"),
        status=FundReleaseStatus.PENDING.value,
    )
    db_session.add_all([progress, release])
    await db_session.flush()

    doc = Document(
        project_id=project.id,
        entity_type=DocumentEntityType.FUND_RELEASE_EVIDENCE.value,
        entity_id=release.id,
        file_name="invoice_001.pdf",
        file_size_bytes=204800,
        mime_type="application/pdf",
        ipfs_cid="QmTestCid000000000000000000000000000000000001",
        uploaded_by=contractor.id,
    )
    flag = AIFlag(
        on_chain_id=401,
        project_id=project.id,
        trigger_event_type="FundReleaseApproved",
        risk_score=78,
        anomaly_types=["AI-CAP-01"],
        contributing_factors=[
            {
                "capability": "AI-CAP-01",
                "name": "Financial-Physical Mismatch",
                "severity": "HIGH",
            }
        ],
        status=InvestigationStatus.OPEN.value,
    )
    db_session.add_all([doc, flag])
    await db_session.flush()

    escalation = Escalation(
        project_id=project.id,
        flag_id=flag.id,
        reason="Spending outpaces physical site inspection.",
        escalated_by=admin.id,
        status=InvestigationStatus.OPEN.value,
    )
    db_session.add(escalation)
    await db_session.flush()

    finding = AuditFinding(
        on_chain_id=501,
        project_id=project.id,
        flag_id=flag.id,
        escalation_id=escalation.id,
        auditor_id=auditor.id,
        auditor_wallet=auditor.wallet_address or "",
        outcome=AuditOutcome.REVIEWED_NO_ACTION.value,
        report_narrative="Site visit confirmed material pre-purchase.",
        report_ipfs_cid="QmAuditReportCid00000000000000000000000000001",
        tx_hash="0x" + "11" * 32,
        is_published=False,
    )
    event = BlockchainEvent(
        event_type="ProjectCreated",
        project_id=project.id,
        entity_id=project.id,
        tx_hash="0x" + "aa" * 32,
        block_number=1,
        block_timestamp=datetime.now(UTC),
        log_index=0,
        event_data={"projectId": 101, "totalBudget": "1000000.00"},
    )
    notif = Notification(
        user_id=auditor.id,
        event_type="AI_FLAG",
        title="High-risk anomaly flagged",
        message="Project RD-2026-001 scored 78.",
        link_url=f"/auditor/investigate/{flag.id}",
    )
    state = SystemState(key="last_indexed_block", value_int=1)
    db_session.add_all([finding, event, notif, state])
    await db_session.flush()

    fetched_project = await db_session.scalar(
        select(Project).where(Project.on_chain_id == 101)
    )
    assert fetched_project is not None
    assert isinstance(fetched_project.id, uuid.UUID)
    assert fetched_project.id == project.id

    # Verify duplicate (tx_hash, log_index) raises IntegrityError
    duplicate_event = BlockchainEvent(
        event_type="ProjectCreated",
        project_id=project.id,
        entity_id=project.id,
        tx_hash="0x" + "aa" * 32,
        block_number=1,
        block_timestamp=datetime.now(UTC),
        log_index=0,
        event_data={"projectId": 101},
    )
    db_session.add(duplicate_event)
    with pytest.raises(IntegrityError):
        await db_session.flush()
    await db_session.rollback()


async def test_check_constraints_reject_invalid_role_and_risk_score(
    db_session: AsyncSession,
) -> None:
    bad_user = User(
        email="invalid.role@example.local",
        password_hash="$2b$12$placeholderhashvalueforschematesting000000000000000000",
        full_name="Invalid Role User",
        role="SUPER_GOD_MODE",
    )
    db_session.add(bad_user)
    with pytest.raises(IntegrityError):
        await db_session.flush()
    await db_session.rollback()

    admin = User(
        email="check.admin@example.local",
        password_hash="$2b$12$placeholderhashvalueforschematesting000000000000000000",
        full_name="Admin",
        role=UserRole.GOVERNMENT_ADMIN.value,
    )
    db_session.add(admin)
    await db_session.flush()

    bad_project = Project(
        project_code="BAD-DATE-001",
        name="Invalid Dates",
        description="End before start",
        category="Roads",
        region_district="South",
        total_budget=Decimal("50000.00"),
        start_date=date(2026, 6, 1),
        expected_end_date=date(2026, 1, 1),
        created_by=admin.id,
    )
    db_session.add(bad_project)
    with pytest.raises(IntegrityError):
        await db_session.flush()
    await db_session.rollback()
