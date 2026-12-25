import uuid
from datetime import date
from decimal import Decimal
from unittest.mock import MagicMock

from eth_abi import encode as abi_encode
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from web3 import Web3

from app.blockchain.contract import (
    BlockchainContractClient,
    keccak256_text,
    load_contract_manifest,
)
from app.blockchain.indexer import BlockchainEventIndexer
from app.core.config import Settings
from app.core.security import create_access_token, hash_password
from app.models.ai_flag import AIFlag
from app.models.audit_finding import AuditFinding
from app.models.blockchain_event import BlockchainEvent
from app.models.enums import AuditOutcome, InvestigationStatus, ProjectStatus, UserRole
from app.models.milestone import Milestone
from app.models.project import Project
from app.models.user import User

CONTRACT_ADDRESS = "0x5FbDB2315678afecb367f032d93F642f64180aa3"
RELAYER_WALLET = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
AUDITOR_WALLET = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"


def _uint256_topic(value: int) -> bytes:
    return value.to_bytes(32, byteorder="big")


def _address_topic(address: str) -> bytes:
    return b"\x00" * 12 + bytes.fromhex(Web3.to_checksum_address(address)[2:])


def _make_log(
    *,
    signature: str,
    indexed_topics: list[bytes],
    data_types: list[str],
    data_values: list[object],
    tx_byte: int,
    block_number: int,
    log_index: int = 0,
) -> dict[str, object]:
    topic0 = bytes(Web3.keccak(text=signature))
    tx_hash_bytes = bytes([tx_byte] * 32)
    return {
        "address": Web3.to_checksum_address(CONTRACT_ADDRESS),
        "topics": [topic0, *indexed_topics],
        "data": abi_encode(data_types, data_values),
        "blockNumber": block_number,
        "transactionHash": tx_hash_bytes,
        "transactionIndex": 0,
        "blockHash": bytes(32),
        "logIndex": log_index,
        "removed": False,
    }


def _make_mock_client(*, connected: bool = True, latest_block: int = 10) -> tuple[
    BlockchainContractClient, MagicMock
]:
    manifest = load_contract_manifest()
    real_w3 = Web3()
    real_contract = real_w3.eth.contract(
        address=Web3.to_checksum_address(CONTRACT_ADDRESS),
        abi=manifest["abi"],
    )

    mock_eth = MagicMock()
    mock_eth.block_number = latest_block
    mock_eth.contract.return_value = real_contract
    mock_eth.get_logs.return_value = []
    mock_eth.get_block.return_value = {"timestamp": 1766700000}

    mock_w3 = MagicMock()
    mock_w3.is_connected.return_value = connected
    mock_w3.eth = mock_eth

    cfg = Settings(CONTRACT_ADDRESS=CONTRACT_ADDRESS, BLOCKCHAIN_CHAIN_ID=31337)
    client = BlockchainContractClient(app_settings=cfg, web3_instance=mock_w3)
    return client, mock_w3


