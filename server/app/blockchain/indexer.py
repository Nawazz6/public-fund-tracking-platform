import asyncio
import contextlib
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from web3 import Web3
from web3.exceptions import Web3Exception

from app.blockchain.contract import BlockchainContractClient, normalize_tx_hash
from app.core.config import Settings, get_settings
from app.core.logging import get_stream_logger
from app.db.session import AsyncSessionLocal
from app.models.ai_flag import AIFlag
from app.models.audit_finding import AuditFinding
from app.models.blockchain_event import BlockchainEvent
from app.models.milestone import Milestone
from app.models.project import Project
from app.models.system_state import SystemState

_blockchain_logger = get_stream_logger("app.blockchain")

LAST_INDEXED_BLOCK_KEY = "last_indexed_block"

FROZEN_EVENT_NAMES: tuple[str, ...] = (
    "ProjectCreated",
    "BudgetAllocated",
    "MilestoneDefined",
    "FundReleaseRequested",
    "OfficerVerified",
    "FundReleaseApproved",
    "FundReleaseRejected",
    "AIAnomalyRecorded",
    "AuditFindingRecorded",
    "ProjectCompleted",
)

_MILESTONE_EVENTS = frozenset(
    {
        "MilestoneDefined",
        "FundReleaseRequested",
        "OfficerVerified",
        "FundReleaseApproved",
        "FundReleaseRejected",
    }
)


@dataclass(frozen=True, slots=True)
class IndexerSyncStats:
    """Summary metrics from a single `BlockchainEventIndexer.sync_once()` cycle."""

    from_block: int
    to_block: int
    logs_seen: int
    events_inserted: int
    events_skipped: int


