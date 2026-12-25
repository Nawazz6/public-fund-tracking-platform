from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from eth_abi import encode as abi_encode
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from web3 import Web3
from web3.exceptions import TransactionNotFound

from app.blockchain.contract import (
    BlockchainContractClient,
    keccak256_text,
    load_contract_manifest,
    normalize_tx_hash,
)
from app.blockchain.relayer import (
    BlockchainRelayer,
    RelayReceipt,
    execute_with_blockchain_rollback,
)
from app.blockchain.verifier import WalletTransactionVerifier
from app.core.config import Settings
from app.core.exceptions import AppError
from app.models.system_state import SystemState

CONTRACT_ADDRESS = "0x5FbDB2315678afecb367f032d93F642f64180aa3"
OTHER_CONTRACT = "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0"
RELAYER_ADDRESS = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
CONTRACTOR_WALLET = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
AUDITOR_WALLET = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"
OUTSIDER_WALLET = "0x90F79bf6EB2c4f870365E785982E1f101E93b906"
SAMPLE_TX_HASH = "0x" + "ab" * 32


def _make_mock_client(*, connected: bool = True, chain_id: int = 31337) -> tuple[
    BlockchainContractClient, MagicMock
]:
    """Build a BlockchainContractClient backed by a real ABI and mocked RPC transport."""
    manifest = load_contract_manifest()
    abi = manifest["abi"]
    # Use a real offline Web3 instance for ABI encoding/decoding + signing helpers
    real_w3 = Web3()
    real_contract = real_w3.eth.contract(
        address=Web3.to_checksum_address(CONTRACT_ADDRESS),
        abi=abi,
    )

    mock_eth = MagicMock()
    mock_eth.chain_id = chain_id
    mock_eth.gas_price = 1_000_000_000
    mock_eth.get_transaction_count.return_value = 7
    mock_eth.account = real_w3.eth.account
    mock_eth.contract.return_value = real_contract

    mock_w3 = MagicMock()
    mock_w3.is_connected.return_value = connected
    mock_w3.eth = mock_eth

    cfg = Settings(
        CONTRACT_ADDRESS=CONTRACT_ADDRESS,
        BLOCKCHAIN_CHAIN_ID=31337,
    )
    client = BlockchainContractClient(app_settings=cfg, web3_instance=mock_w3)
    return client, mock_w3


def _build_event_log(
    *,
    contract_address: str,
    event_signature: str,
    indexed_topics: list[bytes],
    data_types: list[str],
    data_values: list[object],
    tx_hash_hex: str = SAMPLE_TX_HASH,
    block_number: int = 12,
) -> dict[str, object]:
    topic0 = bytes(Web3.keccak(text=event_signature))
    encoded_data = abi_encode(data_types, data_values)
    return {
        "address": Web3.to_checksum_address(contract_address),
        "topics": [topic0, *indexed_topics],
        "data": encoded_data,
        "blockNumber": block_number,
        "transactionHash": bytes.fromhex(tx_hash_hex[2:]),
        "transactionIndex": 0,
        "blockHash": bytes(32),
        "logIndex": 0,
        "removed": False,
    }


def _uint256_topic(value: int) -> bytes:
    return value.to_bytes(32, byteorder="big")


def _address_topic(address: str) -> bytes:
    raw = bytes.fromhex(Web3.to_checksum_address(address)[2:])
    return b"\x00" * 12 + raw


def test_manifest_and_hash_helpers() -> None:
    manifest = load_contract_manifest()
    assert manifest["contractName"] == "PublicFundTracker"
    abi_names = {item.get("name") for item in manifest["abi"]}
    assert "createProject" in abi_names
    assert "requestFundRelease" in abi_names
    assert "recordAuditFinding" in abi_names
    assert "AuditFindingRecorded" in abi_names

    assert normalize_tx_hash(bytes.fromhex("ab" * 32)) == SAMPLE_TX_HASH
    assert normalize_tx_hash("0x" + "AB" * 32) == SAMPLE_TX_HASH
    assert len(keccak256_text("2026-09-30")) == 32


