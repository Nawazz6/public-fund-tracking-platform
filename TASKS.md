# TASKS: AI Powered Decentralized Public Fund Tracking and Fraud Detection Platform

> **Read-Only Specification for Ralph Loop & GSD Execution**
> Canonical Design References: `docs/03-TRD.md` (v1.0.2), `docs/04-SYSTEM-ARCHITECTURE.md` (v1.0.4), `docs/05-UI-UX-DESIGN-SPECIFICATION.md` (v1.0.3), and `docs/06-IMPLEMENTATION-PLAN.md` (v1.1.1).
> Do NOT modify this file during loop iterations. Track all progress exclusively by appending to `progress.txt` and updating `.gsd/STATE.md`.

## Overview
Build a college-level full-stack demonstration platform tracking public infrastructure project funds across 6 roles (`PLATFORM_ADMIN`, `GOVERNMENT_ADMIN`, `DEPARTMENT_OFFICER`, `CONTRACTOR`, `AUDITOR`, and unauthenticated `CITIZEN`) integrating:
1. **Client (`frontend/`)**: React 18 + Vite 5 + TypeScript + Tailwind CSS 3.4 + shadcn/ui + ethers.js v6 (light/dark mode).
2. **Server (`backend/`)**: Single-process Python 3.12 + FastAPI + SQLAlchemy 2.0 async + Alembic + PyJWT + bcrypt + web3.py v6 + httpx + APScheduler.
3. **Database**: PostgreSQL 15+ (`127.0.0.1:5432/public_fund_db`).
4. **Blockchain (`contracts/`)**: Hardhat local network (`chainId: 31337`) + `PublicFundTracker.sol` (`^0.8.20` + OpenZeppelin 5.x, 10 events + minimal state, hybrid signing).
5. **IPFS**: Pinata REST API (`IPFS_STORAGE_MODE=pinata`) with `local` fallback mode (`PDF/JPEG/PNG <= 15 MB`).
6. **AI/ML (`ml/` & `backend/app/ai/`)**: Hybrid 4 deterministic rules + `scikit-learn` `IsolationForest` running via `FastAPI BackgroundTasks`.

---

## Task 0: Phase 0 — Repository and Environment Readiness
Scaffold the monorepo (`frontend/`, `backend/`, `contracts/`, `ml/`, `data/`), Python 3.12 `.venv`, Hardhat 2.x workspace, Vite + React + TypeScript Client shell, `docker-compose.yml` for PostgreSQL 16, `.env.example` templates, and root `package.json` backpressure scripts (`npm run test`, `npm run lint`, `npm run build`, `npm run typecheck`).
- Verify `npm run build`, `npm run lint`, `npm run typecheck`, and `npm run test` succeed from workspace root.
- Document verified commands in `AGENTS.md`.

## Task 1: Phase 1 — Client Foundation, Design System, and App Shell
Implement the Client design system and role-aware layout foundation in `frontend/` per `docs/05-UI-UX-DESIGN-SPECIFICATION.md` and `docs/06-IMPLEMENTATION-PLAN.md` §13:
- Configure CSS variables & semantic design tokens (light/dark/system theme) in `frontend/src/index.css` and `frontend/tailwind.config.ts` (slate/indigo primary, emerald success, amber warning, rose danger, violet AI-source indicator distinct from severity, monospace audit hashes).
- Add core `shadcn/ui`-style primitives under `frontend/src/components/ui/` (`button`, `card`, `badge`, `input`, `label`, `select`, `dialog`, `table`, `skeleton`, `tabs`) and `cn()` helper in `frontend/src/lib/utils.ts`.
- Create `ThemeContext` + theme toggle, mandatory `<AIDisclaimer />` (*"AI risk flags indicate anomalous patterns and do not establish fraud or corruption."*), `<AppShell />`, `<Sidebar />`, `<TopNav />`, `<PublicLayout />`, and React Router v6 route skeletons for public and authenticated views.
- Add Vitest unit tests verifying `<AIDisclaimer />`, theme toggle, and route shell rendering.

