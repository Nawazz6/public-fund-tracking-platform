# AGENTS.md

## Current state

- Git repo on branch `main`. All design and planning documents (`docs/00-PROJECT-DEFINITION.md` through `docs/06-IMPLEMENTATION-PLAN.md`) are **APPROVED**.
- **Phases 0 through 16 (Tasks 1 through 16) are COMPLETE and empirically verified.** Monorepo directories (`client/`, `server/`, `contracts/`, `ml/`, `data/`), Python 3.12 virtualenv (`server/.venv`), Hardhat 2.x workspace with `PublicFundTracker.sol` (`10` frozen events, `10` frozen methods, `12` passing Hardhat tests, deployed to `0x5FbDB2315678afecb367f032d93F642f64180aa3` with exported ABI manifests), Client design tokens + Radix UI primitives + custom `DatePicker` + `BudgetAmountInput` + cascading `IndiaLocationFields` + light/dark theme + `AppShell` + `PublicLayout` + `AuthProvider` + `<ProtectedRoute />` + live `/login`, `/admin/users`, `/projects`, `/projects/new`, `/projects/:id/manage` (with live Milestones, Finances & Fund Release Ledger, Evidence & IPFS, and Audit Trail tabs), `/releases/submit` (Contractor MetaMask submission + resubmission), and `/releases/review` (Officer verification + Gov Admin approval/rejection queue) + `<EvidenceUploadZone />` + `<EvidenceCard />` + `<DocumentPreviewModal />` + `WalletProvider` (`ethers.js` v6 MetaMask integration + `WalletStatusControl` + `WalletSigningModal`) + `<AuditTrailTimeline />` + `NotificationProvider` + `<NotificationBell />` (30 s unread polling) + live `/notifications` + `?tab=` deep links on `/projects/:id/manage` + live `/auditor/queue` (AI flags + Escalations tabs), `/auditor/investigate/:flagId` and `/auditor/escalations/:escalationId` (evidence + one-signature MetaMask finding, with recovery if saving fails after signing), `/escalations` and `/findings/:findingId` (Government Admin + Auditor), "Escalate to Auditor" on Active projects, and the public website `/` + `/projects/:id` (`client/src/pages/public/`, no login) with the Government Admin's public summary card on the finding page and a Findings tab on `/escalations` + a dashboard per role at `/dashboard` (`client/src/pages/dashboard/`), money and work charts (`client/src/components/charts/`), an AI risk summary and audit findings on the project Overview tab, and success pop-ups (`client/src/lib/toast.ts`) (`88` passing Vitest tests), Server foundation + PostgreSQL 16 schema (12 SQLAlchemy 2.0 ORM models + reversible Alembic migrations at `7c1e5d2a9f40`) + JWT (`PyJWT`) + `bcrypt` + live-DB RBAC + `/api/v1/auth/*` + `/api/v1/admin/users` + `/api/v1/projects*` + `/api/v1/milestones*` + `/api/v1/documents*` (`server/app/ipfs/pinata.py` supporting Pinata & offline `local` fallback) + `/api/v1/fund-releases*` (5-state Contractor -> Officer -> Gov Admin lifecycle with MetaMask receipt verification, partial releases, duplicate-active `409`, and atomic relayer rollback) + idempotent `bootstrap_admin` + `web3.py` 7.x `BlockchainRelayer`, `WalletTransactionVerifier`, in-process `BlockchainEventIndexer` in FastAPI lifespan, `GET /api/v1/projects/{id}/audit-trail`, non-blocking `server/app/notifications/service.py` + `/api/v1/notifications*`, and the in-process APScheduler overdue milestone check `server/app/tasks/scheduler.py` + hybrid AI risk detection (`server/app/ai/`, `ml/`, `GET /api/v1/ai-risk/flags*`, run in `BackgroundTasks` after `MilestoneDefined`, `OfficerVerified` and `FundReleaseApproved`) + Auditor cases (`server/app/services/investigation_service.py`, `/api/v1/escalations*`, `/api/v1/ai-risk/flags/{id}/start-review`, `/api/v1/auditor/findings*`) + public website data (`server/app/services/public_service.py`, `/api/v1/public/*`, read-only, no login) + role dashboards (`server/app/services/dashboard_service.py`, `/api/v1/dashboard/*`) and progress history (`server/app/services/progress_history.py`) (`105` passing pytest tests), `docker-compose.yml`, `.gsd/` state files, and Ralph Loop files (`TASKS.md`, `prompt.md`, `progress.txt`, `.vscode/settings.json`) are initialized.
- **Next step**: the project owner's own UI changes first, then **Task 17 / Phase 17 (Testing and Integration)** per `docs/06-IMPLEMENTATION-PLAN.md` §29, `.gsd/ROADMAP.md`, and `TASKS.md` (`Task 17`).

