# ML Workspace (`ml/`)

Offline training for the hybrid risk detection in `server/app/ai/` (Phase 13).

> **Limits:** all training and test data is made up. The results below are indicative only and say nothing about real-world fraud detection. AI risk flags indicate anomalous patterns and do not establish fraud or corruption.

## Train the model

Run once after cloning, from the repository root (about one minute), then restart the Server:

```powershell
server\.venv\Scripts\python.exe ml\train_isolation_forest.py
```

The model file is not in Git. Without it the Server logs a warning and uses the rules alone. Train again after changing `MODEL_FEATURES` or any feature formula. The model is a pickle, so only load one you trained yourself.

| File | Purpose |
|---|---|
| `generate_synthetic_data.py` | Simulates projects and writes `data/synthetic_projects.csv` (4,000 rows, seed 42) |
| `train_isolation_forest.py` | Regenerates the data, trains, calibrates and exports |
| `models/isolation_forest.joblib` | Trained model (gitignored) |
| `models/metrics.json` | Full results of the last training run |

There is no separate feature code here: the scripts import `server/app/ai/features.py`, so training and live scoring cannot drift apart.

## How a score is made

1. **Features:** 12 values per project, such as payments against progress, days overdue and request frequency. Payments and progress are also compared per milestone, because one small overpaid milestone disappears in project totals. Rejected requests are ignored.
2. **Rules** (`server/app/ai/rules.py`) score each capability from 0 to 100:

   | Capability | Fires when |
   |---|---|
   | AI-CAP-01 Mismatch | Payments are more than 15 points ahead of physical progress |
   | AI-CAP-02 Overrun | Projected spending is above 125% of budget, at least 10% is spent, and spending is ahead of the work |
   | AI-CAP-03 Delay | A milestone is marked overdue by the scheduler, or 30+ days pass without a progress update |
   | AI-CAP-04 Duplicate | Two requests share an evidence file, or the same contractor has a near-identical amount and date (similarity 0.85+) |
   | AI-CAP-05 Spending | 5+ requests in 30 days, 3x the even pace with 40%+ of budget requested, or one request 4x the usual size |

3. **Rule score:** strongest signal + 15% of the others. A plain average would hide one serious problem behind clean checks.
4. **Risk score:** 80% rule score + 20% model score, so the model alone can never create a flag.
5. **Flag:** at `AI_RISK_THRESHOLD` (65) or above. Once a project has a flag, even a closed one, another is added only for a new problem type or a score at least 10 higher.

The model score is 0 for a typical training project and 100 at the 99th percentile of unusualness.

## Calibration

The data is split 60/20/20 into training, validation and test rows. About 15% of projects contain an injected problem. The forest trains without labels. Settings chosen on validation: `n_estimators=200`, `max_samples=256`, `random_state=42`. `contamination` keeps its default because it only affects `predict()`, which is not used.

Validation results by threshold; 65 has the best F1 and matches the TRD default:

| Threshold | Precision | Recall | F1 | False positive rate |
|---|---|---|---|---|
| 55 | 0.794 | 0.839 | 0.816 | 0.040 |
| 60 | 0.886 | 0.815 | 0.849 | 0.019 |
| **65** | **0.908** | **0.798** | **0.850** | **0.015** |
| 70 | 0.956 | 0.702 | 0.809 | 0.006 |

Test results at 65:

| Method | Precision | Recall | F1 | False positive rate |
|---|---|---|---|---|
| Rules + model | 0.905 | 0.772 | 0.833 | 0.015 |
| Rules only | 0.856 | 0.821 | 0.838 | 0.025 |
| Model only | 0.925 | 0.301 | 0.454 | 0.004 |

The model's benefit is fewer false alarms, not a better F1. Share of test projects flagged, by injected problem: spending burst 96%, overrun 90%, mismatch 77%, duplicate 67%, delay 54%, honest 1.5%. Mild delays are missed on purpose: a few days late should not create a flag.

**Read these numbers with care.** The same authors wrote the simulated problems and the rules that look for them. The duplicate, spending and delay settings were also adjusted once after seeing a first full run, test rows included, so the test results are not fully independent.

## Preview live projects

From `server/`; saves nothing unless `--create-flags` is added:

```powershell
.\.venv\Scripts\python.exe -m app.scripts.check_ai_risk
```
