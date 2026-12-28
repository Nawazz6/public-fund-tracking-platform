---
updated: 2026-12-28T14:12:00+05:30
---

# Project State

## Current Position

**Milestone:** MVP-Prototype-v1.0
**Phase:** Phase 14 - Auditor Investigation and Government Admin Escalation (Task 14; Phases 0–13 ✅ Complete)
**Status:** planning
**Plan:** Ready for Task 14 / Phase 14 (`Auditor Investigation Queue, MetaMask Findings, and Gov Admin Escalations`)

## Last Action

Completed **Phase 13 / Task 13 (Hybrid AI/ML Risk and Anomaly Detection)**: synthetic data and Isolation Forest training in `ml/`, `server/app/ai/` (features, rules, model loader, inference), `/api/v1/ai-risk/flags*`, `check_ai_risk` preview command, AI flags in `restore_chain`, and view-only Auditor pages. No migration was needed. Verified all root checks (`Contracts: 12 passing`, `Server: 76 passed`, `Client: 57 passed`) and the full flow on a separate real chain and database.

## Next Steps

1. Execute **Task 14 / Phase 14** (Auditor investigation and escalations), calling `notify_escalation` when an escalation is created.

## Active Decisions

| Decision | Choice | Made | Affects |
|----------|--------|------|---------|
| Blockchain stack | Solidity `0.8.24` (`^0.8.20`, `PublicFundTracker.sol`) + OpenZeppelin 5.x + Hardhat 2.22+ (`chainId: 31337`) | 2026-12-25 | Phases 5–7 |
| Server Python runtime | Python 3.12.10 (`server\.venv\Scripts\python.exe`) | 2026-12-25 | Phases 2–4, 13 |
| Auth libraries | `PyJWT` 2.15+ + `bcrypt` 4.3+ (no `python-jose` / `passlib`) | 2026-12-25 | Phase 4 |
| `AuditFindingRecorded` topics | 3 `indexed` (`projectId`, `findingId`, `auditorWallet`), `flagId` non-indexed | 2026-12-25 | Phases 5–7, 14 |
| Health endpoints | Both `GET /health` and `GET /api/v1/health` verify DB via `SELECT 1` and return `503` RFC 7807 `DATABASE_UNAVAILABLE` if unreachable | 2026-12-25 | Phases 2+ |
| Error format | RFC 7807 `application/problem+json` across `AppError`, `HTTPException`, `RequestValidationError`, and catch-all `500` | 2026-12-25 | All Server APIs |
| Overdue idempotency | Guarded `UPDATE ... WHERE status='Active' RETURNING` (each milestone returned once); no `notified_overdue_at` column | 2026-12-27 | Phases 12, 13 |
| Local blockchain node | Anvil with saved state (`contracts/.anvil/`) replaces memory-only `hardhat node`; Hardhat stays for compile/test/deploy; `restore_chain` rebuilds a lost chain | 2026-12-28 | Phases 5–19 |
| AI risk score | 80% rules (strongest signal leads) + 20% Isolation Forest; the model cannot flag alone; threshold 65 | 2026-12-28 | Phases 13, 14, 18 |
| Repeat AI flags | While a flag is Open/Under Review, add one only for a new problem type or a score 10+ higher | 2026-12-28 | Phases 13, 14 |
| AI flag API path | `/api/v1/ai-risk/flags` (Implementation Plan and TASKS), not the TRD's `/ai/flags` | 2026-12-28 | Phases 13, 14 |
| Gov Admin alert recipients | All active Government Admins, since any of them can decide a release | 2026-12-27 | Phases 12, 14 |

## Blockers

None — PostgreSQL 16 is already live and verified on `127.0.0.1:5432/public_fund_db`.

## Concerns

- Phase 14: once a flag is closed, the next check of the same unchanged problem creates a new flag. Decide whether a reviewed problem should stay quiet.
- Keep `gravitas-native` Rule 1 in mind (read any existing file before editing it).

## Session Context

Phases 0 through 13 are verified and complete. Ready to begin **Phase 14 (`Task 14`)**.
