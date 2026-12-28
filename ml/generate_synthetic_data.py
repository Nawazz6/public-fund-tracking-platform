"""Generate made-up public-fund projects for training and testing the risk model.

Each project is simulated as milestones, progress updates and fund requests, then converted
with the Server's own feature code (`server/app/ai/features.py`), so training inputs match
live ones exactly. Nothing here comes from a real project.

Run from the repository root: server\\.venv\\Scripts\\python.exe ml\\generate_synthetic_data.py
"""

import argparse
import csv
import random
import sys
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

ML_ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ML_ROOT.parent / "server"))

from app.ai.features import (  # noqa: E402
    MODEL_FEATURES,
    MilestoneSnapshot,
    ProjectFeatures,
    ProjectSnapshot,
    ReleaseSnapshot,
    compute_features,
    model_vector,
)
from app.models.enums import MilestoneStatus  # noqa: E402

DATASET_PATH = ML_ROOT / "data" / "synthetic_projects.csv"
DEFAULT_ROWS = 4000
DEFAULT_SEED = 42
ANOMALY_SHARE = 0.15
ANOMALIES = ("progress_mismatch", "budget_overrun", "delay", "duplicate_invoice", "spending_burst")


def _simulate(rng: random.Random, scenario: str) -> ProjectSnapshot:
    start = datetime(2025, 1, 1, tzinfo=UTC) + timedelta(days=rng.randint(0, 365))
    duration = min(max(rng.lognormvariate(5.3, 0.9), 7), 1100)
    end = start + timedelta(days=duration)
    budget = round(rng.lognormvariate(15, 1.3), 2)
    # Early on, a slow project still looks healthy, so a delay is only labelled once visible.
    lowest = {"delay": 0.5, "budget_overrun": 0.1, "spending_burst": 0.1}.get(scenario, 0.03)
    highest = 0.6 if scenario == "budget_overrun" else 1.05
    now = start + timedelta(days=duration * rng.uniform(lowest, highest))

    count = min(max(int(rng.gauss(4, 2)), 1), 9)
    shares = [rng.uniform(0.5, 1.5) for _ in range(count)]
    planned = budget * rng.uniform(0.2 if count == 1 else 0.6, 1.0)
    contractor = uuid.UUID(int=rng.getrandbits(128))

    # Honest projects also run a little late, pay small advances and skip some updates.
    slowdown = rng.uniform(0.9, 1.1)
    if scenario == "delay":
        slowdown = rng.uniform(1.5, 3.0)
    update_gap = rng.uniform(5, 25) if rng.random() < 0.9 else rng.uniform(25, 50)
    if scenario == "delay" and rng.random() < 0.5:
        update_gap = rng.uniform(60, 160)

    milestones: list[MilestoneSnapshot] = []
    releases: list[ReleaseSnapshot] = []

    def request(name: str, amount: float, at: datetime, cid: str | None = None) -> None:
        releases.append(
            ReleaseSnapshot(
                release_id=uuid.UUID(int=rng.getrandbits(128)),
                label=name,
                contractor_id=contractor,
                amount=round(amount, 2),
                created_at=at,
                evidence_cids=frozenset({cid or f"cid-{rng.getrandbits(64):x}"}),
            )
        )

    begin = start
    for index, share in enumerate(shares):
        portion = planned * share / sum(shares)
        due = start + timedelta(days=duration * (index + 1) / count)
        planned_days = max((due - begin).total_seconds() / 86_400, 1)
        actual_days = planned_days * slowdown * rng.uniform(0.85, 1.08)
        true_progress = min(max((now - begin).total_seconds() / 86_400 / actual_days, 0), 1)
        name = f"Milestone {index + 1}"
        started = now > begin

        if started and true_progress >= 1:
            done_at = min(begin + timedelta(days=actual_days), now)
            status, progress, last_activity = MilestoneStatus.COMPLETED.value, 100.0, done_at
        else:
            status = (
                MilestoneStatus.MISSED_OVERDUE.value
                if now.date() > due.date()
                else MilestoneStatus.ACTIVE.value
            )
            idle = min(rng.uniform(0, update_gap), max((now - begin).total_seconds() / 86_400, 0))
            last_activity = now - timedelta(days=idle) if started else start
            seen = max((last_activity - begin).total_seconds() / 86_400 / actual_days, 0)
            progress = float(round(min(seen, true_progress) * 100)) if started else 0.0

        # Payments normally follow the recorded work, with an occasional small advance.
        disbursed = 0.0
        if started:
            earned = progress / 100
            advance = rng.uniform(0.05, 0.2) if rng.random() < 0.3 else 0.0
            target = min(max(earned * rng.uniform(0.7, 1.0), advance), 1.0)
            overpaid = scenario == "budget_overrun" or (
                scenario == "progress_mismatch" and (index == 0 or rng.random() < 0.5)
            )
            if overpaid:
                target = min(earned + rng.uniform(0.3, 0.9), 1.0)
                if scenario == "progress_mismatch" and status == MilestoneStatus.COMPLETED.value:
                    status, progress = MilestoneStatus.ACTIVE.value, rng.uniform(5, 55)
                    target = min(progress / 100 + rng.uniform(0.3, 0.9), 1.0)
            if target > 0.03:
                parts = rng.randint(1, 3)
                span = max((min(now, begin + timedelta(days=actual_days)) - begin).days, 0)
                splits = [1.0] * parts if rng.random() < 0.3 else [
                    rng.uniform(0.5, 1.5) for _ in range(parts)
                ]
                for part, split in enumerate(splits):
                    amount = portion * target * split / sum(splits)
                    at = begin + timedelta(days=span * (part + 1) / parts * rng.uniform(0.8, 1.0))
                    request(name, amount, min(at, now))
                    disbursed += amount

        milestones.append(
            MilestoneSnapshot(
                name=name,
                budget=portion,
                disbursed=disbursed,
                progress_pct=progress,
                status=status,
                due_at=due,
                last_activity_at=max(last_activity, start),
            )
        )
        begin = due

    if scenario == "budget_overrun":
        # Later milestones are drawn down early, far ahead of the calendar.
        for index, milestone in enumerate(milestones):
            if milestone.disbursed == 0 and rng.random() < 0.6:
                amount = milestone.budget * rng.uniform(0.5, 1.0)
                request(milestone.name, amount, now - timedelta(days=rng.uniform(0, 40)))
                milestones[index] = MilestoneSnapshot(
                    name=milestone.name,
                    budget=milestone.budget,
                    disbursed=amount,
                    progress_pct=milestone.progress_pct,
                    status=milestone.status,
                    due_at=milestone.due_at,
                    last_activity_at=milestone.last_activity_at,
                )
    elif scenario == "duplicate_invoice":
        if not releases:
            request("Milestone 1", planned * 0.1, now - timedelta(days=5))
        original = rng.choice(releases)
        reuse_file = rng.random() < 0.6
        request(
            original.label,
            original.amount * (rng.uniform(0.7, 1.0) if reuse_file else rng.uniform(0.99, 1.0)),
            min(original.created_at + timedelta(days=rng.uniform(0, 10)), now),
            next(iter(original.evidence_cids)) if reuse_file else None,
        )
    elif scenario == "spending_burst":
        for _ in range(rng.randint(4, 9)):
            request(
                "Milestone 1",
                budget * rng.uniform(0.03, 0.15),
                now - timedelta(days=rng.uniform(0, 25)),
            )

    return ProjectSnapshot(
        total_budget=budget,
        start_at=start,
        end_at=end,
        as_of=now,
        milestones=milestones,
        releases=releases,
    )


def generate(
    rows: int = DEFAULT_ROWS, seed: int = DEFAULT_SEED
) -> list[tuple[str, ProjectFeatures]]:
    """Return (scenario, features) pairs; `normal` rows are the honest projects."""
    rng = random.Random(seed)
    result = []
    for _ in range(rows):
        scenario = rng.choice(ANOMALIES) if rng.random() < ANOMALY_SHARE else "normal"
        result.append((scenario, compute_features(_simulate(rng, scenario))))
    return result


def write_csv(data: list[tuple[str, ProjectFeatures]], path: Path = DATASET_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow([*MODEL_FEATURES, "scenario", "is_anomaly"])
        for scenario, features in data:
            writer.writerow([*model_vector(features), scenario, int(scenario != "normal")])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--rows", type=int, default=DEFAULT_ROWS)
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED)
    args = parser.parse_args()
    data = generate(args.rows, args.seed)
    write_csv(data)
    anomalies = sum(scenario != "normal" for scenario, _ in data)
    print(f"Wrote {len(data)} projects ({anomalies} anomalous) to {DATASET_PATH}")


if __name__ == "__main__":
    main()