## Task 2: Phase 2 — Server Foundation, Config, Logging, and RFC 7807 Errors
Implement the FastAPI Server core foundation in `backend/app/` per `docs/03-TRD.md` §§7, 21, 23, 24 and `docs/06-IMPLEMENTATION-PLAN.md` §14:
- Create `backend/app/core/config.py` (`Settings` via `pydantic-settings` loading `backend/.env` with safe defaults).
- Create `backend/app/core/logging.py` configuring the 4 structured log streams (`app.access`, `app.lifecycle`, `app.blockchain`, `app.ai`) with strict redaction of passwords, JWTs, private keys, and Pinata keys.
- Create `backend/app/core/exceptions.py` implementing RFC 7807 Problem Details (`application/problem+json` with `type`, `title`, `status`, `detail`, `instance`, `error_code`, `timestamp`, `details`) for `400`, `401`, `403`, `404`, `409`, `413`, `422`, `500`, and `502`.
- Create `backend/app/db/session.py` (SQLAlchemy 2.0 `create_async_engine`, `async_sessionmaker`, declarative `Base`, and `get_db` dependency) and wire `backend/app/api/api_router.py` into `backend/app/main.py` (`/api/v1/health`).
- Add `pytest` tests verifying `/api/v1/health` and RFC 7807 error formatting.

## Task 3: Phase 3 — PostgreSQL Schema, ORM Models, and Alembic Migrations
Implement all relational database models and Alembic migrations in `backend/` per `docs/03-TRD.md` §9 and `docs/06-IMPLEMENTATION-PLAN.md` §15:
- Ensure local PostgreSQL (`127.0.0.1:5432/public_fund_db`) is running (`docker compose up -d` or local service).
- Implement SQLAlchemy 2.0 declarative models under `backend/app/models/`: `User`, `Project` (UUID PK + `BIGINT on_chain_id`), `Milestone` (`on_chain_id`), `ProjectProgress`, `FundRelease` (`on_chain_id`), `Document`, `BlockchainEvent` (`UNIQUE(tx_hash, log_index)`), `AIFlag` (`on_chain_id`, `JSONB` factors), `AuditFinding` (`on_chain_id`), `Escalation`, `Notification`, and `SystemState` (`last_indexed_block` watermark + numeric sequence counters).
- Configure Alembic (`backend/alembic.ini` and `backend/app/db/migrations/`) and generate + apply the initial schema migration (`alembic upgrade head`).
- Add `pytest` tests verifying model metadata, table constraints, and UUID / `on_chain_id` separation.

## Task 4: Phase 4 — Authentication, Live-DB RBAC, and Platform Admin Users
Implement JWT authentication, live PostgreSQL RBAC, Platform Admin user management, and Client auth flows per `docs/03-TRD.md` §8 and `docs/06-IMPLEMENTATION-PLAN.md` §16:
- Implement `hash_password` / `verify_password` directly with `bcrypt` (12 rounds) and HS256 JWT encode/decode with `PyJWT` (`ACCESS_TOKEN_EXPIRE_MINUTES=60`) in `backend/app/core/security.py`.
- Implement `get_current_user` and `require_role(*roles)` in `backend/app/core/dependencies.py` — querying live `User` (`is_active` and `role`) from PostgreSQL on every protected request (no JWT blacklist).
- Implement `POST /api/v1/auth/login`, `GET /api/v1/auth/me`, Platform Admin user CRUD (`GET/POST /api/v1/admin/users`, `PATCH /api/v1/admin/users/{id}`), and an idempotent bootstrap script/helper for the initial Platform Admin.
- Implement Client `AuthContext`, Axios JWT request/401-response interceptors, Login page (`/login`), `<ProtectedRoute allowedRoles={...} />`, and Platform Admin Users dashboard (`/admin/users`).
- Add `pytest` and `Vitest` tests covering valid/invalid login, deactivated user rejection, live role enforcement, and route protection.

