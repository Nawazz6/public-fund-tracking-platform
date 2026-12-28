from datetime import date
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.blockchain.relayer import RelayReceipt
from app.models.ai_flag import AIFlag
from app.models.audit_finding import AuditFinding
from app.models.enums import FundReleaseStatus, ProjectStatus
from app.models.fund_release import FundRelease
from app.models.milestone import Milestone
from app.models.project import Project
from app.scripts.restore_chain import RestoreError, count_unsigned_findings, restore_chain
from tests.test_fund_releases import CONTRACTOR_WALLET, _seed_fund_release_fixture


class FakeChain:
    """In-memory contract with the same accounting as PublicFundTracker."""

    def __init__(self) -> None:
        self.records: dict[int, list] = {}
        self.milestones: dict[tuple[int, int], int] = {}
        self.disbursed: dict[tuple[int, int], int] = {}
        self.flags: dict[int, tuple[int, int, str]] = {}
        self.block = 1
        view = lambda read: lambda *args: SimpleNamespace(call=lambda: read(*args))  # noqa: E731
        functions = SimpleNamespace(
            projects=view(lambda pid: tuple(self.records.get(pid, [0, 0, 0, False, False]))),
            milestoneExists=view(lambda pid, mid: (pid, mid) in self.milestones),
            recordedFindings=view(lambda finding_id: finding_id == 5),
            recordedFlags=view(lambda flag_id: flag_id in self.flags),
            milestoneDisbursed=view(lambda pid, mid: self.disbursed.get((pid, mid), 0)),
        )
        self.contract_client = SimpleNamespace(contract=SimpleNamespace(functions=functions))

    def _mined(self) -> RelayReceipt:
        self.block += 1
        return RelayReceipt(tx_hash="0x00", block_number=self.block, gas_used=1, status=1)

    async def create_project(self, *, project_id, total_budget, name):
        assert project_id not in self.records
        self.records[project_id] = [total_budget, 0, 0, False, True]
        return self._mined()

    async def allocate_budget(self, *, project_id, amount):
        self.records[project_id][1] += amount
        return self._mined()

    async def define_milestone(self, *, project_id, milestone_id, budget_portion, due_date_iso):
        assert date.fromisoformat(due_date_iso)
        self.milestones[(project_id, milestone_id)] = budget_portion
        return self._mined()

    async def approve_fund_release(self, *, project_id, milestone_id, approved_amount):
        key = (project_id, milestone_id)
        self.disbursed[key] = self.disbursed.get(key, 0) + approved_amount
        return self._mined()

    async def record_ai_anomaly(self, *, project_id, flag_id, risk_score, anomaly_type):
        assert flag_id not in self.flags
        self.flags[flag_id] = (project_id, risk_score, anomaly_type)
        return self._mined()

    async def complete_project(self, *, project_id):
        self.records[project_id][3] = True
        return self._mined()


def _release(project: Project, milestone: Milestone, contractor_id, index: int, status: str):
    approved = status == FundReleaseStatus.APPROVED.value
    return FundRelease(
        on_chain_id=9000 + index,
        project_id=project.id,
        milestone_id=milestone.id,
        contractor_id=contractor_id,
        contractor_wallet=CONTRACTOR_WALLET,
        requested_amount=Decimal("1000.50"),
        approved_amount=Decimal("1000.50") if approved else Decimal(0),
        status=status,
    )


@pytest.fixture
def indexer() -> AsyncMock:
    return AsyncMock()


async def test_restores_an_empty_chain_once(db_session: AsyncSession, indexer: AsyncMock) -> None:
    actors, project, m1, m2 = await _seed_fund_release_fixture(db_session)
    contractor_id = actors["contractor"][0].id
    approved, rejected = FundReleaseStatus.APPROVED.value, FundReleaseStatus.REJECTED.value
    db_session.add_all(
        [
            _release(project, m1, contractor_id, 1, approved),
            _release(project, m1, contractor_id, 2, approved),
            _release(project, m2, contractor_id, 3, rejected),
            AIFlag(
                on_chain_id=77,
                project_id=project.id,
                trigger_event_type="FundReleaseApproved",
                risk_score=81,
                anomaly_types=["AI-CAP-04", "AI-CAP-01"],
                contributing_factors=[],
            ),
        ]
    )
    project.status = ProjectStatus.COMPLETED.value
    await db_session.commit()
    chain = FakeChain()

    changes = await restore_chain(db_session, chain, indexer)

    assert len(changes) == 7  # project, budget, 2 milestones, approved total, flag, completion
    assert chain.records == {401: [100_000_000, 70_000_000, 0, True, True]}
    assert chain.milestones == {(401, 4001): 40_000_000, (401, 4002): 30_000_000}
    assert chain.disbursed == {(401, 4001): 200_100}
    assert chain.flags == {77: (401, 81, "AI-CAP-04")}
    # Pending real events are indexed first, then replayed blocks are skipped
    indexer.sync_once.assert_awaited_once()
    indexer.set_last_indexed_block.assert_awaited_once_with(db_session, chain.block)

    assert await restore_chain(db_session, chain, indexer) == []
    indexer.set_last_indexed_block.assert_awaited_once()


async def test_resumes_a_partly_restored_chain(
    db_session: AsyncSession, indexer: AsyncMock
) -> None:
    await _seed_fund_release_fixture(db_session)
    chain = FakeChain()
    chain.records[401] = [100_000_000, 50_000_000, 0, False, True]

    changes = await restore_chain(db_session, chain, indexer)

    assert changes[0] == "PRJ-FUND-401: allocate INR 200,000.00"
    assert chain.records[401][1] == 70_000_000


@pytest.mark.parametrize(
    "record",
    [
        [999, 0, 0, False, True],  # different project under the same ID
        [100_000_000, 80_000_000, 0, False, True],  # chain ahead of the database
        [100_000_000, 70_000_000, 0, True, True],  # completed only on the chain
    ],
)
async def test_conflicting_histories_are_refused_without_writing(
    db_session: AsyncSession, indexer: AsyncMock, record: list
) -> None:
    await _seed_fund_release_fixture(db_session)
    chain = FakeChain()
    chain.records[401] = list(record)

    with pytest.raises(RestoreError):
        await restore_chain(db_session, chain, indexer)

    assert chain.records[401] == record
    assert chain.block == 1
    indexer.set_last_indexed_block.assert_not_awaited()


async def test_failure_part_way_still_skips_the_replayed_blocks(
    db_session: AsyncSession, indexer: AsyncMock
) -> None:
    await _seed_fund_release_fixture(db_session)
    chain = FakeChain()
    chain.define_milestone = AsyncMock(side_effect=RuntimeError("node stopped"))

    with pytest.raises(RuntimeError):
        await restore_chain(db_session, chain, indexer)

    indexer.set_last_indexed_block.assert_awaited_once_with(db_session, 3)


async def test_findings_only_the_auditor_can_sign_are_counted(db_session: AsyncSession) -> None:
    actors, project, *_ = await _seed_fund_release_fixture(db_session)
    db_session.add_all(
        AuditFinding(
            on_chain_id=number,
            project_id=project.id,
            auditor_id=actors["auditor"][0].id,
            auditor_wallet=CONTRACTOR_WALLET,
            outcome="Reviewed — No Action Required",
            report_narrative="Checked.",
            report_ipfs_cid="cid",
            tx_hash="0x00",
        )
        for number in (5, 6)
    )
    await db_session.commit()
    assert await count_unsigned_findings(db_session, FakeChain()) == 1