async def test_relayer_broadcasts_and_returns_confirmed_receipt() -> None:
    client, mock_w3 = _make_mock_client()
    relayer = BlockchainRelayer(client=client)
    assert relayer.relayer_address == RELAYER_ADDRESS

    # Patch the contract function call so estimate_gas & build_transaction run offline
    fake_fn_call = MagicMock()
    fake_fn_call.estimate_gas.return_value = 120_000
    fake_fn_call.build_transaction.return_value = {
        "to": Web3.to_checksum_address(CONTRACT_ADDRESS),
        "value": 0,
        "gas": 150_000,
        "gasPrice": 1_000_000_000,
        "nonce": 7,
        "chainId": 31337,
        "data": b"\x12\x34",
    }

    mock_w3.eth.send_raw_transaction.return_value = bytes.fromhex(SAMPLE_TX_HASH[2:])
    mock_w3.eth.wait_for_transaction_receipt.return_value = {
        "status": 1,
        "transactionHash": bytes.fromhex(SAMPLE_TX_HASH[2:]),
        "blockNumber": 42,
        "gasUsed": 112_345,
    }

    mock_functions = MagicMock()
    mock_functions.createProject.return_value = fake_fn_call
    client.contract = SimpleNamespace(functions=mock_functions)

    receipt = await relayer.create_project(
        project_id=1,
        total_budget=1_000_000,
        name="District Water Grid",
    )

    assert receipt == RelayReceipt(
        tx_hash=SAMPLE_TX_HASH,
        block_number=42,
        gas_used=112_345,
        status=1,
    )
    mock_functions.createProject.assert_called_once_with(1, 1_000_000, "District Water Grid")
    mock_w3.eth.send_raw_transaction.assert_called_once()


async def test_relayer_error_paths_return_502() -> None:
    # 1. Offline node
    offline_client, _ = _make_mock_client(connected=False)
    offline_relayer = BlockchainRelayer(client=offline_client)
    with pytest.raises(AppError) as offline_exc:
        await offline_relayer.allocate_budget(project_id=1, amount=500)
    assert offline_exc.value.status_code == 502
    assert offline_exc.value.error_code == "BLOCKCHAIN_UNAVAILABLE"

    # 2. Wrong chain ID
    wrong_chain_client, _ = _make_mock_client(connected=True, chain_id=1)
    wrong_chain_relayer = BlockchainRelayer(client=wrong_chain_client)
    with pytest.raises(AppError) as chain_exc:
        await wrong_chain_relayer.complete_project(project_id=1)
    assert chain_exc.value.status_code == 502
    assert chain_exc.value.error_code == "BLOCKCHAIN_CHAIN_MISMATCH"

    # 3. On-chain revert (receipt status == 0)
    client, mock_w3 = _make_mock_client()
    relayer = BlockchainRelayer(client=client)
    fake_fn_call = MagicMock()
    fake_fn_call.estimate_gas.return_value = 90_000
    fake_fn_call.build_transaction.return_value = {
        "to": Web3.to_checksum_address(CONTRACT_ADDRESS),
        "value": 0,
        "gas": 120_000,
        "gasPrice": 1_000_000_000,
        "nonce": 7,
        "chainId": 31337,
        "data": b"\x00",
    }
    mock_w3.eth.send_raw_transaction.return_value = bytes.fromhex(SAMPLE_TX_HASH[2:])
    mock_w3.eth.wait_for_transaction_receipt.return_value = {
        "status": 0,
        "transactionHash": bytes.fromhex(SAMPLE_TX_HASH[2:]),
        "blockNumber": 43,
        "gasUsed": 85_000,
    }
    mock_functions = MagicMock()
    mock_functions.approveFundRelease.return_value = fake_fn_call
    client.contract = SimpleNamespace(functions=mock_functions)

    with pytest.raises(AppError) as revert_exc:
        await relayer.approve_fund_release(project_id=1, milestone_id=10, approved_amount=500)
    assert revert_exc.value.status_code == 502
    assert revert_exc.value.error_code == "BLOCKCHAIN_TX_REVERTED"


