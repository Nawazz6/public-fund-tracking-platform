"""Rebuild the local blockchain's contract state from PostgreSQL after the chain was lost.

Run with the Server stopped: `python -m app.scripts.restore_chain`

Re-anchors projects, budgets, milestones, approved amounts, AI flags and completions that the
contract is missing, using their original on-chain IDs. Safe to repeat: only differences are
written. PostgreSQL keeps the original transaction hashes and audit trail; the replayed transactions
are deliberately not indexed, so nothing appears twice. Contractor- and Auditor-signed events
are not replayed because they need those users' own wallets. Audit findings stay in PostgreSQL
and the command reports how many the contract is missing.
"""

import asyncio
import socket
import sys
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from decimal import Decimal
from urllib.parse import urlparse

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.blockchain.contract import ON_CHAIN_AMOUNT_SCALE, decimal_to_on_chain_units
from app.blockchain.indexer import BlockchainEventIndexer
from app.blockchain.relayer import BlockchainRelayer, RelayReceipt
from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.core.logging import configure_logging
from app.db.session import AsyncSessionLocal, dispose_engine
from app.models.ai_flag import AIFlag
from app.models.audit_finding import AuditFinding
from app.models.enums import FundReleaseStatus, ProjectStatus
from app.models.fund_release import FundRelease
from app.models.milestone import Milestone
from app.models.project import Project

LOCAL_CHAIN_ID = 31337
LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}


class RestoreError(RuntimeError):
    """The restore cannot run safely; nothing has been written."""


@dataclass(frozen=True, slots=True)
class RestoreStep:
    description: str
    run: Callable[[], Awaitable[RelayReceipt]]


def _units(amount: Decimal) -> int:
    return decimal_to_on_chain_units(amount) if amount > 0 else 0


def _missing(label: str, expected: int, on_chain: int) -> int:
    """Return how much the chain lacks; refuse if the chain is ahead of PostgreSQL."""
    if on_chain > expected:
        raise RestoreError(
            f"{label}: the blockchain has {on_chain / ON_CHAIN_AMOUNT_SCALE:,.2f} but the "
            f"database has {expected / ON_CHAIN_AMOUNT_SCALE:,.2f}. "
            "They belong to different histories, so nothing was changed."
        )
    return expected - on_chain


async def plan_restore(db: AsyncSession, relayer: BlockchainRelayer) -> list[RestoreStep]:
    """Compare PostgreSQL with the contract and list the writes needed to match them."""
    contract = relayer.contract_client.contract.functions
    steps: list[RestoreStep] = []

    def add(description: str, call: Callable[..., Awaitable[RelayReceipt]], **kwargs) -> None:
        steps.append(RestoreStep(description, lambda: call(**kwargs)))

    approved_by_milestone = dict(
        (
            await db.execute(
                select(FundRelease.milestone_id, func.sum(FundRelease.approved_amount))
                .where(FundRelease.status == FundReleaseStatus.APPROVED.value)
                .group_by(FundRelease.milestone_id)
            )
        ).all()
    )
    projects = (
        await db.execute(
            select(Project).where(Project.on_chain_id.is_not(None)).order_by(Project.on_chain_id)
        )
    ).scalars().all()

    for project in projects:
        pid = int(project.on_chain_id)
        code = project.project_code
        total, allocated, _, completed, exists = await asyncio.to_thread(
            contract.projects(pid).call
        )
        expected_total = _units(project.total_budget)
        if not exists:
            add(
                f"{code}: create project '{project.name}'",
                relayer.create_project,
                project_id=pid,
                total_budget=expected_total,
                name=project.name,
            )
        elif total != expected_total:
            raise RestoreError(
                f"{code}: project {pid} on the blockchain has a different total budget, so it "
                "is not the same project. Nothing was changed."
            )

        budget = _missing(f"{code} budget", _units(project.allocated_budget), allocated)
        if budget:
            add(
                f"{code}: allocate {project.currency} {budget / ON_CHAIN_AMOUNT_SCALE:,.2f}",
                relayer.allocate_budget,
                project_id=pid,
                amount=budget,
            )

        milestones = (
            await db.execute(
                select(Milestone)
                .where(Milestone.project_id == project.id, Milestone.on_chain_id.is_not(None))
                .order_by(Milestone.on_chain_id)
            )
        ).scalars().all()
        for milestone in milestones:
            mid = int(milestone.on_chain_id)
            if not await asyncio.to_thread(contract.milestoneExists(pid, mid).call):
                add(
                    f"{code}: define milestone '{milestone.name}'",
                    relayer.define_milestone,
                    project_id=pid,
                    milestone_id=mid,
                    budget_portion=_units(milestone.budget_portion),
                    due_date_iso=milestone.due_date.isoformat(),
                )
            approved = _missing(
                f"{code} milestone '{milestone.name}' approved amount",
                _units(approved_by_milestone.get(milestone.id, Decimal(0))),
                await asyncio.to_thread(contract.milestoneDisbursed(pid, mid).call),
            )
            if approved:
                add(
                    f"{code}: record {project.currency} "
                    f"{approved / ON_CHAIN_AMOUNT_SCALE:,.2f} approved for '{milestone.name}'",
                    relayer.approve_fund_release,
                    project_id=pid,
                    milestone_id=mid,
                    approved_amount=approved,
                )

        flags = (
            await db.execute(
                select(AIFlag)
                .where(AIFlag.project_id == project.id, AIFlag.on_chain_id.is_not(None))
                .order_by(AIFlag.on_chain_id)
            )
        ).scalars().all()
        for flag in flags:
            flag_id = int(flag.on_chain_id)
            if not await asyncio.to_thread(contract.recordedFlags(flag_id).call):
                add(
                    f"{code}: record AI flag {flag_id} (score {flag.risk_score})",
                    relayer.record_ai_anomaly,
                    project_id=pid,
                    flag_id=flag_id,
                    risk_score=flag.risk_score,
                    anomaly_type=flag.anomaly_types[0],
                )

        if project.status == ProjectStatus.COMPLETED.value and not completed:
            add(f"{code}: mark completed", relayer.complete_project, project_id=pid)
        elif completed and project.status != ProjectStatus.COMPLETED.value:
            raise RestoreError(
                f"{code}: completed on the blockchain but not in the database. "
                "Nothing was changed."
            )

    return steps


