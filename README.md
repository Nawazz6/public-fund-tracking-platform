# AI Powered Decentralized Public Fund Tracking and Fraud Detection Platform

Final-year Electronics and Computer Science Engineering (ECS) demonstration platform integrating:
- **Client (`client/`)**: React 18 + Vite 5 + TypeScript + Tailwind CSS 3.4 + shadcn/ui + ethers.js v6
- **Server (`server/`)**: Single-process Python 3.12 + FastAPI + SQLAlchemy 2.0 async + Alembic + PyJWT + bcrypt + web3.py v6 + httpx + APScheduler
- **Database**: PostgreSQL 16 (`docker-compose.yml` on `127.0.0.1:5432/public_fund_db`)
- **Blockchain (`contracts/`)**: Hardhat (compile, test, deploy) + Anvil as the local blockchain with saved state (`chainId: 31337`) + `PublicFundTracker.sol` (`^0.8.20` + OpenZeppelin 5.x)
- **IPFS**: Pinata API (`IPFS_STORAGE_MODE=pinata`) with offline viva fallback (`IPFS_STORAGE_MODE=local`)
- **AI/ML (`ml/` & `server/app/ai/`)**: Hybrid rule-based + `scikit-learn` `IsolationForest` anomaly detection (`FastAPI BackgroundTasks`)

> *"AI risk flags indicate anomalous patterns and do not establish fraud or corruption."*

---

## Documentation Baseline (`docs/`)

1. `docs/00-PROJECT-DEFINITION.md` (v0.3.0)
2. `docs/01-PRD.md` (v1.1.0)
3. `docs/02-FRD.md` (v1.0.2)
4. `docs/03-TRD.md` (v1.0.2)
5. `docs/04-SYSTEM-ARCHITECTURE.md` (v1.0.4)
6. `docs/05-UI-UX-DESIGN-SPECIFICATION.md` (v1.0.3)
7. `docs/06-IMPLEMENTATION-PLAN.md` (v1.1.1)

---

## Local Development Quick Start (Windows PowerShell)

### 1. Start PostgreSQL 16 (requires Docker Desktop running)
```powershell
docker compose up -d
```

### 2. Start the Local Blockchain (Anvil, `http://127.0.0.1:8545`, Chain ID `31337`)
```powershell
npm --prefix contracts run node
```

The chain is saved in `contracts/.anvil/`, so it survives restarts. The database and this folder belong together: if you reset one, reset the other.

### 3. Deploy the Smart Contract (only needed on a new chain; safe to repeat)
In another terminal (while the blockchain is running):
```powershell
npm --prefix contracts run deploy:local
```

If `contracts/.anvil/` was lost but the database still has projects, deploy, keep the Server stopped, and rebuild the chain from the database:
```powershell
Set-Location server
.\.venv\Scripts\python.exe -m app.scripts.restore_chain
```
Then, for the Contractor and Auditor accounts in MetaMask, use **Settings > Developer tools > Delete activity and nonce data** (older versions: **Advanced > Clear activity tab data**). It still counts transactions from the old chain, so new ones would never confirm.

### 4. Start FastAPI Server (`http://127.0.0.1:8000`)
```powershell
Set-Location server
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### 5. Start Vite Client (`http://127.0.0.1:5173`)
```powershell
npm --prefix client run dev
```

---

## Root Verification Commands (GSD & Ralph Loop Backpressure)

Run from the repository root:

```powershell
npm run build
npm run lint
npm run typecheck
npm run test
```

## Autonomous Execution (Ralph Loop / GSD)

- **GSD State & Roadmap**: `.gsd/SPEC.md`, `.gsd/ROADMAP.md`, `.gsd/STATE.md`
- **Ralph Loop Sidebar Config** (pre-configured in `.vscode/settings.json`):
  - Task File: `TASKS.md`
  - Prompt File: `prompt.md`
  - Progress File: `progress.txt`
