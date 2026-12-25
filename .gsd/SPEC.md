# SPEC.md — Project Specification

> **Status**: `FINALIZED`
>
> **Authoritative Design Baseline**: `docs/00-PROJECT-DEFINITION.md` (v0.3.0) through `docs/06-IMPLEMENTATION-PLAN.md` (v1.1.1).

## Vision
AI Powered Decentralized Public Fund Tracking and Fraud Detection Platform is a web-based final-year engineering demonstration prototype that brings end-to-end transparency, tamper-evident blockchain anchoring, off-chain IPFS evidence traceability, and human-in-the-loop hybrid AI anomaly detection to public infrastructure fund lifecycles across six actor roles (Platform Admin, Government Admin, Department Officer, Contractor, Auditor, and public Citizen).

## Goals
1. **Fund & Progress Transparency** — Track project creation, budget allocation, milestones, partial/resubmitted fund releases, and keep Officer-verified physical progress (%) distinct from financial utilization (%).
2. **Tamper-Evident Blockchain Audit Layer** — Anchor all 10 confirmed lifecycle events on a local Hardhat EVM network (`chainId: 31337`) via `PublicFundTracker.sol` (Solidity `^0.8.20` + OpenZeppelin 5.x) using hybrid signing (Server Relayer Account #0 for admin/system events; MetaMask browser wallet for Contractor requests and Auditor findings) and an in-process Server indexer.
3. **IPFS Evidence Traceability** — Upload invoices, site photos, verification reports, and audit reports through the Server to Pinata IPFS (`IPFS_STORAGE_MODE=pinata`, with optional `local` offline viva fallback), storing CIDs in PostgreSQL and anchoring them on-chain.
4. **Explainable Human-in-the-Loop AI Risk Detection** — Run asynchronous (`FastAPI BackgroundTasks`) hybrid rule-based + `scikit-learn` `IsolationForest` risk scoring (`0–100`) with human-readable contributing factors; surface flagged cases and formal Government Admin escalations to the Auditor queue with the mandatory disclaimer (*"AI risk flags indicate anomalous patterns and do not establish fraud or corruption."*).
5. **Polished Role-Specific Client & Public Citizen Portal** — Deliver a modern React + Vite + TypeScript + Tailwind CSS + shadcn/ui Client (with light/dark mode) serving role-bounded dashboards plus a no-login Citizen transparency portal.

## Non-Goals (Out of Scope)
- Real government payment processing, banking gateways, PFMS, or Aadhaar/SSO integration.
- Proving legal fraud, guilt, or corruption via AI, or auto-freezing funds without human decisions.
- Microservices, Kubernetes, Redis/Celery/Kafka, custom blockchains, or mainnet deployment.
- Encrypted IPFS access control, mobile native apps, or email/SMS notification infrastructure (in-app notifications only).

## Constraints
- **Terminology Standard (`AGENTS.md`)**: Always use **Client** (`client/`) for the React + Vite app and **Server** (`server/`) for the Python + FastAPI single-process app across code, directories, and documentation.
- **Single-Laptop Demonstrability**: Entire stack (Client `:5173`, Server `:8000` on Python 3.12, PostgreSQL 15+ `:5432`, Hardhat local node `:8545`) runs locally on Windows.
- **Data Layer Separation**: PostgreSQL is the authoritative operational store (UUID PKs + `BIGINT on_chain_id`); Blockchain is the immutable audit/anchoring layer.
- **Auth & RBAC**: `PyJWT` (HS256, 60-min expiry) + direct `bcrypt` (12 rounds) with live PostgreSQL active/role verification on every request; wallet connection is strictly separate from JWT login.

## Success Criteria
- [ ] Monorepo (`client/`, `server/`, `contracts/`, `ml/`, `data/`) builds, lints, typechecks, and passes unit/integration tests cleanly from root scripts.
- [ ] `PublicFundTracker.sol` compiles and passes Hardhat tests covering all 10 events, 10 functions, access modifiers, and OpenZeppelin 5.x `Ownable(initialOwner)`.
- [ ] PostgreSQL schema (11 tables via Alembic) and live-DB JWT RBAC enforce strict boundaries across all 6 actor roles.
- [ ] Full fund lifecycle works end-to-end: Project creation -> Budget allocation & Officer assignment -> Milestone definition & physical progress -> Contractor MetaMask fund request with IPFS evidence -> Officer verification -> Gov Admin approval/rejection -> In-process Indexer audit trail.
- [ ] APScheduler marks past-due active milestones `Missed/Overdue` idempotently and dispatches in-app notifications.
- [ ] Hybrid AI module (`ml/` trained `IsolationForest` + 4 deterministic rules) runs via `BackgroundTasks`, records `AIFlag` + `AIAnomalyRecorded` above threshold, and never aborts core lifecycle actions on error.
- [ ] Auditor investigates AI flags and Gov Admin escalations, uploads IPFS report, and records `AuditFindingRecorded` via single MetaMask transaction (`flagId = 0` for non-AI escalations).
- [ ] Public Citizen portal renders non-sensitive project summaries, timelines, and published audit summaries in both light and dark modes.

## Technical Requirements

| Requirement | Priority | Notes |
|-------------|----------|-------|
| Client (`client/`) | Must-have | React 18+ + Vite 5+ + TypeScript + Tailwind CSS + shadcn/ui + ethers.js v6 |
| Server (`server/`) | Must-have | Python 3.12 + FastAPI + SQLAlchemy 2.0 async + Alembic + PyJWT + bcrypt + web3.py v6 + httpx + APScheduler |
| Database | Must-have | PostgreSQL 15+ (`localhost:5432/public_fund_db`) |
| Smart Contracts (`contracts/`) | Must-have | Hardhat 2.x (`chainId: 31337`) + Solidity `^0.8.20` + OpenZeppelin 5.x (`PublicFundTracker.sol`) |
| IPFS Storage | Must-have | Pinata REST API (`IPFS_STORAGE_MODE=pinata`) + optional `local` fallback (`PDF/JPEG/PNG <= 15 MB`) |
| AI/ML (`ml/` & `server/app/ai/`) | Must-have | Rule-based signals (`AI-CAP-01..04`) + `scikit-learn` `IsolationForest` (`AI-CAP-05`) + `joblib` |

---

*Last updated: 2026-12-25*