async def _seed_entities(
    db: AsyncSession,
) -> tuple[User, User, Project, Milestone, AIFlag, AuditFinding]:
    gov_admin = User(
        email="gov.indexer@publicfunds.local",
        password_hash=hash_password("GovPass@123"),
        full_name="Gov Admin",
        role=UserRole.GOVERNMENT_ADMIN.value,
        is_active=True,
    )
    auditor = User(
        email="auditor.indexer@publicfunds.local",
        password_hash=hash_password("AudPass@123"),
        full_name="Lead Auditor",
        role=UserRole.AUDITOR.value,
        wallet_address=AUDITOR_WALLET,
        is_active=True,
    )
    db.add_all([gov_admin, auditor])
    await db.flush()

    project = Project(
        on_chain_id=701,
        project_code="PRJ-IDX-701",
        name="Metro Feeder Bridge",
        description="Four-lane bridge connecting industrial corridor.",
        category="Roads",
        region_district="Pune",
        total_budget=Decimal("5000000.00"),
        allocated_budget=Decimal("5000000.00"),
        disbursed_amount=Decimal("0.00"),
        start_date=date(2026, 1, 1),
        expected_end_date=date(2026, 12, 31),
        status=ProjectStatus.ACTIVE.value,
        created_by=gov_admin.id,
    )
    db.add(project)
    await db.flush()

    milestone = Milestone(
        on_chain_id=7011,
        project_id=project.id,
        name="Foundation Piers",
        deliverable_description="All 12 piers poured and cured.",
        budget_portion=Decimal("1500000.00"),
        due_date=date(2026, 6, 30),
    )
    db.add(milestone)
    await db.flush()

    ai_flag = AIFlag(
        on_chain_id=7019,
        project_id=project.id,
        trigger_event_type="FundReleaseApproved",
        risk_score=81,
        anomaly_types=["AI-CAP-01"],
        contributing_factors=[{"rule": "AI-CAP-01", "detail": "Spend ahead of progress"}],
        status=InvestigationStatus.OPEN.value,
    )
    db.add(ai_flag)
    await db.flush()

    finding = AuditFinding(
        on_chain_id=7020,
        project_id=project.id,
        flag_id=ai_flag.id,
        auditor_id=auditor.id,
        auditor_wallet=AUDITOR_WALLET,
        outcome=AuditOutcome.ESCALATED_EXTERNAL.value,
        report_narrative="Verified discrepancy requiring external review.",
        report_ipfs_cid="QmAuditReportIndexerTest111111111111111111111",
        tx_hash="0x" + "14" * 32,
    )
    db.add(finding)
    await db.commit()
    return gov_admin, auditor, project, milestone, ai_flag, finding


async def test_indexer_decodes_resolves_uuids_deduplicates_and_resumes_watermark(
    db_session: AsyncSession,
) -> None:
    _, _, project, milestone, ai_flag, finding = await _seed_entities(db_session)
    client, mock_w3 = _make_mock_client(connected=True, latest_block=10)
    due_hash = keccak256_text("2026-06-30")

    batch_one_logs = [
        _make_log(
            signature="ProjectCreated(uint256,uint256,string,uint256)",
            indexed_topics=[_uint256_topic(701)],
            data_types=["uint256", "string", "uint256"],
            data_values=[5_000_000, "Metro Feeder Bridge", 1766700100],
            tx_byte=0x11,
            block_number=2,
            log_index=0,
        ),
        _make_log(
            signature="MilestoneDefined(uint256,uint256,uint256,bytes32,uint256)",
            indexed_topics=[_uint256_topic(701), _uint256_topic(7011)],
            data_types=["uint256", "bytes32", "uint256"],
            data_values=[1_500_000, due_hash, 1766700200],
            tx_byte=0x12,
            block_number=4,
            log_index=1,
        ),
        _make_log(
            signature="AIAnomalyRecorded(uint256,uint256,uint8,string,uint256)",
            indexed_topics=[_uint256_topic(701), _uint256_topic(7019)],
            data_types=["uint8", "string", "uint256"],
            data_values=[81, "AI-CAP-01", 1766700300],
            tx_byte=0x13,
            block_number=6,
            log_index=0,
        ),
        _make_log(
            signature="AuditFindingRecorded(uint256,uint256,uint256,address,uint8,string,uint256)",
            indexed_topics=[
                _uint256_topic(701),
                _uint256_topic(7020),
                _address_topic(AUDITOR_WALLET),
            ],
            data_types=["uint256", "uint8", "string", "uint256"],
            data_values=[7019, 1, "QmAuditReportIndexerTest111111111111111111111", 1766700400],
            tx_byte=0x14,
            block_number=8,
            log_index=0,
        ),
    ]
    mock_w3.eth.get_logs.return_value = batch_one_logs

    indexer = BlockchainEventIndexer(client=client)
    stats = await indexer.sync_once(db_session)
    assert stats is not None
    assert stats.from_block == 0
    assert stats.to_block == 10
    assert stats.events_inserted == 4
    assert stats.events_skipped == 0

    rows = (
        await db_session.execute(
            select(BlockchainEvent)
            .where(BlockchainEvent.project_id == project.id)
            .order_by(BlockchainEvent.block_number.asc())
        )
    ).scalars().all()
    assert [r.event_type for r in rows] == [
        "ProjectCreated",
        "MilestoneDefined",
        "AIAnomalyRecorded",
        "AuditFindingRecorded",
    ]
    assert rows[0].entity_id == project.id
    assert rows[1].entity_id == milestone.id
    assert rows[1].event_data["dueDateHash"] == f"0x{due_hash.hex()}"
    assert rows[2].entity_id == ai_flag.id
    assert rows[3].entity_id == finding.id
    assert await indexer.get_last_indexed_block(db_session) == 10

    # Re-running against a simulated chain reset with identical logs must be idempotent (0 inserts)
    mock_w3.eth.block_number = 8
    replay_stats = await indexer.sync_once(db_session)
    assert replay_stats is not None
    assert replay_stats.from_block == 0
    assert replay_stats.events_inserted == 0
    assert replay_stats.events_skipped == 4

    total_count = int(
        (await db_session.execute(select(func.count()).select_from(BlockchainEvent))).scalar_one()
    )
    assert total_count == 4

    # Simulated Server restart: brand new indexer resumes from last_indexed_block + 1 (= 9)
    mock_w3.eth.block_number = 15
    completion_log = _make_log(
        signature="ProjectCompleted(uint256,uint256,uint256)",
        indexed_topics=[_uint256_topic(701)],
        data_types=["uint256", "uint256"],
        data_values=[1_500_000, 1766700900],
        tx_byte=0x15,
        block_number=12,
        log_index=0,
    )
    mock_w3.eth.get_logs.return_value = [completion_log]

    restarted_indexer = BlockchainEventIndexer(client=client)
    resumed_stats = await restarted_indexer.sync_once(db_session)
    assert resumed_stats is not None
    assert resumed_stats.from_block == 9
    assert resumed_stats.to_block == 15
    assert resumed_stats.events_inserted == 1
    assert await restarted_indexer.get_last_indexed_block(db_session) == 15


