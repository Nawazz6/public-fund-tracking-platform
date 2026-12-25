import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from eth_account import Account
from eth_account.signers.local import LocalAccount
from sqlalchemy.ext.asyncio import AsyncSession
from web3 import Web3
from web3.exceptions import Web3Exception

from app.blockchain.contract import (
    BlockchainContractClient,
    keccak256_text,
    normalize_tx_hash,
)
from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.core.logging import get_stream_logger

_blockchain_logger = get_stream_logger("app.blockchain")


@dataclass(frozen=True, slots=True)
class RelayReceipt:
    """Confirmed on-chain receipt returned by `BlockchainRelayer`."""

    tx_hash: str
    block_number: int
    gas_used: int
    status: int


class BlockchainRelayer:
    """Server-side Account #0 relayer signing administrative, verification, and AI writes.

    Per TRD §13.3 and Implementation Plan §18, all 8 `onlyOwner` contract functions
    broadcast via Account #0 and await 1-block confirmation before PostgreSQL finalization.
    """

    def __init__(
        self,
        *,
        client: BlockchainContractClient | None = None,
        app_settings: Settings | None = None,
        receipt_timeout_seconds: int = 30,
    ) -> None:
        self._settings = app_settings or get_settings()
        self._client = client or BlockchainContractClient(app_settings=self._settings)
        self._account: LocalAccount = Account.from_key(
            self._settings.BLOCKCHAIN_SIGNER_PRIVATE_KEY
        )
        self._receipt_timeout = receipt_timeout_seconds
        self._tx_lock = asyncio.Lock()

    @property
    def relayer_address(self) -> str:
        return str(self._account.address)

    @property
    def contract_client(self) -> BlockchainContractClient:
        return self._client

    def _send_sync(self, fn_call: Any, *, action: str) -> RelayReceipt:
        w3 = self._client.w3
        if not self._client.is_connected():
            raise AppError(
                status_code=502,
                detail="Blockchain node is unreachable. Ensure Hardhat is running on port 8545.",
                error_code="BLOCKCHAIN_UNAVAILABLE",
            )

        try:
            active_chain_id = int(w3.eth.chain_id)
            if active_chain_id != self._client.chain_id:
                raise AppError(
                    status_code=502,
                    detail=(
                        f"Blockchain chain ID mismatch: expected {self._client.chain_id}, "
                        f"got {active_chain_id}."
                    ),
                    error_code="BLOCKCHAIN_CHAIN_MISMATCH",
                )

            nonce = w3.eth.get_transaction_count(self.relayer_address, "pending")
            base_tx: dict[str, Any] = {
                "from": self.relayer_address,
                "nonce": nonce,
                "chainId": self._client.chain_id,
            }

            try:
                estimated_gas = int(fn_call.estimate_gas({"from": self.relayer_address}))
                base_tx["gas"] = max(int(estimated_gas * 1.25), 100_000)
            except Exception as exc:
                _blockchain_logger.error(
                    "Gas estimation reverted for %s: %s", action, exc
                )
                raise AppError(
                    status_code=502,
                    detail=f"Blockchain transaction '{action}' rejected during pre-flight check.",
                    error_code="BLOCKCHAIN_TX_REVERTED",
                ) from exc

            gas_price = getattr(w3.eth, "gas_price", None)
            if gas_price is not None:
                base_tx["gasPrice"] = int(gas_price)

            unsigned_tx = fn_call.build_transaction(base_tx)
            signed_tx = w3.eth.account.sign_transaction(
                unsigned_tx,
                private_key=self._settings.BLOCKCHAIN_SIGNER_PRIVATE_KEY,
            )
            raw_tx = getattr(signed_tx, "raw_transaction", None)
            if raw_tx is None:
                raw_tx = signed_tx.rawTransaction

            tx_hash_bytes = w3.eth.send_raw_transaction(raw_tx)
            receipt = w3.eth.wait_for_transaction_receipt(
                tx_hash_bytes, timeout=self._receipt_timeout
            )
        except AppError:
            raise
        except (Web3Exception, OSError, TimeoutError, ValueError) as exc:
            _blockchain_logger.error("Relayer failed on %s: %s", action, exc)
            raise AppError(
                status_code=502,
                detail=f"Failed to anchor '{action}' on blockchain.",
                error_code="BLOCKCHAIN_RELAY_FAILED",
            ) from exc

        status = int(receipt["status"])
        tx_hash = normalize_tx_hash(receipt["transactionHash"])
        block_number = int(receipt["blockNumber"])
        gas_used = int(receipt.get("gasUsed", 0))

        if status != 1:
            _blockchain_logger.error(
                "Relayer tx reverted: action=%s tx_hash=%s block=%d",
                action,
                tx_hash,
                block_number,
            )
            raise AppError(
                status_code=502,
                detail=f"Blockchain transaction '{action}' reverted on-chain.",
                error_code="BLOCKCHAIN_TX_REVERTED",
            )

        _blockchain_logger.info(
            "Anchored %s on-chain: tx_hash=%s block=%d gas_used=%d",
            action,
            tx_hash,
            block_number,
            gas_used,
        )
        return RelayReceipt(
            tx_hash=tx_hash,
            block_number=block_number,
            gas_used=gas_used,
            status=status,
        )

    async def _relay(self, fn_call: Any, *, action: str) -> RelayReceipt:
        async with self._tx_lock:
            return await asyncio.to_thread(self._send_sync, fn_call, action=action)

    # -------------------------------------------------------------------------
    # Eight Frozen Server-Relayed (`onlyOwner`) Contract Methods (TRD §12.2)
    # -------------------------------------------------------------------------

    async def create_project(
        self, *, project_id: int, total_budget: int, name: str
    ) -> RelayReceipt:
        fn_call = self._client.contract.functions.createProject(
            project_id, total_budget, name
        )
        return await self._relay(fn_call, action="createProject")

    async def allocate_budget(self, *, project_id: int, amount: int) -> RelayReceipt:
        fn_call = self._client.contract.functions.allocateBudget(project_id, amount)
        return await self._relay(fn_call, action="allocateBudget")

    async def define_milestone(
        self,
        *,
        project_id: int,
        milestone_id: int,
        budget_portion: int,
        due_date_iso: str,
    ) -> RelayReceipt:
        due_date_hash = keccak256_text(due_date_iso)
        fn_call = self._client.contract.functions.defineMilestone(
            project_id, milestone_id, budget_portion, due_date_hash
        )
        return await self._relay(fn_call, action="defineMilestone")

    async def record_officer_verification(
        self,
        *,
        project_id: int,
        milestone_id: int,
        recommendation_outcome: int,
        report_cid: str,
        officer_address: str,
    ) -> RelayReceipt:
        checksum_officer = Web3.to_checksum_address(officer_address)
        fn_call = self._client.contract.functions.recordOfficerVerification(
            project_id,
            milestone_id,
            recommendation_outcome,
            report_cid,
            checksum_officer,
        )
        return await self._relay(fn_call, action="recordOfficerVerification")

    async def approve_fund_release(
        self, *, project_id: int, milestone_id: int, approved_amount: int
    ) -> RelayReceipt:
        fn_call = self._client.contract.functions.approveFundRelease(
            project_id, milestone_id, approved_amount
        )
        return await self._relay(fn_call, action="approveFundRelease")

    async def reject_fund_release(
        self, *, project_id: int, milestone_id: int, rejection_reason: str
    ) -> RelayReceipt:
        reason_hash = keccak256_text(rejection_reason)
        fn_call = self._client.contract.functions.rejectFundRelease(
            project_id, milestone_id, reason_hash
        )
        return await self._relay(fn_call, action="rejectFundRelease")

    async def record_ai_anomaly(
        self,
        *,
        project_id: int,
        flag_id: int,
        risk_score: int,
        anomaly_type: str,
    ) -> RelayReceipt:
        fn_call = self._client.contract.functions.recordAIAnomaly(
            project_id, flag_id, risk_score, anomaly_type
        )
        return await self._relay(fn_call, action="recordAIAnomaly")

    async def complete_project(self, *, project_id: int) -> RelayReceipt:
        fn_call = self._client.contract.functions.completeProject(project_id)
        return await self._relay(fn_call, action="completeProject")


