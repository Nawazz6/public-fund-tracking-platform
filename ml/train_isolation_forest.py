"""Train, calibrate and export the Isolation Forest used by the Server (AI-CAP-05).

Run from the repository root: server\\.venv\\Scripts\\python.exe ml\\train_isolation_forest.py

Rows are split 60/20/20 by a fixed seed. The forest learns from the training rows without
labels, settings are chosen on the validation rows, and the test rows are only used once for
the reported results.
"""

import itertools
import json
from pathlib import Path

import joblib
import numpy as np
from generate_synthetic_data import DATASET_PATH, DEFAULT_SEED, generate, write_csv
from sklearn.ensemble import IsolationForest
from sklearn.metrics import precision_recall_fscore_support, roc_auc_score
from sklearn.model_selection import train_test_split

from app.ai.features import MODEL_FEATURES, model_vector
from app.ai.model_loader import RiskModel
from app.ai.rules import assess
from app.core.config import Settings

MODEL_PATH = Path(__file__).resolve().parent / "models" / "isolation_forest.joblib"
METRICS_PATH = Path(__file__).resolve().parent / "models" / "metrics.json"
THRESHOLDS = (50, 55, 60, 65, 70, 75, 80)


def _metrics(actual: np.ndarray, flagged: np.ndarray) -> dict[str, float]:
    precision, recall, f1, _ = precision_recall_fscore_support(
        actual, flagged, average="binary", zero_division=0
    )
    honest = ~actual.astype(bool)
    return {
        "precision": round(float(precision), 3),
        "recall": round(float(recall), 3),
        "f1": round(float(f1), 3),
        "false_positive_rate": round(float(flagged[honest].mean()), 3),
    }


def main() -> None:
    data = generate()
    write_csv(data)
    scenarios = np.array([scenario for scenario, _ in data])
    features = [item for _, item in data]
    x = np.array([model_vector(item) for item in features])
    y = (scenarios != "normal").astype(int)

    train, rest = train_test_split(
        np.arange(len(y)), test_size=0.4, random_state=DEFAULT_SEED, stratify=scenarios
    )
    validation, test = train_test_split(
        rest, test_size=0.5, random_state=DEFAULT_SEED, stratify=scenarios[rest]
    )

    best = None
    for n_estimators, max_samples in itertools.product((100, 200), (128, 256, 512)):
        # `contamination` only moves predict()'s cut-off, which is unused: the Server scales
        # raw scores itself.
        forest = IsolationForest(
            n_estimators=n_estimators, max_samples=max_samples, random_state=DEFAULT_SEED
        ).fit(x[train])
        auc = roc_auc_score(y[validation], -forest.score_samples(x[validation]))
        if best is None or auc > best[0] + 0.002:  # prefer the smaller model on near-ties
            best = (auc, forest, {"n_estimators": n_estimators, "max_samples": max_samples})
    validation_auc, forest, settings = best

    raw = -forest.score_samples(x[train])
    medians = np.median(x[train], axis=0)
    spreads = np.maximum(np.percentile(np.abs(x[train] - medians), 90, axis=0), 1e-3)
    artifact = {
        "forest": forest,
        "features": list(MODEL_FEATURES),
        "typical_raw": float(np.percentile(raw, 50)),
        "extreme_raw": float(np.percentile(raw, 99)),
        "medians": medians.tolist(),
        "spreads": spreads.tolist(),
    }
    model = RiskModel(
        forest=forest,
        typical_raw=artifact["typical_raw"],
        extreme_raw=artifact["extreme_raw"],
        medians=tuple(artifact["medians"]),
        spreads=tuple(artifact["spreads"]),
    )

    def scores(rows: np.ndarray, *, with_model: bool) -> np.ndarray:
        return np.array(
            [
                assess(features[i], model.score(features[i]) if with_model else None).risk_score
                for i in rows
            ]
        )

    threshold = Settings.model_fields["AI_RISK_THRESHOLD"].default
    validation_scores = scores(validation, with_model=True)
    test_scores = scores(test, with_model=True)
    model_only = np.array([model.score(features[i]).score for i in test])
    report = {
        "rows": {"train": len(train), "validation": len(validation), "test": len(test)},
        "settings": settings,
        "validation_auc_model_only": round(float(validation_auc), 3),
        "validation_by_threshold": {
            str(t): _metrics(y[validation], validation_scores >= t) for t in THRESHOLDS
        },
        "threshold": threshold,
        "test_hybrid": _metrics(y[test], test_scores >= threshold),
        "test_rules_only": _metrics(y[test], scores(test, with_model=False) >= threshold),
        "test_model_only": _metrics(y[test], model_only >= threshold),
        "test_flagged_share_by_scenario": {
            str(name): round(float((test_scores[scenarios[test] == name] >= threshold).mean()), 3)
            for name in sorted(set(scenarios))
        },
    }

    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(artifact, MODEL_PATH, compress=3)
    METRICS_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(report, indent=2))
    print(f"Dataset: {DATASET_PATH}\nModel:   {MODEL_PATH}")


if __name__ == "__main__":
    main()
