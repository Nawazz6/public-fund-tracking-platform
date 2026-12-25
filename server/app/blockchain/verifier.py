import asyncio
import re
from dataclasses import dataclass
from typing import Any

from web3 import Web3
from web3.exceptions import TransactionNotFound, Web3Exception
from web3.logs import DISCARD

from app.blockchain.contract import BlockchainContractClient, normalize_tx_hash
from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.core.logging import get_stream_logger

_blockchain_logger = get_stream_logger("app.blockchain")
TX_HASH_REGEX = re.compile(r"^0x[a-fA-F0-9]{64}$")


@dataclass(frozen=True, slots=True)
class VerifiedFundReleaseTx:
    """Independently verified on-chain `FundReleaseRequested` transaction."""

    tx_hash: str
    block_number: int
    project_id: int
    milestone_id: int
    requested_amount: int
    evidence_cids: str
    contractor_wallet: str
    timestamp: int


@dataclass(frozen=True, slots=True)
class VerifiedAuditFindingTx:
    """Independently verified on-chain `AuditFindingRecorded` transaction."""

    tx_hash: str
    block_number: int
    project_id: int
    finding_id: int
    flag_id: int
    auditor_wallet: str
    finding_outcome: int
    report_cid: str
    timestamp: int


class WalletTransactionVerifier:
    """Independently verifies Contractor and Auditor MetaMask transactions on-chain.

    Per TRD §13.2 and Implementation Plan §18, the Server NEVER trusts a Client-supplied
    `tx_hash` blindly; it fetches the mined receipt & transaction from Hardhat and checks:
      1. `receipt.status == 1`
      2. `tx.to == PublicFundTracker` contract address
      3. `tx.from == expected_wallet` (user's registered PostgreSQL `wallet_address`)
      4. Decoded function input and emitted event arguments match the API payload exactly.
    """

    def __init__(
        self,
        *,
        client: BlockchainContractClient | None = None,
        app_settings: Settings | None = None,
    ) -> None:
        self._settings = app_settings or get_settings()
        self._client = client or BlockchainContractClient(app_settings=self._settings)

    def _fetch_and_validate_base(
        self,
        *,
        tx_hash: str,
        expected_wallet: str,
        expected_function: str,
    ) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
        cleaned_hash = tx_hash.strip()
        if not TX_HASH_REGEX.match(cleaned_hash):
            raise AppError(
                status_code=400,
                detail="Invalid Ethereum transaction hash format.",
                error_code="INVALID_TX_HASH",
            )

        if not expected_wallet:
            raise AppError(
                status_code=403,
                detail="Your account does not have a registered Ethereum wallet address.",
                error_code="WALLET_NOT_REGISTERED",
            )

        expected_checksum = Web3.to_checksum_address(expected_wallet)
        w3 = self._client.w3

        if not self._client.is_connected():
            raise AppError(
                status_code=502,
                detail="Blockchain node is unreachable; cannot verify transaction receipt.",
                error_code="BLOCKCHAIN_UNAVAILABLE",
            )

        try:
            receipt = w3.eth.get_transaction_receipt(cleaned_hash)
            tx = w3.eth.get_transaction(cleaned_hash)
        except TransactionNotFound as exc:
            raise AppError(
                status_code=400,
                detail="Transaction not found on the blockchain node.",
                error_code="TX_NOT_FOUND",
            ) from exc
        except (Web3Exception, OSError, TimeoutError, ValueError) as exc:
            _blockchain_logger.error("Failed to fetch tx %s: %s", cleaned_hash, exc)
            raise AppError(
                status_code=502,
                detail="Error communicating with blockchain node during receipt verification.",
                error_code="BLOCKCHAIN_VERIFICATION_ERROR",
            ) from exc

        if receipt is None or tx is None:
            raise AppError(
                status_code=400,
                detail="Transaction not found on the blockchain node.",
                error_code="TX_NOT_FOUND",
            )

        if int(receipt["status"]) != 1:
            raise AppError(
                status_code=400,
                detail="On-chain transaction reverted and cannot be recorded.",
                error_code="TX_REVERTED",
            )

        tx_to = tx.get("to") or receipt.get("to")
        if not tx_to or Web3.to_checksum_address(tx_to) != self._client.contract_address:
            raise AppError(
                status_code=400,
                detail="Transaction was not sent to the configured PublicFundTracker contract.",
                error_code="WRONG_CONTRACT_ADDRESS",
            )

        tx_from = tx.get("from") or receipt.get("from")
        if not tx_from or Web3.to_checksum_address(tx_from) != expected_checksum:
            raise AppError(
                status_code=403,
                detail="Transaction signer wallet does not match your registered wallet address.",
                error_code="WALLET_MISMATCH",
            )

        try:
            func_obj, func_params = self._client.contract.decode_function_input(tx["input"])
        except Exception as exc:
            raise AppError(
                status_code=400,
                detail="Transaction input does not match a valid PublicFundTracker method call.",
                error_code="INVALID_TX_INPUT",
            ) from exc

        if func_obj.fn_name != expected_function:
            raise AppError(
                status_code=400,
                detail=(
                    f"Transaction called '{func_obj.fn_name}' instead of '{expected_function}'."
                ),
                error_code="WRONG_CONTRACT_METHOD",
            )

        return dict(receipt), dict(tx), dict(func_params)

    def _verify_fund_release_sync(
        self,
        *,
        tx_hash: str,
        expected_contractor_wallet: str,
        expected_project_id: int,
        expected_milestone_id: int,
        expected_requested_amount: int,
        expected_evidence_cids: str,
    ) -> VerifiedFundReleaseTx:
        receipt, _tx, func_params = self._fetch_and_validate_base(
            tx_hash=tx_hash,
            expected_wallet=expected_contractor_wallet,
            expected_function="requestFundRelease",
        )

        if (
            int(func_params["projectId"]) != expected_project_id
            or int(func_params["milestoneId"]) != expected_milestone_id
            or int(func_params["requestedAmount"]) != expected_requested_amount
            or str(func_params["evidenceCids"]) != expected_evidence_cids
        ):
            raise AppError(
                status_code=400,
                detail="On-chain requestFundRelease arguments do not match the submitted payload.",
                error_code="TX_PAYLOAD_MISMATCH",
            )

        events = self._client.contract.events.FundReleaseRequested().process_receipt(
            receipt, errors=DISCARD
        )
        if not events:
            raise AppError(
                status_code=400,
                detail="Transaction did not emit a FundReleaseRequested event.",
                error_code="MISSING_CONTRACT_EVENT",
            )

        args = events[0]["args"]
        expected_checksum = Web3.to_checksum_address(expected_contractor_wallet)
        if (
            int(args["projectId"]) != expected_project_id
            or int(args["milestoneId"]) != expected_milestone_id
            or int(args["requestedAmount"]) != expected_requested_amount
            or str(args["evidenceCids"]) != expected_evidence_cids
            or Web3.to_checksum_address(args["contractor"]) != expected_checksum
        ):
            raise AppError(
                status_code=400,
                detail="Emitted FundReleaseRequested event does not match the submitted payload.",
                error_code="TX_EVENT_MISMATCH",
            )

        normalized_hash = normalize_tx_hash(receipt["transactionHash"])
        block_number = int(receipt["blockNumber"])
        _blockchain_logger.info(
            "Verified Contractor FundReleaseRequested tx=%s block=%d project=%d milestone=%d",
            normalized_hash,
            block_number,
            expected_project_id,
            expected_milestone_id,
        )
        return VerifiedFundReleaseTx(
            tx_hash=normalized_hash,
            block_number=block_number,
            project_id=int(args["projectId"]),
            milestone_id=int(args["milestoneId"]),
            requested_amount=int(args["requestedAmount"]),
            evidence_cids=str(args["evidenceCids"]),
            contractor_wallet=expected_checksum,
            timestamp=int(args["timestamp"]),
        )

    def _verify_audit_finding_sync(
        self,
        *,
        tx_hash: str,
        expected_auditor_wallet: str,
        expected_project_id: int,
        expected_finding_id: int,
        expected_flag_id: int,
        expected_finding_outcome: int,
        expected_report_cid: str,
    ) -> VerifiedAuditFindingTx:
        receipt, _tx, func_params = self._fetch_and_validate_base(
            tx_hash=tx_hash,
            expected_wallet=expected_auditor_wallet,
            expected_function="recordAuditFinding",
        )

        if (
            int(func_params["projectId"]) != expected_project_id
            or int(func_params["findingId"]) != expected_finding_id
            or int(func_params["flagId"]) != expected_flag_id
            or int(func_params["findingOutcome"]) != expected_finding_outcome
            or str(func_params["reportCid"]) != expected_report_cid
        ):
            raise AppError(
                status_code=400,
                detail="On-chain recordAuditFinding arguments do not match the submitted payload.",
                error_code="TX_PAYLOAD_MISMATCH",
            )

        events = self._client.contract.events.AuditFindingRecorded().process_receipt(
            receipt, errors=DISCARD
        )
        if not events:
            raise AppError(
                status_code=400,
                detail="Transaction did not emit an AuditFindingRecorded event.",
                error_code="MISSING_CONTRACT_EVENT",
            )

        args = events[0]["args"]
        expected_checksum = Web3.to_checksum_address(expected_auditor_wallet)
        if (
            int(args["projectId"]) != expected_project_id
            or int(args["findingId"]) != expected_finding_id
            or int(args["flagId"]) != expected_flag_id
            or int(args["findingOutcome"]) != expected_finding_outcome
            or str(args["reportCid"]) != expected_report_cid
            or Web3.to_checksum_address(args["auditorWallet"]) != expected_checksum
        ):
            raise AppError(
                status_code=400,
                detail="Emitted AuditFindingRecorded event does not match the submitted payload.",
                error_code="TX_EVENT_MISMATCH",
            )

        normalized_hash = normalize_tx_hash(receipt["transactionHash"])
        block_number = int(receipt["blockNumber"])
        _blockchain_logger.info(
            "Verified Auditor AuditFindingRecorded tx=%s block=%d project=%d finding=%d flag=%d",
            normalized_hash,
            block_number,
            expected_project_id,
            expected_finding_id,
            expected_flag_id,
        )
        return VerifiedAuditFindingTx(
            tx_hash=normalized_hash,
            block_number=block_number,
            project_id=int(args["projectId"]),
            finding_id=int(args["findingId"]),
            flag_id=int(args["flagId"]),
            auditor_wallet=expected_checksum,
            finding_outcome=int(args["findingOutcome"]),
            report_cid=str(args["reportCid"]),
            timestamp=int(args["timestamp"]),
        )

    async def verify_fund_release_request(
        self,
        *,
        tx_hash: str,
        expected_contractor_wallet: str,
        expected_project_id: int,
        expected_milestone_id: int,
        expected_requested_amount: int,
        expected_evidence_cids: str,
    ) -> VerifiedFundReleaseTx:
        return await asyncio.to_thread(
            self._verify_fund_release_sync,
            tx_hash=tx_hash,
            expected_contractor_wallet=expected_contractor_wallet,
            expected_project_id=expected_project_id,
            expected_milestone_id=expected_milestone_id,
            expected_requested_amount=expected_requested_amount,
            expected_evidence_cids=expected_evidence_cids,
        )

    async def verify_audit_finding(
        self,
        *,
        tx_hash: str,
        expected_auditor_wallet: str,
        expected_project_id: int,
        expected_finding_id: int,
        expected_flag_id: int,
        expected_finding_outcome: int,
        expected_report_cid: str,
    ) -> VerifiedAuditFindingTx:
        return await asyncio.to_thread(
            self._verify_audit_finding_sync,
            tx_hash=tx_hash,
            expected_auditor_wallet=expected_auditor_wallet,
            expected_project_id=expected_project_id,
            expected_finding_id=expected_finding_id,
            expected_flag_id=expected_flag_id,
            expected_finding_outcome=expected_finding_outcome,
            expected_report_cid=expected_report_cid,
        )


_verifier_singleton: WalletTransactionVerifier | None = None


def get_wallet_verifier() -> WalletTransactionVerifier:
    """Return the process-wide `WalletTransactionVerifier` singleton."""
    global _verifier_singleton
    if _verifier_singleton is None:
        _verifier_singleton = WalletTransactionVerifier()
    return _verifier_singleton
