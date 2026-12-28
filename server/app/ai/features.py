"""Risk features for one project (TRD §16.2, Implementation Plan §25.1 B).

`load_snapshot` reads PostgreSQL; `compute_features` is pure. The synthetic data generator in
`ml/` builds the same snapshots, so training and live scoring always use identical formulas.
"""

import statistics
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.document import Document
from app.models.enums import DocumentEntityType, FundReleaseStatus, MilestoneStatus
from app.models.fund_release import FundRelease
from app.models.milestone import Milestone
from app.models.progress import ProjectProgress
from app.models.project import Project

RECENT_WINDOW_DAYS = 30
# Pace is meaningless in a project's first days: never extrapolate from less than 10% elapsed.
MIN_ELAPSED_FRACTION = 0.10
DUPLICATE_WINDOW_DAYS = 14
DUPLICATE_AMOUNT_TOLERANCE = 0.05
MIN_REQUESTS_FOR_BASELINE = 4


@dataclass(frozen=True, slots=True)
class MilestoneSnapshot:
    name: str
    budget: float
    disbursed: float
    progress_pct: float
    status: str
    due_at: datetime
    last_activity_at: datetime


@dataclass(frozen=True, slots=True)
class ReleaseSnapshot:
    """A fund request that still counts; rejected requests are never loaded."""

    release_id: uuid.UUID
    label: str
    contractor_id: uuid.UUID
    amount: float
    created_at: datetime
    evidence_cids: frozenset[str] = frozenset()


@dataclass(frozen=True, slots=True)
class ProjectSnapshot:
    total_budget: float
    start_at: datetime
    end_at: datetime
    as_of: datetime
    milestones: list[MilestoneSnapshot] = field(default_factory=list)
    releases: list[ReleaseSnapshot] = field(default_factory=list)
    # Requests on other projects that share a contractor or an evidence file with this one
    related_releases: list[ReleaseSnapshot] = field(default_factory=list)


@dataclass(frozen=True, slots=True)
class DuplicateMatch:
    similarity: float
    shared_file: bool
    first: str
    second: str


@dataclass(frozen=True, slots=True)
class ProjectFeatures:
    financial_utilization_pct: float
    physical_progress_pct: float
    util_vs_progress_gap: float
    projected_spend_pct: float
    milestone_overdue_count: int
    days_overdue: int
    days_since_last_progress: int
    invoice_similarity_score: float
    recent_request_count: int
    recent_request_pct: float
    spending_pace_ratio: float
    claim_size_ratio: float
    # Explanation details, not model inputs
    gap_milestone: MilestoneSnapshot | None = None
    overdue_milestone: str | None = None
    duplicate: DuplicateMatch | None = None


MODEL_FEATURES: tuple[str, ...] = (
    "financial_utilization_pct",
    "physical_progress_pct",
    "util_vs_progress_gap",
    "projected_spend_pct",
    "milestone_overdue_count",
    "days_overdue",
    "days_since_last_progress",
    "invoice_similarity_score",
    "recent_request_count",
    "recent_request_pct",
    "spending_pace_ratio",
    "claim_size_ratio",
)


def model_vector(features: ProjectFeatures) -> list[float]:
    return [float(getattr(features, name)) for name in MODEL_FEATURES]


def _pct(part: float, whole: float) -> float:
    return part / whole * 100 if whole > 0 else 0.0


def _similarity(a: ReleaseSnapshot, b: ReleaseSnapshot) -> tuple[float, bool]:
    """Score two requests from 0 to 1 on evidence file, contractor, amount and date."""
    if a.evidence_cids & b.evidence_cids:
        return 1.0, True
    if a.contractor_id != b.contractor_id:
        return 0.0, False
    larger = max(a.amount, b.amount)
    difference = abs(a.amount - b.amount) / larger if larger > 0 else 0.0
    amount_match = max(0.0, 1 - difference / DUPLICATE_AMOUNT_TOLERANCE)
    days_apart = abs((a.created_at - b.created_at).total_seconds()) / 86_400
    date_match = max(0.0, 1 - days_apart / DUPLICATE_WINDOW_DAYS)
    # Without a shared file the evidence is circumstantial, so it never reaches 1.0
    return 0.95 * amount_match * (0.6 + 0.4 * date_match) if date_match > 0 else 0.0, False


