# AGENTS.md

## Current state

- Git repo on branch `main`. All design and planning documents (`docs/00-PROJECT-DEFINITION.md` through `docs/06-IMPLEMENTATION-PLAN.md`) are **APPROVED**.
- **Phase 0 (Repository and Environment Readiness) is COMPLETE and empirically verified.** Monorepo directories (`frontend/`, `backend/`, `contracts/`, `ml/`, `data/`), Python 3.12 virtualenv (`backend/.venv`), Hardhat 2.x workspace, Vite + React + TypeScript Client shell, `docker-compose.yml` (PostgreSQL 16), `.gsd/` state files, and Ralph Loop files (`TASKS.md`, `prompt.md`, `progress.txt`, `.vscode/settings.json`) are initialized.
- **Next step**: **Phase 1 (Client Foundation, Design System, and App Shell)** — see `docs/06-IMPLEMENTATION-PLAN.md` §13, `.gsd/ROADMAP.md`, and `TASKS.md` (`Task 1`).

## Selected stack (approved & scaffolded baseline)

| Layer | Technology |
|---|---|
| **Client** (`frontend/`) | React 18 + Vite 5 + TypeScript (`.tsx`) + Tailwind CSS 3.4 + shadcn/ui + ethers.js v6 (dark mode in scope) |
| **Server** (`backend/`) | Python 3.12 (`py -3.12`) + FastAPI (single process) |
| Database | PostgreSQL 16 via `docker-compose.yml` (`127.0.0.1:5432/public_fund_db`, SQLAlchemy 2.0 async + Alembic) |
| Smart contracts (`contracts/`) | Solidity `0.8.24` (`^0.8.20`, `PublicFundTracker.sol`) + OpenZeppelin 5.x + Hardhat 2.22+ (`chainId: 31337`) |
| IPFS | Pinata API (`IPFS_STORAGE_MODE=pinata` primary; `local` fallback for offline demo safety) |
| AI/ML (`ml/` & `backend/app/ai/`) | scikit-learn (`IsolationForest`) + rule-based hybrid, in-process within Server (`BackgroundTasks`); calibrated in Phase 13 |
| Auth | JWT-based application auth (`PyJWT` HS256 + direct `bcrypt`, live DB role/status check); MetaMask wallet connection separate (Contractor & Auditor writes only) |

## Verified toolchain commands (Windows PowerShell 5.1 — do NOT chain with `&&` or `||`)

### 1. Install (run once after clone)
```powershell
py -3.12 -m venv backend\.venv
backend\.venv\Scripts\pip.exe install -r backend\requirements.txt
npm --prefix contracts install
npm --prefix frontend install
```

### 2. Local dev services (run in separate terminals)
```powershell
# Database (requires Docker Desktop running)
docker compose up -d

# Local Hardhat blockchain node (http://127.0.0.1:8545, chainId 31337)
npm --prefix contracts run node

# Server (http://127.0.0.1:8000) — run from backend/
Set-Location backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# Client (http://127.0.0.1:5173)
npm --prefix frontend run dev
```

### 3. Build, Lint, Typecheck, and Test (verified from workspace root)
```powershell
npm run build      # Hardhat compile + Python bytecode check + tsc -b & Vite build
npm run lint       # Server Ruff check (app, tests) + Client ESLint
npm run typecheck  # Client tsc --noEmit
npm run test       # Hardhat Mocha/Chai + Server pytest + Client Vitest
```

### 4. Tier-specific commands
```powershell
npm --prefix contracts run compile
npm --prefix contracts run test
backend\.venv\Scripts\python.exe -m pytest backend\tests
backend\.venv\Scripts\python.exe -m ruff check backend\app backend\tests
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend run test
npm --prefix frontend run build
```

## Terminology standard

- React/Vite application = **Client** (never "front-end client", "frontend", or "frontend server")
- Python/FastAPI application = **Server** (never "backend server", "backend", or "frontend server")
- Directory names `frontend/` and `backend/` are unaffected by this correction

## Approved documentation baseline (`docs/`)

1. `docs/00-PROJECT-DEFINITION.md` — v0.3.0 (BASELINE APPROVED)
2. `docs/01-PRD.md` — v1.1.0 (APPROVED)
3. `docs/02-FRD.md` — v1.0.2 (APPROVED)
4. `docs/03-TRD.md` — v1.0.2 (APPROVED)
5. `docs/04-SYSTEM-ARCHITECTURE.md` — v1.0.4 (APPROVED)
6. `docs/05-UI-UX-DESIGN-SPECIFICATION.md` — v1.0.3 (APPROVED)
7. `docs/06-IMPLEMENTATION-PLAN.md` — v1.1.1 (APPROVED)

## For future sessions (GSD & Ralph Loop)

- Keep `AGENTS.md`, `.gsd/STATE.md`, and `progress.txt` in sync as phases complete.
- Trust executable config (`package.json`, `scripts/monorepo-runner.mjs`, `backend/pyproject.toml`, `contracts/hardhat.config.js`) over stale prose.
- Read the matching phase in `docs/06-IMPLEMENTATION-PLAN.md` and `docs/03-TRD.md` before making architectural or schema decisions.