async def execute_with_blockchain_rollback[T](
    db: AsyncSession,
    *,
    stage_db: Callable[[], Awaitable[T]],
    relay_tx: Callable[[T], Awaitable[RelayReceipt]],
    finalize_db: Callable[[T, RelayReceipt], Awaitable[None]] | None = None,
) -> tuple[T, RelayReceipt]:
    """Execute the frozen staged-DB -> blockchain-relay -> commit/rollback workflow.

    1. Runs `stage_db()` and flushes staged changes inside the open SQLAlchemy transaction.
    2. Broadcasts and awaits confirmation of the blockchain transaction via `relay_tx()`.
    3. On success: optionally runs `finalize_db(staged, receipt)` and commits PostgreSQL.
    4. On failure: rolls back PostgreSQL cleanly so no unanchored state is ever committed.
    """
    try:
        staged = await stage_db()
        await db.flush()
        receipt = await relay_tx(staged)
        if finalize_db is not None:
            await finalize_db(staged, receipt)
        await db.commit()
        return staged, receipt
    except Exception:
        await db.rollback()
        raise


_relayer_singleton: BlockchainRelayer | None = None


def get_blockchain_relayer() -> BlockchainRelayer:
    """Return the process-wide `BlockchainRelayer` singleton."""
    global _relayer_singleton
    if _relayer_singleton is None:
        _relayer_singleton = BlockchainRelayer()
    return _relayer_singleton
