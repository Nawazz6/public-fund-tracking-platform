---
milestone: MVP-Prototype-v1.0
version: 1.0.0
updated: 2026-12-27T13:53:00+05:30
---

# Roadmap

> **Current Phase:** Phase 11 - Evidence and IPFS Document Management (Task 10 — sequenced before Phase 10 Fund Releases)
> **Status:** planning
> **Canonical Blueprint:** `docs/06-IMPLEMENTATION-PLAN.md` (v1.1.1)

## Must-Haves (from SPEC)

- [x] Phase 0–4: Monorepo scaffold, Client shell, Server foundation, PostgreSQL 11-table Alembic schema, and JWT + live-DB RBAC
- [x] Phase 5–7: `PublicFundTracker.sol` (10 events, 10 methods), Server Relayer + MetaMask wallet integration, and in-process Blockchain Indexer
- [ ] Phase 8–12: Project management, milestones & physical progress, IPFS evidence upload, fund release lifecycle, notifications, and APScheduler overdue detection
- [ ] Phase 13–15: Hybrid AI anomaly detection (`IsolationForest` + rules), Auditor MetaMask finding & Gov Admin escalation workflows, and Public Citizen portal
- [ ] Phase 16–19: UI/UX charts & dark-mode polish, test suites, 23-step viva demo seed scenario, and final hardening

---

## Phases (Mapped 1:1 to `docs/06-IMPLEMENTATION-PLAN.md`)

### Phase 0: Repository and Environment Readiness
**Status:** ✅ Complete
**Objective:** Scaffold monorepo (`client/`, `server/`, `contracts/`, `ml/`, `data/`), Python 3.12 `.venv`, Hardhat 2.x workspace, Vite + React + TS Client, local PostgreSQL 16 Docker setup, `.env.example` files, root verification scripts, and Ralph Loop task files.

### Phase 1: Client Foundation and Design System
**Status:** ✅ Complete
**Depends on:** Phase 0
**Objective:** Configure Tailwind CSS design tokens (light/dark mode), shadcn/ui primitives, `AppShell`, role-aware navigation layout, theme toggle, mandatory AI disclaimer component, and route skeletons.

### Phase 2: Server Foundation
**Status:** ✅ Complete
**Depends on:** Phase 0
**Objective:** Configure FastAPI app factory, lifespan manager, Pydantic `BaseSettings`, async SQLAlchemy session setup, structured logging (4 streams + secret redaction), RFC 7807 Problem Details exception handlers, and `/api/v1/health`.

### Phase 3: PostgreSQL Schema and Migrations
**Status:** ✅ Complete
**Depends on:** Phase 2
**Objective:** Implement all 11 SQLAlchemy 2.0 ORM models (`users`, `projects`, `milestones`, `project_progress`, `fund_releases`, `documents`, `blockchain_events`, `ai_flags`, `audit_findings`, `escalations`, `notifications`, plus `system_state` indexer watermark) and initial Alembic migration.

### Phase 4: Authentication and RBAC
**Status:** ✅ Complete
**Depends on:** Phase 1, Phase 3
**Objective:** Implement `bcrypt` password hashing, `PyJWT` HS256 auth (`60-min` expiry), live-PostgreSQL role/active verification dependencies, Platform Admin user management APIs, and Client login + `<ProtectedRoute />`.

### Phase 5: Smart Contract and Hardhat
**Status:** ✅ Complete
**Depends on:** Phase 0
**Objective:** Implement `PublicFundTracker.sol` (`^0.8.20`, OpenZeppelin 5.x `Ownable(initialOwner)` & `ReentrancyGuard`, 10 events, 10 functions), full Hardhat Mocha/Chai test suite, and local deployment script.

