"""Detection rules, score blending and explanations (TRD §16.1, §16.3, §16.5).

All tunable numbers live here. Calibration results are recorded in `ml/README.md`.
"""

from dataclasses import asdict, dataclass

from app.ai.features import RECENT_WINDOW_DAYS, ProjectFeatures

MISMATCH = "AI-CAP-01"
OVERRUN = "AI-CAP-02"
DELAY = "AI-CAP-03"
DUPLICATE = "AI-CAP-04"
SPENDING = "AI-CAP-05"

CAPABILITY_NAMES = {
    MISMATCH: "Financial-Physical Mismatch",
    OVERRUN: "Budget Overrun Risk",
    DELAY: "Project Delay Risk",
    DUPLICATE: "Possible Duplicate Invoice",
    SPENDING: "Unusual Spending Pattern",
}

# A signal below MEDIUM is shown to the Auditor but is not a problem type of its own
MEDIUM_FROM = 40
HIGH_FROM = 70

MISMATCH_TOLERANCE = 15.0
OVERRUN_PROJECTION_PCT = 125.0
OVERRUN_MIN_UTILIZATION = 10.0
OVERRUN_WORK_MARGIN = 5.0
IDLE_DAYS = 30
DUPLICATE_SIMILARITY = 0.85
FREQUENT_REQUESTS = 5
FAST_PACE_RATIO = 3.0
FAST_PACE_MIN_PCT = 40.0
LARGE_CLAIM_RATIO = 4.0
SPENDING_CAP = 75.0
MODEL_UNUSUAL = 60
MODEL_VERY_UNUSUAL = 70

# The strongest signal leads and every other one adds a little: a plain average would let four
# clean checks hide one serious problem.
SECONDARY_WEIGHT = 0.15
# At most 20 points come from the model, so it can never raise a flag without a rule.
MODEL_WEIGHT = 0.20


@dataclass(frozen=True, slots=True)
class Factor:
    """One explanation shown to the Auditor (TRD §16.5 structure)."""

    capability: str
    name: str
    severity: str
    metric_observed: str
    narrative: str


@dataclass(frozen=True, slots=True)
class Signal:
    capability: str
    score: float
    metric: str
    narrative: str


@dataclass(frozen=True, slots=True)
class ModelReading:
    """Isolation Forest result: 0 is typical, 100 is as unusual as the training extremes."""

    score: float
    unusual: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class RiskAssessment:
    risk_score: int
    rule_score: float
    model_score: float | None
    anomaly_types: list[str]
    factors: list[Factor]

    def factors_json(self) -> list[dict[str, str]]:
        return [asdict(factor) for factor in self.factors]


def _plural(count: int, word: str) -> str:
    return f"{count} {word}{'' if count == 1 else 's'}"


def _mismatch(f: ProjectFeatures) -> Signal | None:
    gap = f.util_vs_progress_gap
    if gap <= MISMATCH_TOLERANCE:
        return None
    if f.gap_milestone is not None:
        m = f.gap_milestone
        paid = m.disbursed / m.budget * 100
        metric = f"Milestone '{m.name}': {paid:.0f}% paid, {paid - gap:.0f}% complete"
        subject = f"Payments for milestone '{m.name}' are"
    else:
        metric = (
            f"Financial: {f.financial_utilization_pct:.0f}%, "
            f"Physical: {f.physical_progress_pct:.0f}%"
        )
        subject = "Financial utilization is"
    return Signal(
        MISMATCH,
        min(MEDIUM_FROM + (gap - MISMATCH_TOLERANCE) * 1.2, 100),
        metric,
        f"{subject} {gap:.0f} percentage points ahead of physical progress; "
        f"the tolerance is {MISMATCH_TOLERANCE:.0f}.",
    )


def _overrun(f: ProjectFeatures) -> Signal | None:
    # Fast spending matched by fast work means the project is early, not over budget.
    ahead_of_work = (
        f.financial_utilization_pct > f.physical_progress_pct + OVERRUN_WORK_MARGIN
    )
    if (
        f.projected_spend_pct <= OVERRUN_PROJECTION_PCT
        or f.financial_utilization_pct < OVERRUN_MIN_UTILIZATION
        or not ahead_of_work
    ):
        return None
    return Signal(
        OVERRUN,
        min(MEDIUM_FROM + (f.projected_spend_pct - OVERRUN_PROJECTION_PCT) * 0.4, 90),
        f"Projected spending: {f.projected_spend_pct:.0f}% of the budget",
        "At the current rate, spending would pass the total budget before the planned end "
        "date, and it is also ahead of the completed work.",
    )


def _delay(f: ProjectFeatures) -> Signal | None:
    score, metrics, reasons = 0.0, [], []
    if f.milestone_overdue_count > 0:
        score = min(20 + 1.5 * f.days_overdue + 10 * (f.milestone_overdue_count - 1), 90)
        metrics.append(
            f"{_plural(f.milestone_overdue_count, 'overdue milestone')}, "
            f"up to {_plural(f.days_overdue, 'day')} late"
        )
        reasons.append(f"Milestone '{f.overdue_milestone}' is past its due date.")
    if f.days_since_last_progress > IDLE_DAYS:
        score = max(score, min(30 + (f.days_since_last_progress - IDLE_DAYS) * 0.5, 80))
        metrics.append(f"{f.days_since_last_progress} days without a progress update")
        reasons.append("Work is unfinished, but no recent progress has been recorded.")
    if not reasons:
        return None
    return Signal(DELAY, score, "; ".join(metrics), " ".join(reasons))