async def test_indexer_skips_unknown_malformed_and_handles_offline_rpc(
    db_session: AsyncSession,
) -> None:
    _, _, project, _, _, _ = await _seed_entities(db_session)

    # Offline RPC returns None gracefully without raising
    offline_client, _ = _make_mock_client(connected=False)
    offline_indexer = BlockchainEventIndexer(client=offline_client)
    assert await offline_indexer.sync_once(db_session) is None

    # Unknown topic + malformed payload alongside a valid BudgetAllocated log
    client, mock_w3 = _make_mock_client(connected=True, latest_block=5)
    valid_log = _make_log(
        signature="BudgetAllocated(uint256,uint256,address,uint256)",
        indexed_topics=[_uint256_topic(701), _address_topic(RELAYER_WALLET)],
        data_types=["uint256", "uint256"],
        data_values=[2_000_000, 1766700150],
        tx_byte=0x21,
        block_number=3,
        log_index=2,
    )
    unknown_log = {
        "address": Web3.to_checksum_address(CONTRACT_ADDRESS),
        "topics": [bytes(Web3.keccak(text="OwnershipTransferred(address,address)"))],
        "data": b"",
        "blockNumber": 1,
        "transactionHash": bytes([0x20] * 32),
        "transactionIndex": 0,
        "blockHash": bytes(32),
        "logIndex": 0,
        "removed": False,
    }
    malformed_log = {
        "address": Web3.to_checksum_address(CONTRACT_ADDRESS),
        "topics": [bytes(Web3.keccak(text="BudgetAllocated(uint256,uint256,address,uint256)"))],
        "data": b"\x01\x02",  # truncated invalid ABI data
        "blockNumber": 2,
        "transactionHash": bytes([0x22] * 32),
        "transactionIndex": 0,
        "blockHash": bytes(32),
        "logIndex": 0,
        "removed": False,
    }
    mock_w3.eth.get_logs.return_value = [unknown_log, malformed_log, valid_log]

    indexer = BlockchainEventIndexer(client=client)
    stats = await indexer.sync_once(db_session)
    assert stats is not None
    assert stats.events_inserted == 1
    assert stats.events_skipped == 2

    stored = (
        await db_session.execute(
            select(BlockchainEvent).where(BlockchainEvent.project_id == project.id)
        )
    ).scalars().all()
    assert len(stored) == 1
    assert stored[0].event_type == "BudgetAllocated"