## Selected stack (approved & scaffolded baseline)

| Layer | Technology |
|---|---|
| **Client** (`client/`) | React 18 + Vite 5 + TypeScript (`.tsx`) + Tailwind CSS 3.4 + shadcn/ui + ethers.js v6 (dark mode in scope) |
| **Server** (`server/`) | Python 3.12 (`py -3.12`) + FastAPI (single process) |
| Database | PostgreSQL 16 via `docker-compose.yml` (`127.0.0.1:5432/public_fund_db`, SQLAlchemy 2.0 async + Alembic) |
| Smart contracts (`contracts/`) | Solidity `0.8.24` (`^0.8.20`, `PublicFundTracker.sol`) + OpenZeppelin 5.x + Hardhat 2.22+ for compile/test/deploy; Anvil 1.7 as the local node with state saved in `contracts/.anvil/` (`chainId: 31337`) |
| IPFS | Pinata API (`IPFS_STORAGE_MODE=pinata` primary; `local` fallback for offline demo safety) |
| AI/ML (`ml/` & `server/app/ai/`) | scikit-learn (`IsolationForest`) + rule-based hybrid, in-process within Server (`BackgroundTasks`); scoring and calibration in `ml/README.md` |
| Auth | JWT-based application auth (`PyJWT` HS256 + direct `bcrypt`, live DB role/status check); MetaMask wallet connection separate (Contractor & Auditor writes only) |

## Verified toolchain commands (Windows PowerShell 5.1 — do NOT chain with `&&` or `||`)

### 1. Install (run once after clone)
```powershell
py -3.12 -m venv server\.venv
server\.venv\Scripts\pip.exe install -r server\requirements.txt
npm --prefix contracts install
npm --prefix client install
# Train the AI model (gitignored; without it the Server uses rules only)
server\.venv\Scripts\python.exe ml\train_isolation_forest.py
```

### 2. Local dev services (run in separate terminals)
```powershell
# Database (requires Docker Desktop running)
docker compose up -d

# Local blockchain: Anvil, saved in contracts/.anvil/ (http://127.0.0.1:8545, chainId 31337)
npm --prefix contracts run node

# Deploy PublicFundTracker.sol (only needed on a new chain; skips if already deployed)
npm --prefix contracts run deploy:local

# Server (http://127.0.0.1:8000) — run from server/
Set-Location server
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# Client (http://127.0.0.1:5173)
npm --prefix client run dev
```

### 3. Build, Lint, Typecheck, and Test (verified from workspace root)
```powershell
npm run build      # Hardhat compile + Python bytecode check + tsc -b & Vite build
npm run lint       # Server Ruff check (app, tests) + Client ESLint
npm run typecheck  # Client tsc -b --noEmit
npm run test       # Hardhat Mocha/Chai + Server pytest + Client Vitest
```