async def count_unsigned_findings(db: AsyncSession, relayer: BlockchainRelayer) -> int:
    """Count saved audit findings the contract lacks; only the Auditor's wallet could sign them."""
    recorded = relayer.contract_client.contract.functions.recordedFindings
    finding_ids = (
        await db.execute(
            select(AuditFinding.on_chain_id).where(AuditFinding.on_chain_id.is_not(None))
        )
    ).scalars().all()
    return sum([not await asyncio.to_thread(recorded(int(i)).call) for i in finding_ids])


async def restore_chain(
    db: AsyncSession, relayer: BlockchainRelayer, indexer: BlockchainEventIndexer
) -> list[str]:
    """Write the missing contract state and return a description of each change."""
    # Index anything real that is still pending before the watermark moves past it.
    if await indexer.sync_once(db) is None:
        raise RestoreError("Could not read the blockchain's events. Nothing was changed.")

    steps = await plan_restore(db, relayer)
    last_block: int | None = None
    try:
        for step in steps:
            last_block = (await step.run()).block_number
    finally:
        if last_block is not None:
            await indexer.set_last_indexed_block(db, last_block)
            await db.commit()

    if await plan_restore(db, relayer):
        raise RestoreError("The blockchain still differs from the database after restoring.")
    return [step.description for step in steps]


def _assert_safe_to_run(cfg: Settings, relayer: BlockchainRelayer) -> None:
    client = relayer.contract_client
    if urlparse(cfg.BLOCKCHAIN_RPC_URL).hostname not in LOCAL_HOSTS:
        raise RestoreError("BLOCKCHAIN_RPC_URL is not a local blockchain.")
    if not client.is_connected():
        raise RestoreError(
            f"No blockchain at {cfg.BLOCKCHAIN_RPC_URL}. Start it with "
            "`npm --prefix contracts run node`."
        )
    if client.w3.eth.chain_id != LOCAL_CHAIN_ID:
        raise RestoreError(f"Expected local chain ID {LOCAL_CHAIN_ID}.")
    if not client.w3.eth.get_code(client.contract_address):
        raise RestoreError(
            "The contract is not deployed. Run `npm --prefix contracts run deploy:local` first."
        )
    with socket.socket() as probe:
        probe.settimeout(1)
        if probe.connect_ex((cfg.HOST, cfg.PORT)) == 0:
            raise RestoreError(
                f"The Server is running on port {cfg.PORT}. Stop it first, otherwise restored "
                "records would appear twice in the audit trail."
            )


async def _run() -> int:
    cfg = get_settings()
    configure_logging(cfg)
    try:
        relayer = BlockchainRelayer(app_settings=cfg)
        _assert_safe_to_run(cfg, relayer)
        async with AsyncSessionLocal() as db:
            changes = await restore_chain(
                db,
                relayer,
                BlockchainEventIndexer(client=relayer.contract_client, app_settings=cfg),
            )
            unsigned = await count_unsigned_findings(db, relayer)
    except (RestoreError, AppError) as exc:
        print(f"[restore] Stopped: {getattr(exc, 'detail', None) or exc}")
        return 1
    finally:
        await dispose_engine()

    for change in changes:
        print(f"[restore] {change}")
    print(
        f"[restore] Done: {len(changes)} item(s) restored; blockchain and database match."
        if changes
        else "[restore] Nothing to restore; blockchain and database already match."
    )
    if unsigned:
        print(
            f"[restore] Skipped {unsigned} audit finding(s): only the Auditor's wallet can sign "
            "them. They remain in the database and the app."
        )
    if changes:
        print(
            "[restore] Next: in MetaMask, use Settings > Developer tools > Delete activity and "
            "nonce data for the Contractor and Auditor accounts, or new transactions never confirm."
        )
    return 0


def main() -> None:
    sys.exit(asyncio.run(_run()))


if __name__ == "__main__":
    main()
