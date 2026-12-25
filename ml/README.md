# ML Workspace (`ml/`)

Offline training, feature-engineering validation, and serialized model artifacts for the hybrid anomaly detection module (Phase 13 of `docs/06-IMPLEMENTATION-PLAN.md`).

- `ml/data/` — Synthetic training and validation CSV datasets.
- `ml/features/` — Offline feature extraction helpers aligned with `backend/app/ai/features.py`.
- `ml/models/` — Serialized scikit-learn artifacts (`isolation_forest.joblib`, gitignored).