async def test_execute_with_blockchain_rollback_commits_on_success_and_rolls_back_on_failure(
    db_session: AsyncSession,
) -> None:
    # Success path: staged row + finalize persisted
    async def stage_ok() -> SystemState:
        row = SystemState(key="phase6_commit_probe", value_text="staged")
        db_session.add(row)
        return row

    async def relay_ok(_row: SystemState) -> RelayReceipt:
        return RelayReceipt(tx_hash=SAMPLE_TX_HASH, block_number=99, gas_used=50_000, status=1)

    async def finalize_ok(row: SystemState, receipt: RelayReceipt) -> None:
        row.value_text = f"anchored:{receipt.tx_hash}"

    staged, receipt = await execute_with_blockchain_rollback(
        db_session,
        stage_db=stage_ok,
        relay_tx=relay_ok,
        finalize_db=finalize_ok,
    )
    assert receipt.block_number == 99
    assert staged.value_text == f"anchored:{SAMPLE_TX_HASH}"

    found = (
        await db_session.execute(
            select(SystemState).where(SystemState.key == "phase6_commit_probe")
        )
    ).scalar_one_or_none()
    assert found is not None
    assert found.value_text == f"anchored:{SAMPLE_TX_HASH}"

    # Failure path: simulated blockchain failure triggers full DB rollback
    async def stage_fail() -> SystemState:
        row = SystemState(key="phase6_rollback_probe", value_text="staged")
        db_session.add(row)
        return row

    async def relay_fail(_row: SystemState) -> RelayReceipt:
        raise AppError(
            status_code=502,
            detail="Simulated Hardhat failure",
            error_code="BLOCKCHAIN_RELAY_FAILED",
        )

    with pytest.raises(AppError) as exc_info:
        await execute_with_blockchain_rollback(
            db_session,
            stage_db=stage_fail,
            relay_tx=relay_fail,
        )
    assert exc_info.value.error_code == "BLOCKCHAIN_RELAY_FAILED"

    rolled_back = (
        await db_session.execute(
            select(SystemState).where(SystemState.key == "phase6_rollback_probe")
        )
    ).scalar_one_or_none()
    assert rolled_back is None


async def test_wallet_verifier_validates_contractor_fund_release_and_rejects_tampering() -> None:
    client, mock_w3 = _make_mock_client()
    verifier = WalletTransactionVerifier(client=client)

    evidence_cids = "QmInvoiceCid111111111111111111111111111111111"
    encoded_input = client.contract.encode_abi(
        "requestFundRelease",
        args=[1, 101, 250_000, evidence_cids],
    )
    event_log = _build_event_log(
        contract_address=CONTRACT_ADDRESS,
        event_signature="FundReleaseRequested(uint256,uint256,uint256,string,address,uint256)",
        indexed_topics=[
            _uint256_topic(1),
            _uint256_topic(101),
            _address_topic(CONTRACTOR_WALLET),
        ],
        data_types=["uint256", "string", "uint256"],
        data_values=[250_000, evidence_cids, 1766690000],
    )

    mock_w3.eth.get_transaction_receipt.return_value = {
        "status": 1,
        "to": Web3.to_checksum_address(CONTRACT_ADDRESS),
        "from": Web3.to_checksum_address(CONTRACTOR_WALLET),
        "transactionHash": bytes.fromhex(SAMPLE_TX_HASH[2:]),
        "blockNumber": 12,
        "logs": [event_log],
    }
    mock_w3.eth.get_transaction.return_value = {
        "to": Web3.to_checksum_address(CONTRACT_ADDRESS),
        "from": Web3.to_checksum_address(CONTRACTOR_WALLET),
        "input": encoded_input,
    }

    # Valid Contractor receipt succeeds
    verified = await verifier.verify_fund_release_request(
        tx_hash=SAMPLE_TX_HASH,
        expected_contractor_wallet=CONTRACTOR_WALLET,
        expected_project_id=1,
        expected_milestone_id=101,
        expected_requested_amount=250_000,
        expected_evidence_cids=evidence_cids,
    )
    assert verified.tx_hash == SAMPLE_TX_HASH
    assert verified.block_number == 12
    assert verified.contractor_wallet == CONTRACTOR_WALLET
    assert verified.requested_amount == 250_000

    # Mismatched signer wallet -> 403 WALLET_MISMATCH
    with pytest.raises(AppError) as wallet_exc:
        await verifier.verify_fund_release_request(
            tx_hash=SAMPLE_TX_HASH,
            expected_contractor_wallet=OUTSIDER_WALLET,
            expected_project_id=1,
            expected_milestone_id=101,
            expected_requested_amount=250_000,
            expected_evidence_cids=evidence_cids,
        )
    assert wallet_exc.value.status_code == 403
    assert wallet_exc.value.error_code == "WALLET_MISMATCH"

    # Tampered amount -> 400 TX_PAYLOAD_MISMATCH
    with pytest.raises(AppError) as payload_exc:
        await verifier.verify_fund_release_request(
            tx_hash=SAMPLE_TX_HASH,
            expected_contractor_wallet=CONTRACTOR_WALLET,
            expected_project_id=1,
            expected_milestone_id=101,
            expected_requested_amount=999_999,
            expected_evidence_cids=evidence_cids,
        )
    assert payload_exc.value.status_code == 400
    assert payload_exc.value.error_code == "TX_PAYLOAD_MISMATCH"

    # Wrong contract address -> 400 WRONG_CONTRACT_ADDRESS
    mock_w3.eth.get_transaction.return_value = {
        "to": Web3.to_checksum_address(OTHER_CONTRACT),
        "from": Web3.to_checksum_address(CONTRACTOR_WALLET),
        "input": encoded_input,
    }
    with pytest.raises(AppError) as addr_exc:
        await verifier.verify_fund_release_request(
            tx_hash=SAMPLE_TX_HASH,
            expected_contractor_wallet=CONTRACTOR_WALLET,
            expected_project_id=1,
            expected_milestone_id=101,
            expected_requested_amount=250_000,
            expected_evidence_cids=evidence_cids,
        )
    assert addr_exc.value.status_code == 400
    assert addr_exc.value.error_code == "WRONG_CONTRACT_ADDRESS"

    # Missing transaction -> 400 TX_NOT_FOUND
    mock_w3.eth.get_transaction_receipt.side_effect = TransactionNotFound("not found")
    with pytest.raises(AppError) as missing_exc:
        await verifier.verify_fund_release_request(
            tx_hash=SAMPLE_TX_HASH,
            expected_contractor_wallet=CONTRACTOR_WALLET,
            expected_project_id=1,
            expected_milestone_id=101,
            expected_requested_amount=250_000,
            expected_evidence_cids=evidence_cids,
        )
    assert missing_exc.value.status_code == 400
    assert missing_exc.value.error_code == "TX_NOT_FOUND"


