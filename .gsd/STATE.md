---
updated: 2026-12-27T23:59:00+05:30
---

# Project State

## Current Position

**Milestone:** MVP-Prototype-v1.0
**Phase:** Phase 13 - AI/ML Risk and Anomaly Detection (Task 13; Phases 0–12 ✅ Complete)
**Status:** planning
**Plan:** Ready for Task 13 / Phase 13 (`Hybrid AI/ML Risk and Anomaly Detection`)

## Last Action

Completed **Phase 12 / Task 12 (In-App Notifications and APScheduler Overdue Milestone Detection)**: non-blocking `server/app/notifications/service.py` wired into fund release submit/verify/approve/reject, `/api/v1/notifications*` (list, unread-count, read, read-all), `server/app/tasks/scheduler.py` (startup check + `DEADLINE_CHECK_INTERVAL_MINUTES` interval), Client `NotificationProvider`, `NotificationBell`, `/notifications`, and `?tab=` deep links. No migration was needed. `notify_ai_flag` and `notify_escalation` are tested but have no caller until Phases 13 and 14. Verified all root checks (`Contracts: 12 passing`, `Server: 50 passed`, `Client: 48 passed`).

## Next Steps

1. Execute **Task 13 / Phase 13** (`Hybrid AI/ML Risk and Anomaly Detection`), calling `notify_ai_flag` when a flag is created.
2. Execute **Task 14 / Phase 14** (Auditor investigation and escalations), calling `notify_escalation` when an escalation is created.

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
| Gov Admin alert recipients | All active Government Admins, since any of them can decide a release | 2026-12-27 | Phases 12, 14 |

## Blockers

None — PostgreSQL 16 is already live and verified on `127.0.0.1:5432/public_fund_db`.

## Concerns

- Keep `gravitas-native` Rule 1 in mind (read any existing file before editing it).

## Session Context

Phases 0 through 12 are verified and complete. Ready to begin **Phase 13 (`Task 13`)**.
