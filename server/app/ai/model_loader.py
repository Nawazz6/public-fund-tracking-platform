"""Isolation Forest artifact loading and scoring (TRD §16.4).

The file is created locally by `ml/train_isolation_forest.py`. It is a pickle, so only ever
load one you trained yourself.
"""

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.ai.features import MODEL_FEATURES, ProjectFeatures, model_vector
from app.ai.rules import ModelReading
from app.core.config import SERVER_ROOT, Settings
from app.core.logging import get_stream_logger

_ai_logger = get_stream_logger("app.ai")

FEATURE_LABELS = {
    "financial_utilization_pct": "share of budget spent",
    "physical_progress_pct": "physical progress",
    "util_vs_progress_gap": "gap between payments and progress",
    "projected_spend_pct": "projected spending",
    "milestone_overdue_count": "number of overdue milestones",
    "days_overdue": "days overdue",
    "days_since_last_progress": "days without a progress update",
    "invoice_similarity_score": "similarity between fund requests",
    "recent_request_count": "number of recent fund requests",
    "recent_request_pct": "share of budget requested recently",
    "spending_pace_ratio": "spending pace",
    "claim_size_ratio": "size of the largest request",
}


@dataclass(frozen=True, slots=True)
class RiskModel:
    """A trained forest plus the training statistics needed to scale and explain it."""

    forest: Any
    typical_raw: float
    extreme_raw: float
    medians: tuple[float, ...]
    spreads: tuple[float, ...]

    def score(self, features: ProjectFeatures) -> ModelReading:
        vector = model_vector(features)
        raw = -float(self.forest.score_samples([vector])[0])
        scaled = (raw - self.typical_raw) / (self.extreme_raw - self.typical_raw) * 100
        distances = [
            (abs(value - median) / spread, name)
            for value, median, spread, name in zip(
                vector, self.medians, self.spreads, MODEL_FEATURES, strict=True
            )
        ]
        unusual = [item for item in sorted(distances, reverse=True) if item[0] > 1][:2]
        return ModelReading(
            score=min(max(scaled, 0.0), 100.0),
            unusual=tuple(FEATURE_LABELS[name] for _, name in unusual),
        )


_model: RiskModel | None = None


def resolve_model_path(cfg: Settings) -> Path:
    path = Path(cfg.AI_MODEL_PATH)
    return path if path.is_absolute() else (SERVER_ROOT / path).resolve()


def load_risk_model(cfg: Settings) -> RiskModel | None:
    """Load the artifact into memory; on any problem warn and continue with rules only."""
    global _model
    _model = None
    path = resolve_model_path(cfg)
    if not path.is_file():
        _ai_logger.warning(
            "AI model not found at %s: using rules only. "
            "Create it with `server\\.venv\\Scripts\\python.exe ml\\train_isolation_forest.py`.",
            path,
        )
        return None
    try:
        import joblib

        artifact = joblib.load(path)
        if tuple(artifact["features"]) != MODEL_FEATURES:
            raise ValueError("it was trained on different features; train it again")
        _model = RiskModel(
            forest=artifact["forest"],
            typical_raw=float(artifact["typical_raw"]),
            extreme_raw=float(artifact["extreme_raw"]),
            medians=tuple(artifact["medians"]),
            spreads=tuple(artifact["spreads"]),
        )
    except Exception as exc:
        _ai_logger.warning("AI model at %s is unusable (%s): using rules only.", path, exc)
        return None
    _ai_logger.info("AI model loaded from %s.", path)
    return _model


def get_risk_model() -> RiskModel | None:
    return _model