## Task 5: Phase 5 — Solidity Smart Contract (`PublicFundTracker.sol`) and Hardhat Tests
Implement and thoroughly test `contracts/contracts/PublicFundTracker.sol` and `contracts/scripts/deploy.js` per `docs/03-TRD.md` §§11–12 and `docs/06-IMPLEMENTATION-PLAN.md` §17:
- Inherit OpenZeppelin 5.x `Ownable(initialOwner)` and `ReentrancyGuard` using Solidity `^0.8.20` (`0.8.24`).
- Implement `ProjectRecord` storage, milestone mappings, all 10 frozen event signatures (including 3-topic `AuditFindingRecorded(uint256 indexed projectId, uint256 indexed findingId, uint256 flagId, address indexed auditorWallet, uint8 findingOutcome, string reportCid, uint256 timestamp)`), and all 10 frozen contract functions with `onlyOwner` / `nonReentrant` modifiers and validation checks.
- Write `contracts/scripts/deploy.js` (deploying with Account #0 as `initialOwner` and exporting ABI + deployed address JSON for Server and Client).
- Write comprehensive Mocha/Chai tests in `contracts/test/PublicFundTracker.test.js` covering all 10 functions, all 10 emitted events, `flagId = 0` escalation convention, and revert paths (`npx hardhat test`).

## Task 6: Phase 6 — Server Relayer, On-Chain Receipt Verifier, and Client MetaMask Context
Implement hybrid blockchain transaction signing and wallet integration per `docs/03-TRD.md` §§6.4, 13 and `docs/06-IMPLEMENTATION-PLAN.md` §18:
- Implement `backend/app/blockchain/contract.py` (ABI loader + Web3 provider), `backend/app/blockchain/relayer.py` (Account #0 signed transactions with receipt status verification and staged rollback helper), and `backend/app/blockchain/verifier.py` (independent `web3.py` verification of Contractor `requestFundRelease` and Auditor `recordAuditFinding` receipts: `status == 1`, target contract address, decoded function/event arguments, and `tx.from == user.wallet_address`).
- Implement Client `frontend/src/wallet/WalletContext.tsx` using `ethers.js` v6 + EIP-1193 (`window.ethereum`) with `chainId: 31337` (`0x7a69`) check/switch helper and contract call wrappers for Contractor and Auditor actions.
- Add `pytest` unit tests (with mocked/Hardhat Web3 receipts) and `Vitest` tests for wallet connection states.

## Task 7: Phase 7 — In-Process Blockchain Event Indexer and Audit Trail API
Implement the asynchronous blockchain indexer and project audit trail endpoint per `docs/03-TRD.md` §14 and `docs/06-IMPLEMENTATION-PLAN.md` §19:
- Implement `backend/app/blockchain/indexer.py` polling new blocks (`INDEXER_POLL_INTERVAL_SECONDS`), decoding all 10 `PublicFundTracker` events, resolving numeric `on_chain_id` back to PostgreSQL UUIDs (`projects`, `milestones`, `fund_releases`, `ai_flags`, `audit_findings`), persisting idempotently into `blockchain_events` (`ON CONFLICT (tx_hash, log_index) DO NOTHING`), and updating `system_state.last_indexed_block`.
- Register indexer background task gracefully in FastAPI `lifespan` (skipping cleanly when `ENVIRONMENT=test` or RPC is offline without crashing app boot).
- Implement `GET /api/v1/projects/{id}/audit-trail` and reusable Client `<AuditTrailTimeline />` component displaying chronological events, timestamps, actors, CIDs, and truncated transaction hashes with copy buttons.
- Add `pytest` tests verifying idempotent log indexing, watermark resumption, and audit trail API output.

## Task 8: Phase 8 — Government Project Management and Budget Allocation
Implement project lifecycle workflows for Government Admin (`ACT-02`) per `docs/02-FRD.md` §§7, 12–13, `docs/03-TRD.md` §10, and `docs/06-IMPLEMENTATION-PLAN.md` §20:
- Implement Server endpoints & service workflows:
  - `POST /api/v1/projects` (`ACT-02`): Stage project in `Draft`, allocate monotonic `on_chain_id`, relay `createProject` (`ProjectCreated`), finalize DB record (or rollback + `502` on chain error).
  - `POST /api/v1/projects/{id}/allocate-budget` and `PATCH /api/v1/projects/{id}/assign-officer` (`ACT-02`): Relay `allocateBudget` (`BudgetAllocated`), assign `DEPARTMENT_OFFICER` (`ACT-03`), and automatically transition project `Draft -> Active` once both budget is allocated and officer is assigned.
  - `POST /api/v1/projects/{id}/complete` (`ACT-02`): Validate all milestones are `Completed` or `Missed/Overdue` and no active pending fund releases remain, relay `completeProject` (`ProjectCompleted`), set status `Completed`.
  - `GET /api/v1/projects` and `GET /api/v1/projects/{id}` (role-scoped visibility).
- Implement Client Government Admin project list, Create Project form (`React Hook Form` + `Zod`), Budget & Officer assignment modal, and Project Detail overview.
- Add `pytest` tests covering `Draft -> Active -> Completed` transitions, blockchain failure rollback, and RBAC.

## Task 9: Phase 9 — Milestone Definition and Physical Progress Tracking
Implement Department Officer (`ACT-03`) milestone and physical progress workflows per `docs/02-FRD.md` §§8, 14, 16 and `docs/06-IMPLEMENTATION-PLAN.md` §21:
- Implement `POST /api/v1/projects/{id}/milestones` and `GET /api/v1/projects/{id}/milestones` (`ACT-03` assigned officer): Validate milestone budget sum `<=` allocated project budget, hash due date (`keccak256`), relay `defineMilestone` (`MilestoneDefined`), and enqueue mandatory AI analysis hook (no-op placeholder until Task 13).
- Implement `POST /api/v1/milestones/{id}/progress` and `GET /api/v1/milestones/{id}/progress` (`ACT-03`): Enforce monotonic physical progress (`0..100`, non-decreasing), store in `project_progress`, update milestone `physical_progress_pct` (auto-transition milestone to `Completed` at `100%` when appropriate per FRD), and compute project-level physical progress separately from financial utilization %.
- Build Client Officer dashboard, Milestone creation dialog, and Physical Progress update timeline keeping **Physical Progress %** visually distinct from **Financial Utilization %**.
- Add `pytest` tests for budget-cap validation, monotonic progress enforcement, and `MilestoneDefined` anchoring.

## Task 10: Phase 11 — Evidence and IPFS Document Management (Pinata + Local Fallback)
*(Sequenced before Phase 10 per Implementation Plan §11 dependency graph because Contractor Fund Releases require evidence CIDs.)*
Implement document upload, CID tracking, and in-browser evidence viewing per `docs/03-TRD.md` §15 and `docs/06-IMPLEMENTATION-PLAN.md` §23:
- Implement `backend/app/ipfs/pinata.py` supporting `IPFS_STORAGE_MODE=pinata` (streaming multipart upload via `httpx` to Pinata `pinFileToIPFS` with `PINATA_JWT`) and `IPFS_STORAGE_MODE=local` (content-hashed offline demo storage under `backend/local_ipfs_storage/` served via `GET /api/v1/documents/{id}/file`).
- Enforce strict file validation: `application/pdf`, `image/jpeg`, `image/png` only (`400`/`422` otherwise) and max `15 MB` (`413 Payload Too Large`).
- Implement `POST /api/v1/documents/upload`, `GET /api/v1/documents/{id}`, and `GET /api/v1/projects/{id}/documents` returning gateway URLs and the unencrypted-IPFS privacy notice.
- Build Client `<EvidenceUploadZone />`, `<EvidenceCard />` (truncated CID + copy + IPFS privacy note), and modal document previewer.
- Add `pytest` tests verifying valid PDF/JPEG/PNG uploads, `>15 MB` HTTP 413 rejection, disallowed MIME rejection, and Pinata mock / local mode handling.

## Task 11: Phase 10 — Contractor Fund Release Lifecycle (Submit, Verify, Approve/Reject, Resubmit)
Implement the 5-state fund release workflow across Contractor (`ACT-04`), Officer (`ACT-03`), and Government Admin (`ACT-02`) per `docs/02-FRD.md` §15, `docs/03-TRD.md` §§10, 13, and `docs/06-IMPLEMENTATION-PLAN.md` §22:
- Enforce single active fund release request per milestone (`409 Conflict` if one is already pending) and partial milestone amount validation (`cumulative approved + requested <= milestone budget`).
- Implement Contractor submission (`POST /api/v1/fund-releases`, `ACT-04`): Client calls `requestFundRelease` via MetaMask (`FundReleaseRequested` with `evidenceCids`), submits `tx_hash` + metadata + uploaded document IDs to Server; Server verifies on-chain receipt (`verifier.py`) and persists `Pending Verification` release.
- Implement Officer verification (`POST /api/v1/fund-releases/{id}/verify`, `ACT-03`): Upload/link inspection report CID, relay `recordOfficerVerification` (`OfficerVerified`), transition to `Verified — Pending Approval`, and enqueue AI analysis background hook.
- Implement Gov Admin decision (`POST /api/v1/fund-releases/{id}/approve` and `/reject`, `ACT-02`):
  - Approve: Relay `approveFundRelease` (`FundReleaseApproved`), update `Approved` status and project financial utilization %, enqueue AI analysis background hook.
  - Reject: Require non-empty rejection reason, relay `rejectFundRelease` (`FundReleaseRejected` with `keccak256` reason hash), mark `Rejected` while permanently retaining rejected row in history so Contractor can submit a fresh request on the same milestone.
- Build Client Contractor release submission UI (with MetaMask signing status), Officer verification review screen, and Gov Admin approval queue.
- Add `pytest` tests covering full approve path, reject + resubmit retention, partial releases, duplicate-active `409`, and invalid receipt rejection.

## Task 12: Phase 12 — In-App Notifications and APScheduler Overdue Milestone Detection
Implement decoupled in-app notifications and deterministic overdue milestone detection per `docs/03-TRD.md` §§18–19 and `docs/06-IMPLEMENTATION-PLAN.md` §24:
- Implement `backend/app/notifications/service.py` wrapping DB inserts in isolated `try/except` blocks so notification failures never abort core transactions, and wire notifications into fund submission, officer verification, approval, rejection, AI flag, escalation, and overdue milestone events.
- Implement `GET /api/v1/notifications`, `GET /api/v1/notifications/unread-count`, `PATCH /api/v1/notifications/{id}/read`, and `PATCH /api/v1/notifications/read-all`.
- Implement `backend/app/tasks/scheduler.py` (`APScheduler AsyncIOScheduler` in FastAPI `lifespan`, interval `DEADLINE_CHECK_INTERVAL_MINUTES`) transitioning active milestones with `due_date < CURRENT_DATE` to `Missed/Overdue` idempotently and notifying assigned Officer + Gov Admin without duplicates.
- Build Client notification bell badge (polling unread count) and notification drawer/page (`/notifications`).
- Add `pytest` tests verifying overdue transition idempotency, no duplicate alerts on repeated ticks, non-atomic failure isolation, and read/read-all APIs.

## Task 13: Phase 13 — Hybrid AI/ML Risk and Anomaly Detection (`ml/` + In-Process Server Engine)
Implement the synthetic dataset generator, `IsolationForest` training pipeline, and in-process Server `BackgroundTasks` inference engine per `docs/03-TRD.md` §§16–17 and `docs/06-IMPLEMENTATION-PLAN.md` §25:
- Create `ml/generate_synthetic_data.py` and `ml/train_isolation_forest.py` generating realistic normal + anomalous public-fund records in `ml/data/synthetic_projects.csv`, calibrating thresholds, exporting `ml/models/isolation_forest.joblib` via `joblib`, and logging validation precision/recall/F1 metrics in `ml/README.md`.
- Implement `backend/app/ai/features.py`, `rules.py` (`AI-CAP-01` utilization-vs-progress mismatch, `AI-CAP-02` budget overrun trajectory, `AI-CAP-03` schedule delay using Server `Missed/Overdue` count, `AI-CAP-04` duplicate/similar invoice metadata), `model_loader.py` (`AI-CAP-05` `IsolationForest` loaded once at startup with graceful rule-only fallback if artifact missing), and `inference.py` computing integer risk score `0..100` + structured contributing factors JSON.
- Wire `FastAPI BackgroundTasks` triggers after `MilestoneDefined`, `OfficerVerified`, and `FundReleaseApproved`: when `score >= settings.AI_RISK_THRESHOLD`, persist `AIFlag` (`status='Open'`), relay `recordAIAnomaly` (`AIAnomalyRecorded`), and notify Auditors (`ACT-05`); catch and log all exceptions without ever breaking lifecycle endpoints.
- Implement `GET /api/v1/ai-risk/flags` and `GET /api/v1/ai-risk/flags/{id}` (always accompanied by the mandatory AI disclaimer metadata).
- Add `pytest` tests verifying feature extraction, each rule trigger, Isolation Forest inference, threshold crossing (`AIFlag` + `AIAnomalyRecorded`), and exception swallowing.

## Task 14: Phase 14 — Auditor Investigation Queue, MetaMask Findings, and Gov Admin Escalations
Implement Government Admin escalations and the human-in-the-loop Auditor investigation workflow per `docs/02-FRD.md` §§20–21, `docs/03-TRD.md` §§11–13, and `docs/06-IMPLEMENTATION-PLAN.md` §26:
- Implement `POST /api/v1/escalations` (`ACT-02`, requiring non-empty reason, creating permanent `Escalation` record and notifying `ACT-05`) and `GET /api/v1/escalations`.
- Implement `POST /api/v1/auditor/findings` and `GET /api/v1/auditor/findings/{id}` (`ACT-05`):
  - Auditor uploads audit report to IPFS (`reportCid`), signs `recordAuditFinding(projectId, findingId, flagId, findingOutcome, reportCid)` once via MetaMask (`flagId = 0` for Gov Admin escalations without an AI flag), and sends `tx_hash` + narrative/outcome to Server.
  - Server verifies the single mined transaction via `verifier.py`, inserts `AuditFinding`, updates linked `AIFlag` / `Escalation` status (`Reviewed — No Action` or `Escalated Externally`), and notifies `ACT-02`.
- Build Client Gov Admin "Escalate to Auditor" modal, Auditor queue (`/auditor/queue` sorted by risk score + escalations tab), Investigation Workspace (`/auditor/investigate/:id` with score ring, violet AI origin badge distinct from severity badge, contributing factors, IPFS evidence viewer, audit trail, mandatory AI disclaimer), and MetaMask Audit Finding submission form.
- Add `pytest` tests verifying escalation validation, `flagId = 0` escalation finding verification, AI flag finding verification, and RBAC.

## Task 15: Phase 15 — Public Citizen Transparency Portal
Implement the unauthenticated public transparency APIs and Citizen Portal UI per `docs/01-PRD.md` §12, `docs/02-FRD.md` §23, and `docs/06-IMPLEMENTATION-PLAN.md` §27:
- Add Gov Admin endpoint `PATCH /api/v1/auditor/findings/{id}/publish-summary` (`ACT-02`) to publish sanitized audit summaries to the public portal.
- Implement unauthenticated endpoints `GET /api/v1/public/projects` (filterable by region, category, status) and `GET /api/v1/public/projects/{id}` returning strictly non-sensitive summaries (budget, disbursed amount, financial utilization %, physical progress %, milestone statuses, public fund events, and published audit summaries — NEVER internal user emails, contractor private details, unapproved drafts, raw internal AI flags, or sensitive documents).
- Build Client Public Citizen Portal (`/` and `/projects/:id`) with clean summary KPIs, search/region/category filters, milestone progress bars, public event timeline, and published audit summary cards.
- Add `pytest` security tests asserting zero sensitive fields leak on public endpoints, plus `Vitest` rendering tests.

## Task 16: Phase 16 — Role Dashboards, Visualizations, and Dark-Mode UI Polish
Complete all role dashboards, data visualizations, and UX states per `docs/05-UI-UX-DESIGN-SPECIFICATION.md` and `docs/06-IMPLEMENTATION-PLAN.md` §28:
- Install/configure `recharts` (if not yet added) and build interactive **Physical Progress % vs Financial Utilization %** comparison charts, budget utilization breakdowns, and risk score distribution cards across Government Admin, Department Officer, Contractor, Auditor, and Citizen views.
- Ensure every interactive page has polished loading skeletons, informative empty states, RFC 7807 toast/inline error feedback, tabular numerals (`tabular-nums`) for financial figures, and verified light/dark mode contrast.
- Verify `npm run build`, `npm run typecheck`, `npm run lint`, and `Vitest` component tests pass cleanly.

## Task 17: Phase 17 — Comprehensive End-to-End Automated Test Suite Hardening
Expand and harden automated test suites across all three tiers per `docs/03-TRD.md` §26 and `docs/06-IMPLEMENTATION-PLAN.md` §29:
- `contracts/test/`: Confirm 100% of the 10 events, 10 functions, access control reverts, and edge validations pass under `npx hardhat test`.
- `backend/tests/`: Add integration workflow tests covering multi-role RBAC matrix (`ACT-01..ACT-06`), full fund lifecycle state machine, indexer deduplication, scheduler overdue transitions, and AI risk flagging.
- `frontend/src/`: Add `Vitest` tests covering `<ProtectedRoute />` role boundaries, `<AIDisclaimer />` presence on AI screens, form validation schemas, and public portal rendering.
- Verify `npm run test`, `npm run lint`, and `npm run build` pass at workspace root with zero warnings/errors.

## Task 18: Phase 18 — Deterministic Seed Data and 23-Step Viva Demo Scenario
Create the turnkey demo seeding pipeline and viva walkthrough script per `docs/06-IMPLEMENTATION-PLAN.md` §§30, 39, 40:
- Implement `data/seed_demo_scenario.py` populating:
  - Demo accounts for all 5 authenticated roles (`Platform Admin`, `Government Admin`, `Department Officer`, `Contractor` linked to Hardhat Account #1, `Auditor` linked to Hardhat Account #2) with documented demo credentials.
  - Representative infrastructure projects (normal healthy project, high financial-vs-physical mismatch project `80%` spend vs `25%` progress, overdue milestone project, duplicate-invoice anomaly project, and completed project with published audit summary) anchored on local Hardhat node with indexed events and AI flags.
- Document the exact 1-page local startup & 23-step viva demo runbook in `README.md`.

## Task 19: Phase 19 — Final Hardening, Live Stack Verification, and Documentation Sync
Perform final end-to-end verification and repository polish per `docs/06-IMPLEMENTATION-PLAN.md` §31:
- Audit logs and error handlers to confirm secrets (`JWT_SECRET_KEY`, `BLOCKCHAIN_SIGNER_PRIVATE_KEY`, `PINATA_JWT`, password hashes) are never exposed in responses or logs.
- Run full root verification (`npm run build`, `npm run lint`, `npm run typecheck`, `npm run test`) and verify clean startup of Hardhat node, FastAPI Server, and Vite Client.
- Sync final verified commands in `AGENTS.md` and `.gsd/STATE.md`.
