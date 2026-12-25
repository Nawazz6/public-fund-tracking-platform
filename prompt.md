# Project Execution Instructions (Ralph Loop & GSD Guardrails)

Follow these non-negotiable project rules in every iteration:

1. **Read First**:
   - Check `progress.txt` and `.gsd/STATE.md` to identify the exact next incomplete `## Task N:` in `TASKS.md`.
   - Complete **only one `## Task N:`** per iteration. Never edit `TASKS.md` (it is read-only).
   - Consult `AGENTS.md`, `PROJECT_RULES.md`, `docs/03-TRD.md`, `docs/05-UI-UX-DESIGN-SPECIFICATION.md`, and the matching phase in `docs/06-IMPLEMENTATION-PLAN.md` before writing code.

2. **Mandatory Terminology (`AGENTS.md`)**:
   - React + Vite + TypeScript app (`frontend/`) = **Client** (never "frontend", "front-end client", or "frontend server").
   - Python + FastAPI single-process app (`backend/`) = **Server** (never "backend" or "backend server").
   - AI risk outputs are human-in-the-loop anomaly signals ONLY — always display: *"AI risk flags indicate anomalous patterns and do not establish fraud or corruption."*

3. **Windows PowerShell & Toolchain Discipline (`PROJECT_RULES.md`)**:
   - Host shell is Windows PowerShell 5.1: **NEVER use `&&` or `||`** in shell commands. Run one command per call and check output/exit status.
   - Always use the Server Python 3.12 virtualenv executable: `backend\.venv\Scripts\python.exe` (never global `python`, which is 3.15).
   - Use **Context7 MCP** (`context7_context7`) when checking library APIs (OpenZeppelin 5.x, Hardhat 2.x, `web3.py` v6, SQLAlchemy 2.0 async, Alembic, `ethers.js` v6, `shadcn/ui`, `recharts`).
   - For UI tasks when dev servers are running, verify visually with **Chrome DevTools** / `browser` subagent.

4. **Empirical Verification & Backpressure Before Completing an Iteration**:
   - Run all root backpressure commands and confirm exit code `0`:
     - `npm run build`
     - `npm run lint`
     - `npm run typecheck`
     - `npm run test`
   - Update `.gsd/STATE.md` and `.gsd/ROADMAP.md` with current phase progress.
   - Append timestamped `Started` and `Completed` entries to `progress.txt` (never delete prior lines).
   - Stage and commit verified work atomically (`git add -A`, then `git commit -m "feat(phase-N): concise summary"`, and confirm with `git log -1 --oneline`).