### 4. Tier-specific commands
```powershell
npm --prefix contracts run compile
npm --prefix contracts run test
npm --prefix contracts run deploy:local
server\.venv\Scripts\python.exe -m pytest server\tests
server\.venv\Scripts\python.exe -m ruff check server\app server\tests
# Run Alembic migrations (from server/)
Set-Location server; .\.venv\Scripts\python.exe -m alembic upgrade head
# Rebuild a lost local chain from PostgreSQL (Server stopped, contract deployed; from server/)
Set-Location server; .\.venv\Scripts\python.exe -m app.scripts.restore_chain
# Preview AI risk scores, saves nothing (from server/; --create-flags saves permanent flags)
Set-Location server; .\.venv\Scripts\python.exe -m app.scripts.check_ai_risk
# Bootstrap initial Platform Admin (idempotent, from server/)
Set-Location server; .\.venv\Scripts\python.exe -m app.scripts.bootstrap_admin
npm --prefix client run typecheck
npm --prefix client run lint
npm --prefix client run test
npm --prefix client run build
```

## Local blockchain rules

- `contracts/.anvil/` and the PostgreSQL database belong together: reset both or neither.
- `restore_chain` cannot re-sign audit findings (only the Auditor's wallet can). It reports how many it skipped; they stay in PostgreSQL and the app.
- The approved docs still name `npx hardhat node`; `npm --prefix contracts run node` now starts Anvil instead.

## Public website rules

- `server/app/schemas/public.py` lists every field citizens can receive. Never reuse an internal schema on `/api/v1/public/*`.
- Approved release amounts, site addresses and overdue milestones are public; requests, rejections, AI flags, wallets, document links and transaction hashes are not.
- Opening a public page ends the session of that tab, so signed-in pages must link to it in a new tab.

## Visual style rules

- The app is called **OpenFlow - Public Fund Tracker**. The logo is drawn twice, in `components/shared/Logo.tsx` and `client/public/favicon.svg`: change both together.
- Style: accessible Swiss minimalism in cream and slate. Tokens are in `client/src/index.css`; never write a hex color in a component.
- Never fill a large area with green, because green means work done. `sage-soft` marks only the active menu item.
- The public home page follows the owner's own design: white top bar, slate opening (`hero`) with the search box, totals across its edge, project cards, four payment steps. It uses IBM Plex Sans only.
- The public project page follows the owner's design too: slate heading, money, milestones and audit results on the left, details and timeline on the right.
- `.public-site` gives the public website a warmer cream than the workspace.
- The owner approved the pages inside each login as they are. Do not restyle them without being asked.

## Dashboard and chart rules

- Money is always `--chart-money` (blue) and work is always `--chart-work` (green, dashed as a line), in every chart and bar.
- Every progress bar uses `MoneyBar` / `WorkBar` (`components/shared/ProgressBars.tsx`), `BudgetBar` or `SegmentBar`: amount with its share in brackets, and a pop-up on hover or tap. Bar colors are the `data-bar` tones in `index.css`.
- A success message without a transaction hash is a pop-up (`showToast`). Errors and hashes stay on the page.
- Show `<AIDisclaimer />` wherever an AI score appears.

## Terminology standard

- Always use **Client** (`client/`) for the React + Vite + TypeScript application and **Server** (`server/`) for the Python + FastAPI application — consistently across all code, directory names, scripts, and documentation.

## Approved documentation baseline (`docs/`)

1. `docs/00-PROJECT-DEFINITION.md` — v0.3.0 (BASELINE APPROVED)
2. `docs/01-PRD.md` — v1.2.0 (APPROVED)
3. `docs/02-FRD.md` — v1.1.0 (APPROVED)
4. `docs/03-TRD.md` — v1.0.4 (APPROVED)
5. `docs/04-SYSTEM-ARCHITECTURE.md` — v1.0.4 (APPROVED)
6. `docs/05-UI-UX-DESIGN-SPECIFICATION.md` — v1.0.4 (APPROVED)
7. `docs/06-IMPLEMENTATION-PLAN.md` — v1.1.3 (APPROVED)

## For future sessions (GSD & Ralph Loop)

- Keep `AGENTS.md`, `.gsd/STATE.md`, and `progress.txt` in sync as phases complete.
- Trust executable config (`package.json`, `scripts/monorepo-runner.mjs`, `server/pyproject.toml`, `contracts/hardhat.config.js`) over stale prose.
- Read the matching phase in `docs/06-IMPLEMENTATION-PLAN.md` and `docs/03-TRD.md` before making architectural or schema decisions.