def _find_duplicate(snapshot: ProjectSnapshot) -> DuplicateMatch | None:
    best: DuplicateMatch | None = None
    for index, release in enumerate(snapshot.releases):
        for other in [*snapshot.releases[index + 1 :], *snapshot.related_releases]:
            similarity, shared_file = _similarity(release, other)
            if similarity > (best.similarity if best else 0.0):
                first, second = sorted((release, other), key=lambda item: item.created_at)
                best = DuplicateMatch(similarity, shared_file, first.label, second.label)
    return best


def compute_features(snapshot: ProjectSnapshot) -> ProjectFeatures:
    """Derive every rule and model input from a snapshot (pure, no I/O)."""
    now = snapshot.as_of
    milestones = snapshot.milestones
    completed = MilestoneStatus.COMPLETED.value

    # An Officer who marks a milestone Completed has certified it, whatever was logged before.
    progress = [100.0 if m.status == completed else m.progress_pct for m in milestones]
    physical = sum(progress) / len(progress) if progress else 0.0
    utilization = _pct(sum(m.disbursed for m in milestones), snapshot.total_budget)

    # A small overpaid milestone disappears in project totals, so each one is compared too.
    gap, gap_milestone = utilization - physical, None
    for milestone, done in zip(milestones, progress, strict=True):
        milestone_gap = _pct(milestone.disbursed, milestone.budget) - done
        if milestone_gap > gap:
            gap, gap_milestone = milestone_gap, milestone

    duration = max((snapshot.end_at - snapshot.start_at).total_seconds() / 86_400, 1.0)
    elapsed = (now - snapshot.start_at).total_seconds() / 86_400 / duration
    projected = utilization / min(max(elapsed, MIN_ELAPSED_FRACTION), 1.0)

    # Overdue status is decided by the deadline scheduler, never here (FRD-AI-003).
    overdue = [m for m in milestones if m.status == MilestoneStatus.MISSED_OVERDUE.value]
    longest_overdue = min(overdue, key=lambda m: m.due_at, default=None)
    days_overdue = max((now - longest_overdue.due_at).days, 0) if longest_overdue else 0

    days_idle = 0
    if any(m.status != completed for m in milestones):
        last_activity = max([snapshot.start_at, *(m.last_activity_at for m in milestones)])
        days_idle = max((now - last_activity).days, 0)

    window_start = now - timedelta(days=RECENT_WINDOW_DAYS)
    recent = [r for r in snapshot.releases if r.created_at >= window_start]
    recent_pct = _pct(sum(r.amount for r in recent), snapshot.total_budget)
    even_pace_pct = min(RECENT_WINDOW_DAYS / duration, 1.0) * 100

    amounts = [r.amount for r in snapshot.releases]
    claim_ratio = (
        max(amounts) / statistics.median(amounts)
        if len(amounts) >= MIN_REQUESTS_FOR_BASELINE
        else 1.0
    )
    duplicate = _find_duplicate(snapshot)

    return ProjectFeatures(
        financial_utilization_pct=round(utilization, 2),
        physical_progress_pct=round(physical, 2),
        util_vs_progress_gap=round(gap, 2),
        projected_spend_pct=round(projected, 2),
        milestone_overdue_count=len(overdue),
        days_overdue=days_overdue,
        days_since_last_progress=days_idle,
        invoice_similarity_score=round(duplicate.similarity, 3) if duplicate else 0.0,
        recent_request_count=len(recent),
        recent_request_pct=round(recent_pct, 2),
        spending_pace_ratio=round(recent_pct / even_pace_pct, 2),
        claim_size_ratio=round(claim_ratio, 2),
        gap_milestone=gap_milestone,
        overdue_milestone=longest_overdue.name if longest_overdue else None,
        duplicate=duplicate,
    )