def _serialize_event_value(value: Any) -> Any:
    """Convert Web3 ABI values (HexBytes, bytes, ints, tuples) into JSONB-safe types."""
    if isinstance(value, (bytes, bytearray)):
        return f"0x{bytes(value).hex()}"
    if isinstance(value, dict):
        return {str(k): _serialize_event_value(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_serialize_event_value(item) for item in value]
    if isinstance(value, (int, float, str, bool)) or value is None:
        return value
    return str(value)


def _extract_topic0(raw_log: dict[str, Any]) -> bytes | None:
    topics = raw_log.get("topics")
    if not topics:
        return None
    first = topics[0]
    if isinstance(first, (bytes, bytearray)):
        return bytes(first)
    if isinstance(first, str):
        cleaned = first[2:] if first.startswith(("0x", "0X")) else first
        try:
            return bytes.fromhex(cleaned)
        except ValueError:
            return None
    return None


def _build_topic_decoder_map(contract: Any) -> dict[bytes, tuple[str, Any]]:
    """Map keccak256 topic0 signatures for all 10 frozen events to their Web3 event objects."""
    decoder_map: dict[bytes, tuple[str, Any]] = {}
    for item in contract.abi:
        if item.get("type") != "event":
            continue
        name = item.get("name")
        if name not in FROZEN_EVENT_NAMES:
            continue
        input_types = ",".join(param["type"] for param in item.get("inputs", []))
        signature = f"{name}({input_types})"
        topic0 = bytes(Web3.keccak(text=signature))
        decoder_map[topic0] = (name, getattr(contract.events, name)())
    return decoder_map


class BlockchainEventIndexer:
    """In-process async polling indexer mirroring `PublicFundTracker` logs into PostgreSQL.

    Per TRD §14 and Implementation Plan §19:
    - Polls confirmed contract logs in chronological `(blockNumber, logIndex)` order.
    - Resolves numeric `on_chain_id` back to PostgreSQL UUIDs without casting UUIDs.
    - Inserts idempotently using `ON CONFLICT (tx_hash, log_index) DO NOTHING`.
    - Persists `system_state.last_indexed_block` so restarts resume cleanly.
    - Runs independently of APScheduler inside FastAPI's `lifespan`.
    """

    def __init__(
        self,
        *,
        client: BlockchainContractClient | None = None,
        session_factory: async_sessionmaker[AsyncSession] | None = None,
        app_settings: Settings | None = None,
    ) -> None:
        self._settings = app_settings or get_settings()
        self._client = client or BlockchainContractClient(app_settings=self._settings)
        self._session_factory = session_factory or AsyncSessionLocal
        self._decoders = _build_topic_decoder_map(self._client.contract)
        self._task: asyncio.Task[None] | None = None
        self._stop_event = asyncio.Event()
        self._offline_logged = False

    async def get_last_indexed_block(self, db: AsyncSession) -> int | None:
        """Read watermark from `system_state`, falling back to max indexed block."""
        state_row = (
            await db.execute(
                select(SystemState).where(SystemState.key == LAST_INDEXED_BLOCK_KEY)
            )
        ).scalar_one_or_none()
        if state_row is not None and state_row.value_int is not None:
            return int(state_row.value_int)

        max_block = (
            await db.execute(select(func.max(BlockchainEvent.block_number)))
        ).scalar_one_or_none()
        return int(max_block) if max_block is not None else None

    async def set_last_indexed_block(self, db: AsyncSession, block_number: int) -> None:
        """Upsert `system_state.last_indexed_block` inside the current transaction."""
        stmt = (
            pg_insert(SystemState)
            .values(key=LAST_INDEXED_BLOCK_KEY, value_int=block_number)
            .on_conflict_do_update(
                index_elements=["key"],
                set_={"value_int": block_number, "updated_at": func.now()},
            )
        )
        await db.execute(stmt)

    def _fetch_logs_sync(
        self, from_block: int, to_block: int
    ) -> list[dict[str, Any]]:
        logs = self._client.w3.eth.get_logs(
            {
                "address": self._client.contract_address,
                "fromBlock": from_block,
                "toBlock": to_block,
            }
        )
        return [dict(entry) for entry in logs]

    def _get_block_timestamp_sync(self, block_number: int) -> datetime:
        block = self._client.w3.eth.get_block(block_number)
        ts = int(block["timestamp"])
        return datetime.fromtimestamp(ts, tz=UTC)

    async def _resolve_entity_uuid(
        self,
        db: AsyncSession,
        *,
        event_name: str,
        project_uuid: uuid.UUID,
        args: dict[str, Any],
    ) -> uuid.UUID | None:
        if event_name in ("ProjectCreated", "BudgetAllocated", "ProjectCompleted"):
            return project_uuid

        if event_name in _MILESTONE_EVENTS and "milestoneId" in args:
            milestone_on_chain_id = int(args["milestoneId"])
            return (
                await db.execute(
                    select(Milestone.id).where(
                        Milestone.project_id == project_uuid,
                        Milestone.on_chain_id == milestone_on_chain_id,
                    )
                )
            ).scalar_one_or_none()

        if event_name == "AIAnomalyRecorded" and "flagId" in args:
            flag_on_chain_id = int(args["flagId"])
            return (
                await db.execute(
                    select(AIFlag.id).where(
                        AIFlag.project_id == project_uuid,
                        AIFlag.on_chain_id == flag_on_chain_id,
                    )
                )
            ).scalar_one_or_none()

        if event_name == "AuditFindingRecorded" and "findingId" in args:
            finding_on_chain_id = int(args["findingId"])
            return (
                await db.execute(
                    select(AuditFinding.id).where(
                        AuditFinding.project_id == project_uuid,
                        AuditFinding.on_chain_id == finding_on_chain_id,
                    )
                )
            ).scalar_one_or_none()

        return None

    async def sync_once(self, db: AsyncSession) -> IndexerSyncStats | None:
        """Poll newly confirmed contract logs since `last_indexed_block` idempotently."""
        connected = await asyncio.to_thread(self._client.is_connected)
        if not connected:
            if not self._offline_logged:
                _blockchain_logger.warning(
                    "Blockchain indexer waiting: RPC %s is currently unreachable.",
                    self._settings.BLOCKCHAIN_RPC_URL,
                )
                self._offline_logged = True
            return None

        if self._offline_logged:
            _blockchain_logger.info("Blockchain RPC reconnected; resuming event indexing.")
            self._offline_logged = False

        try:
            latest_block = int(await asyncio.to_thread(lambda: self._client.w3.eth.block_number))
        except (Web3Exception, OSError, TimeoutError, ValueError) as exc:
            _blockchain_logger.warning("Indexer failed to read latest block number: %s", exc)
            return None

        last_block = await self.get_last_indexed_block(db)
        if last_block is None:
            from_block = 0
        elif latest_block < last_block:
            _blockchain_logger.warning(
                "Detected local chain reset (latest_block=%d < last_indexed_block=%d); "
                "re-indexing from block 0.",
                latest_block,
                last_block,
            )
            from_block = 0
        elif latest_block == last_block:
            return IndexerSyncStats(
                from_block=latest_block,
                to_block=latest_block,
                logs_seen=0,
                events_inserted=0,
                events_skipped=0,
            )
        else:
            from_block = last_block + 1

        try:
            raw_logs = await asyncio.to_thread(self._fetch_logs_sync, from_block, latest_block)
        except (Web3Exception, OSError, TimeoutError, ValueError) as exc:
            _blockchain_logger.error(
                "Indexer failed fetching logs [%d..%d]: %s", from_block, latest_block, exc
            )
            return None

        # Sort deterministically by (blockNumber, logIndex)
        raw_logs.sort(
            key=lambda item: (int(item.get("blockNumber", 0)), int(item.get("logIndex", 0)))
        )

        inserted = 0
        skipped = 0
        block_ts_cache: dict[int, datetime] = {}

        for raw_log in raw_logs:
            topic0 = _extract_topic0(raw_log)
            if topic0 is None or topic0 not in self._decoders:
                _blockchain_logger.warning(
                    "Skipping unknown contract event log (block=%s, log_index=%s).",
                    raw_log.get("blockNumber"),
                    raw_log.get("logIndex"),
                )
                skipped += 1
                continue

            event_name, event_decoder = self._decoders[topic0]
            try:
                decoded = event_decoder.process_log(raw_log)
            except Exception as exc:
                _blockchain_logger.error(
                    "Skipping malformed %s log (block=%s, log_index=%s): %s",
                    event_name,
                    raw_log.get("blockNumber"),
                    raw_log.get("logIndex"),
                    exc,
                )
                skipped += 1
                continue

            args = dict(decoded["args"])
            if "projectId" not in args:
                _blockchain_logger.error("Skipping %s log missing projectId.", event_name)
                skipped += 1
                continue

            project_on_chain_id = int(args["projectId"])
            project_uuid = (
                await db.execute(
                    select(Project.id).where(Project.on_chain_id == project_on_chain_id)
                )
            ).scalar_one_or_none()
            if project_uuid is None:
                _blockchain_logger.warning(
                    "Skipping %s log for unknown project on_chain_id=%d (tx=%s).",
                    event_name,
                    project_on_chain_id,
                    normalize_tx_hash(decoded["transactionHash"]),
                )
                skipped += 1
                continue

            entity_uuid = await self._resolve_entity_uuid(
                db,
                event_name=event_name,
                project_uuid=project_uuid,
                args=args,
            )

            block_num = int(decoded["blockNumber"])
            log_idx = int(decoded["logIndex"])
            tx_hash = normalize_tx_hash(decoded["transactionHash"])

            if "timestamp" in args and isinstance(args["timestamp"], int) and args["timestamp"] > 0:
                block_timestamp = datetime.fromtimestamp(int(args["timestamp"]), tz=UTC)
            else:
                if block_num not in block_ts_cache:
                    block_ts_cache[block_num] = await asyncio.to_thread(
                        self._get_block_timestamp_sync, block_num
                    )
                block_timestamp = block_ts_cache[block_num]

            event_data = {
                str(key): _serialize_event_value(val) for key, val in args.items()
            }

            insert_stmt = (
                pg_insert(BlockchainEvent)
                .values(
                    event_type=event_name,
                    project_id=project_uuid,
                    entity_id=entity_uuid,
                    tx_hash=tx_hash,
                    block_number=block_num,
                    block_timestamp=block_timestamp,
                    log_index=log_idx,
                    event_data=event_data,
                )
                .on_conflict_do_nothing(index_elements=["tx_hash", "log_index"])
                .returning(BlockchainEvent.id)
            )
            inserted_id = (await db.execute(insert_stmt)).scalar_one_or_none()
            if inserted_id is not None:
                inserted += 1
            else:
                skipped += 1

        await self.set_last_indexed_block(db, latest_block)
        await db.commit()

        if inserted > 0:
            _blockchain_logger.info(
                "Indexed %d new blockchain event(s) across blocks %d..%d (skipped=%d).",
                inserted,
                from_block,
                latest_block,
                skipped,
            )

        return IndexerSyncStats(
            from_block=from_block,
            to_block=latest_block,
            logs_seen=len(raw_logs),
            events_inserted=inserted,
            events_skipped=skipped,
        )

    async def _poll_loop(self) -> None:
        interval = max(1, int(self._settings.INDEXER_POLL_INTERVAL_SECONDS))
        _blockchain_logger.info(
            "In-process blockchain event indexer started (poll_interval=%ds).",
            interval,
        )
        while not self._stop_event.is_set():
            try:
                async with self._session_factory() as db:
                    await self.sync_once(db)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                _blockchain_logger.exception("Unhandled error in blockchain indexer tick: %s", exc)

            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self._stop_event.wait(), timeout=interval)

    def start(self) -> None:
        """Start the background polling task if not already running."""
        if self._task is not None and not self._task.done():
            return
        self._stop_event.clear()
        self._task = asyncio.create_task(self._poll_loop(), name="blockchain-event-indexer")

    async def stop(self) -> None:
        """Gracefully stop the background polling task."""
        if self._task is None:
            return
        self._stop_event.set()
        self._task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await self._task
        self._task = None
        _blockchain_logger.info("In-process blockchain event indexer stopped.")