def _duplicate(f: ProjectFeatures) -> Signal | None:
    match = f.duplicate
    if match is None or match.similarity < DUPLICATE_SIMILARITY:
        return None
    if match.shared_file:
        score, metric = 90.0, "Identical evidence file"
        narrative = (
            f"The same evidence file supports two fund requests: {match.first}, "
            f"and {match.second}."
        )
    else:
        # Equal instalments days apart are normal; only a near-identical, near-same-day pair
        # is strong enough to lead to a flag.
        score = 45 + (match.similarity - DUPLICATE_SIMILARITY) * 350
        metric = f"Similarity: {match.similarity * 100:.0f}%"
        narrative = (
            "Two fund requests from the same contractor have nearly the same amount and "
            f"date: {match.first}, and {match.second}."
        )
    return Signal(DUPLICATE, score, metric, narrative)


def _spending(f: ProjectFeatures) -> Signal | None:
    candidates: list[tuple[float, str, str]] = []
    if f.recent_request_count >= FREQUENT_REQUESTS:
        candidates.append(
            (
                45 + 10 * (f.recent_request_count - FREQUENT_REQUESTS),
                f"{f.recent_request_count} fund requests in {RECENT_WINDOW_DAYS} days",
                "Fund requests are arriving unusually often.",
            )
        )
    if f.spending_pace_ratio >= FAST_PACE_RATIO and f.recent_request_pct >= FAST_PACE_MIN_PCT:
        candidates.append(
            (
                45 + 10 * (f.spending_pace_ratio - FAST_PACE_RATIO),
                f"{f.recent_request_pct:.0f}% of the budget requested in "
                f"{RECENT_WINDOW_DAYS} days",
                f"That is {f.spending_pace_ratio:.1f} times an even pace for this project.",
            )
        )
    if f.claim_size_ratio >= LARGE_CLAIM_RATIO:
        candidates.append(
            (
                # Milestones differ in size, so this only supports other signals.
                min(45 + 2 * (f.claim_size_ratio - LARGE_CLAIM_RATIO), 55),
                f"Largest request is {f.claim_size_ratio:.1f} times the usual amount",
                "One fund request is far larger than this project's other requests.",
            )
        )
    if not candidates:
        return None
    return Signal(
        SPENDING,
        min(max(score for score, _, _ in candidates), SPENDING_CAP),
        "; ".join(metric for _, metric, _ in candidates),
        " ".join(narrative for _, _, narrative in candidates),
    )


def evaluate_rules(features: ProjectFeatures) -> list[Signal]:
    """Return every signal that fired, strongest first."""
    fired = [
        signal
        for rule in (_mismatch, _overrun, _delay, _duplicate, _spending)
        if (signal := rule(features)) is not None
    ]
    return sorted(fired, key=lambda signal: signal.score, reverse=True)


def combine_rule_scores(scores: list[float]) -> float:
    if not scores:
        return 0.0
    strongest = max(scores)
    return min(strongest + SECONDARY_WEIGHT * (sum(scores) - strongest), 100.0)


def blend(rule_score: float, model_score: float | None) -> int:
    """Combine both parts into the 0-100 score; rules stand alone when no model is loaded."""
    if model_score is None:
        return round(rule_score)
    return round((1 - MODEL_WEIGHT) * rule_score + MODEL_WEIGHT * model_score)


def _severity(score: float) -> str:
    if score >= HIGH_FROM:
        return "HIGH"
    return "MEDIUM" if score >= MEDIUM_FROM else "LOW"


def assess(features: ProjectFeatures, reading: ModelReading | None) -> RiskAssessment:
    """Score one project and explain the result."""
    signals = evaluate_rules(features)
    rule_score = combine_rule_scores([signal.score for signal in signals])
    anomaly_types = [s.capability for s in signals if s.score >= MEDIUM_FROM]

    explained = [(s.capability, s.score, s.metric, s.narrative) for s in signals]
    if reading is not None and reading.score >= MODEL_UNUSUAL:
        metric = f"Model score: {reading.score:.0f}/100"
        narrative = "The trained model finds this project's overall pattern unusual."
        if reading.unusual:
            narrative += f" Furthest from typical: {', '.join(reading.unusual)}."
        spending = next((e for e in explained if e[0] == SPENDING), None)
        if spending is not None:
            explained.remove(spending)
            metric = f"{spending[2]}; {metric}"
            narrative = f"{spending[3]} {narrative}"
        explained.append(
            (SPENDING, max(reading.score, spending[1] if spending else 0), metric, narrative)
        )
        if reading.score >= MODEL_VERY_UNUSUAL and SPENDING not in anomaly_types:
            anomaly_types.append(SPENDING)

    return RiskAssessment(
        risk_score=blend(rule_score, reading.score if reading else None),
        rule_score=round(rule_score, 1),
        model_score=round(reading.score, 1) if reading else None,
        anomaly_types=anomaly_types,
        factors=[
            Factor(capability, CAPABILITY_NAMES[capability], _severity(score), metric, narrative)
            for capability, score, metric, narrative in explained
        ],
    )