async def _load_releases(
    db: AsyncSession, *conditions, current_project_id: uuid.UUID
) -> list[ReleaseSnapshot]:
    rows = (
        await db.execute(
            select(FundRelease, Milestone.name, Project.currency, Project.project_code)
            .join(Milestone, Milestone.id == FundRelease.milestone_id)
            .join(Project, Project.id == FundRelease.project_id)
            .where(FundRelease.status != FundReleaseStatus.REJECTED.value, *conditions)
            .order_by(FundRelease.created_at)
        )
    ).all()
    cids: dict[uuid.UUID, set[str]] = {}
    for release_id, cid in (
        await db.execute(
            select(Document.entity_id, Document.ipfs_cid).where(
                Document.entity_type == DocumentEntityType.FUND_RELEASE_EVIDENCE.value,
                Document.entity_id.in_([row[0].id for row in rows]),
            )
        )
    ).all():
        cids.setdefault(release_id, set()).add(cid)

    return [
        ReleaseSnapshot(
            release_id=release.id,
            label=(
                f"{currency} {release.requested_amount:,.2f} for '{milestone_name}' "
                f"on {release.created_at:%d %b %Y}"
                + ("" if release.project_id == current_project_id else f" ({project_code})")
            ),
            contractor_id=release.contractor_id,
            amount=float(release.requested_amount),
            created_at=release.created_at,
            evidence_cids=frozenset(cids.get(release.id, ())),
        )
        for release, milestone_name, currency, project_code in rows
    ]


async def load_snapshot(db: AsyncSession, project: Project) -> ProjectSnapshot:
    """Read everything the detectors need for one project from PostgreSQL."""
    # The database clock also drives the deadline scheduler, so both agree on "today".
    now: datetime = (await db.execute(select(func.now()))).scalar_one()

    def at_midnight(day) -> datetime:
        return datetime.combine(day, datetime.min.time(), tzinfo=now.tzinfo)

    milestones = (
        await db.execute(
            select(Milestone)
            .where(Milestone.project_id == project.id)
            .order_by(Milestone.created_at)
        )
    ).scalars().all()
    progress = {
        row.milestone_id: row
        for row in (
            await db.execute(
                select(
                    ProjectProgress.milestone_id,
                    func.max(ProjectProgress.progress_percentage).label("pct"),
                    func.max(ProjectProgress.created_at).label("last_at"),
                )
                .where(ProjectProgress.project_id == project.id)
                .group_by(ProjectProgress.milestone_id)
            )
        ).all()
    }
    approved = dict(
        (
            await db.execute(
                select(FundRelease.milestone_id, func.sum(FundRelease.approved_amount))
                .where(
                    FundRelease.project_id == project.id,
                    FundRelease.status == FundReleaseStatus.APPROVED.value,
                )
                .group_by(FundRelease.milestone_id)
            )
        ).all()
    )

    releases = await _load_releases(
        db, FundRelease.project_id == project.id, current_project_id=project.id
    )
    related: list[ReleaseSnapshot] = []
    if releases:
        own_cids = {cid for release in releases for cid in release.evidence_cids}
        same_file = select(Document.entity_id).where(
            Document.entity_type == DocumentEntityType.FUND_RELEASE_EVIDENCE.value,
            Document.ipfs_cid.in_(own_cids),
        )
        related = await _load_releases(
            db,
            FundRelease.project_id != project.id,
            or_(
                FundRelease.contractor_id.in_({r.contractor_id for r in releases}),
                FundRelease.id.in_(same_file),
            ),
            current_project_id=project.id,
        )

    return ProjectSnapshot(
        total_budget=float(project.total_budget),
        start_at=at_midnight(project.start_date),
        end_at=at_midnight(project.expected_end_date),
        as_of=now,
        milestones=[
            MilestoneSnapshot(
                name=m.name,
                budget=float(m.budget_portion),
                disbursed=float(approved.get(m.id, Decimal(0))),
                progress_pct=float(progress[m.id].pct) if m.id in progress else 0.0,
                status=m.status,
                due_at=at_midnight(m.due_date),
                last_activity_at=max(
                    stamp
                    for stamp in (
                        m.created_at,
                        m.completed_at,
                        progress[m.id].last_at if m.id in progress else None,
                    )
                    if stamp is not None
                ),
            )
            for m in milestones
        ],
        releases=releases,
        related_releases=related,
    )


async def build_features(db: AsyncSession, project: Project) -> ProjectFeatures:
    return compute_features(await load_snapshot(db, project))