### Phase 6: Server Relayer and Browser Wallet Integration
**Status:** ✅ Complete
**Depends on:** Phase 2, Phase 5
**Objective:** Implement Server `web3.py` Relayer (Account #0), on-chain receipt verifier for wallet-signed transactions, and Client `ethers.js` v6 MetaMask `WalletContext` (`chainId: 31337` enforcement).

### Phase 7: Blockchain Event Indexer
**Status:** ✅ Complete
**Depends on:** Phase 3, Phase 6
**Objective:** Implement in-process async `indexer_service` polling confirmed contract logs, resolving `on_chain_id -> UUID`, writing idempotently (`(tx_hash, log_index)` unique), and serving `GET /api/v1/projects/{id}/audit-trail`.

### Phase 8: Project Management and Budget Allocation
**Status:** ✅ Complete
**Depends on:** Phase 4, Phase 6, Phase 7
**Objective:** Implement Government Admin project creation (`Draft`, `ProjectCreated`), Officer assignment + budget allocation (`BudgetAllocated`, transition `Draft -> Active`), project completion (`ProjectCompleted`), and Client project views.

### Phase 9: Milestone and Physical Progress Management
**Status:** ✅ Complete
**Depends on:** Phase 8
**Objective:** Implement Department Officer milestone creation (`MilestoneDefined`), monotonic physical progress tracking (`project_progress`), and Client milestone/progress UI keeping physical % separate from financial utilization %.

### Phase 10: Contractor Fund Release Lifecycle
**Status:** ⬜ Not Started
**Depends on:** Phase 9, Phase 11
**Objective:** Implement 5-state fund release workflow: Contractor MetaMask `requestFundRelease` (`FundReleaseRequested`), Officer verification (`OfficerVerified`), Gov Admin approval/rejection (`FundReleaseApproved` / `FundReleaseRejected`), partial releases, and permanent history on resubmission.

### Phase 11: Evidence and IPFS Document Management
**Status:** ⬜ Not Started
**Depends on:** Phase 4
**Objective:** Implement Server multipart upload (`PDF/JPEG/PNG <= 15 MB`) to Pinata API (`IPFS_STORAGE_MODE=pinata`) with `local` fallback mode, `documents` persistence, gateway resolution, and Client `EvidenceCard` + in-browser viewer.

### Phase 12: Notifications and Deadline Scheduler
**Status:** ⬜ Not Started
**Depends on:** Phase 9
**Objective:** Implement non-blocking PostgreSQL in-app notifications (`GET`, `read`, `read-all`), Client notification bell/drawer, and APScheduler periodic `Missed/Overdue` milestone detection.

### Phase 13: AI/ML Risk and Anomaly Detection
**Status:** ⬜ Not Started
**Depends on:** Phase 10, Phase 12
**Objective:** Generate synthetic dataset, train/calibrate `IsolationForest` (`ml/models/isolation_forest.joblib`), implement 5 hybrid capabilities (`AI-CAP-01..05`) + explainable factors, run via `FastAPI BackgroundTasks`, and anchor `AIAnomalyRecorded` when `score >= AI_RISK_THRESHOLD`.

### Phase 14: Auditor Investigation and Government Admin Escalation
**Status:** ⬜ Not Started
**Depends on:** Phase 11, Phase 13
**Objective:** Implement Gov Admin formal escalation (`POST /api/v1/escalations`), Auditor queue & investigation detail view, and single-transaction MetaMask `recordAuditFinding` (`AuditFindingRecorded`, `flagId = 0` for non-AI escalations) verified by Server.

### Phase 15: Citizen Transparency Portal
**Status:** ⬜ Not Started
**Depends on:** Phase 8, Phase 14
**Objective:** Implement unauthenticated `/api/v1/public/*` endpoints (strictly excluding sensitive internal data), Gov Admin "Publish Audit Summary" toggle, and public Citizen portal UI with region/category filters.

### Phase 16: Dashboards, Charts, and UI Polish
**Status:** ⬜ Not Started
**Depends on:** Phase 10, Phase 14, Phase 15
**Objective:** Complete all 6 role dashboards, Physical Progress % vs Financial Utilization % charts, loading skeletons, empty/error states, responsive layout refinements, and light/dark theme contrast audit.

### Phase 17: Comprehensive Testing Suite
**Status:** ⬜ Not Started
**Depends on:** Phase 15
**Objective:** Formalize and verify contract tests (Hardhat), Server API/RBAC/AI/workflow tests (`pytest`), and Client route-guard/disclaimer/component tests (`Vitest`).

### Phase 18: Seed Data and 23-Step Viva Demo Scenario
**Status:** ⬜ Not Started
**Depends on:** Phase 16, Phase 17
**Objective:** Build deterministic seed scripts (`data/seed_demo_scenario.py`) populating demo actors, realistic projects (normal, mismatched progress, overdue, duplicate invoice), on-chain events, and AI flags; verify full 23-step viva script.

### Phase 19: Hardening and Final Documentation Sync
**Status:** ⬜ Not Started
**Depends on:** Phase 18
**Objective:** Final security/redaction review, clean startup runbook verification, `AGENTS.md` final command audit, and CodeRabbit / GSD verification sign-off.
