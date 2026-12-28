---
updated: 2026-12-28T17:30:00+05:30
---

# Project State

## Current Position

**Milestone:** MVP-Prototype-v1.0
**Phase:** Phase 16 - Dashboards, Charts, and UI Polish (Task 16; Phases 0–15 ✅ Complete)
**Status:** planning
**Plan:** Ready for Task 16 / Phase 16 (`Dashboards, Charts, and UI Polish`)

## Last Action

Completed **Phase 15 / Task 15 (Citizen Transparency Portal)**: public home page with totals, search and filters, public project page with approved payments, milestones and audit results, and the Government Admin action that publishes, edits or withdraws a public summary. Migration `7c1e5d2a9f40` adds the summary fields; no contract change. Verified all root checks (`Contracts: 12 passing`, `Server: 96 passed`, `Client: 72 passed`) and a browser run on a temporary copy of the database.

## Next Steps

1. Execute **Task 16 / Phase 16** (role dashboards, charts and UI polish).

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
| Repeat AI flags | Add one only for a new problem type or a score 10+ higher than earlier flags, closed ones included. A problem that goes away and returns at a similar score stays quiet | 2026-12-28 | Phases 13, 14 |
| Audit case | One finding closes an AI flag and its linked escalations; escalations sent while the Auditor is signing stay Open | 2026-12-28 | Phases 14, 15 |
| Audit report | The Auditor uploads a PDF/JPEG/PNG and types the conclusion; no generated PDF | 2026-12-28 | Phases 14, 15 |
| AI flag API path | `/api/v1/ai-risk/flags` (Implementation Plan and TASKS), not the TRD's `/ai/flags` | 2026-12-28 | Phases 13, 14 |
| Public payments | Each approved release amount, milestone and date is public, as is the site address (project owner decision). Requested and rejected amounts, wallets and transaction hashes stay private | 2026-12-28 | Phases 15, 16, 18 |
| Public audit summary | The Government Admin writes separate text and can edit or withdraw it; the Auditor's conclusion and report are not shown | 2026-12-28 | Phases 15, 18 |
| Gov Admin alert recipients | All active Government Admins, since any of them can decide a release | 2026-12-27 | Phases 12, 14 |

## Blockers

None — PostgreSQL 16 is already live and verified on `127.0.0.1:5432/public_fund_db`.

## Concerns

- Keep `gravitas-native` Rule 1 in mind (read any existing file before editing it).

## Session Context

Phases 0 through 15 are verified and complete. Ready to begin **Phase 16 (`Task 16`)**.