async def test_audit_trail_api_returns_events_and_enforces_rbac(
    api_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    gov_admin, auditor, project, _, _, _ = await _seed_entities(db_session)
    platform_admin = User(
        email="padmin.audit@publicfunds.local",
        password_hash=hash_password("AdminPass@123"),
        full_name="Platform Admin",
        role=UserRole.PLATFORM_ADMIN.value,
        is_active=True,
    )
    db_session.add(platform_admin)
    await db_session.commit()

    client, mock_w3 = _make_mock_client(connected=True, latest_block=5)
    mock_w3.eth.get_logs.return_value = [
        _make_log(
            signature="ProjectCreated(uint256,uint256,string,uint256)",
            indexed_topics=[_uint256_topic(701)],
            data_types=["uint256", "string", "uint256"],
            data_values=[5_000_000, "Metro Feeder Bridge", 1766700100],
            tx_byte=0x31,
            block_number=2,
            log_index=0,
        ),
        _make_log(
            signature="BudgetAllocated(uint256,uint256,address,uint256)",
            indexed_topics=[_uint256_topic(701), _address_topic(RELAYER_WALLET)],
            data_types=["uint256", "uint256"],
            data_values=[5_000_000, 1766700200],
            tx_byte=0x32,
            block_number=4,
            log_index=0,
        ),
    ]
    await BlockchainEventIndexer(client=client).sync_once(db_session)

    # Unauthenticated -> 401
    unauth = await api_client.get(f"/api/v1/projects/{project.id}/audit-trail")
    assert unauth.status_code == 401

    # Platform Admin -> 403 (PDQ-07)
    padmin_token, _ = create_access_token(
        user_id=platform_admin.id,
        email=platform_admin.email,
        role=platform_admin.role,
        full_name=platform_admin.full_name,
    )
    forbidden = await api_client.get(
        f"/api/v1/projects/{project.id}/audit-trail",
        headers={"Authorization": f"Bearer {padmin_token}"},
    )
    assert forbidden.status_code == 403
    assert forbidden.json()["error_code"] == "FORBIDDEN_ROLE"

    # Auditor -> 200 chronological audit trail
    auditor_token, _ = create_access_token(
        user_id=auditor.id,
        email=auditor.email,
        role=auditor.role,
        full_name=auditor.full_name,
    )
    res = await api_client.get(
        f"/api/v1/projects/{project.id}/audit-trail",
        headers={"Authorization": f"Bearer {auditor_token}"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["project_id"] == str(project.id)
    assert body["project_on_chain_id"] == 701
    assert body["project_name"] == "Metro Feeder Bridge"
    assert body["total"] == 2
    assert [item["event_type"] for item in body["items"]] == [
        "ProjectCreated",
        "BudgetAllocated",
    ]

    # Filter by event_type & Gov Admin access
    gov_token, _ = create_access_token(
        user_id=gov_admin.id,
        email=gov_admin.email,
        role=gov_admin.role,
        full_name=gov_admin.full_name,
    )
    filtered = await api_client.get(
        f"/api/v1/projects/{project.id}/audit-trail",
        params={"event_type": "BudgetAllocated"},
        headers={"Authorization": f"Bearer {gov_token}"},
    )
    assert filtered.status_code == 200
    assert filtered.json()["total"] == 1
    assert filtered.json()["items"][0]["event_type"] == "BudgetAllocated"

    # Unknown project UUID -> 404
    missing = await api_client.get(
        f"/api/v1/projects/{uuid.uuid4()}/audit-trail",
        headers={"Authorization": f"Bearer {gov_token}"},
    )
    assert missing.status_code == 404
    assert missing.json()["error_code"] == "PROJECT_NOT_FOUND"