async def test_wallet_verifier_validates_auditor_finding_including_escalation_flag_zero() -> None:
    client, mock_w3 = _make_mock_client()
    verifier = WalletTransactionVerifier(client=client)

    report_cid = "QmAuditReportCid22222222222222222222222222222"
    encoded_input = client.contract.encode_abi(
        "recordAuditFinding",
        args=[1, 9002, 0, 1, report_cid],
    )
    event_log = _build_event_log(
        contract_address=CONTRACT_ADDRESS,
        event_signature="AuditFindingRecorded(uint256,uint256,uint256,address,uint8,string,uint256)",
        indexed_topics=[
            _uint256_topic(1),
            _uint256_topic(9002),
            _address_topic(AUDITOR_WALLET),
        ],
        data_types=["uint256", "uint8", "string", "uint256"],
        data_values=[0, 1, report_cid, 1766690500],
    )

    mock_w3.eth.get_transaction_receipt.return_value = {
        "status": 1,
        "to": Web3.to_checksum_address(CONTRACT_ADDRESS),
        "from": Web3.to_checksum_address(AUDITOR_WALLET),
        "transactionHash": bytes.fromhex(SAMPLE_TX_HASH[2:]),
        "blockNumber": 18,
        "logs": [event_log],
    }
    mock_w3.eth.get_transaction.return_value = {
        "to": Web3.to_checksum_address(CONTRACT_ADDRESS),
        "from": Web3.to_checksum_address(AUDITOR_WALLET),
        "input": encoded_input,
    }

    verified = await verifier.verify_audit_finding(
        tx_hash=SAMPLE_TX_HASH,
        expected_auditor_wallet=AUDITOR_WALLET,
        expected_project_id=1,
        expected_finding_id=9002,
        expected_flag_id=0,
        expected_finding_outcome=1,
        expected_report_cid=report_cid,
    )
    assert verified.finding_id == 9002
    assert verified.flag_id == 0
    assert verified.finding_outcome == 1
    assert verified.auditor_wallet == AUDITOR_WALLET

    # Submitting an AuditFinding tx hash to the fund-release verifier rejects with 400
    with pytest.raises(AppError) as method_exc:
        await verifier.verify_fund_release_request(
            tx_hash=SAMPLE_TX_HASH,
            expected_contractor_wallet=AUDITOR_WALLET,
            expected_project_id=1,
            expected_milestone_id=1,
            expected_requested_amount=100,
            expected_evidence_cids=report_cid,
        )
    assert method_exc.value.status_code == 400
    assert method_exc.value.error_code == "WRONG_CONTRACT_METHOD"

    # Malformed tx hash -> 400 INVALID_TX_HASH
    with pytest.raises(AppError) as hash_exc:
        await verifier.verify_audit_finding(
            tx_hash="not-a-hash",
            expected_auditor_wallet=AUDITOR_WALLET,
            expected_project_id=1,
            expected_finding_id=9002,
            expected_flag_id=0,
            expected_finding_outcome=1,
            expected_report_cid=report_cid,
        )
    assert hash_exc.value.status_code == 400
    assert hash_exc.value.error_code == "INVALID_TX_HASH"
