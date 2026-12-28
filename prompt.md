# Project Execution Instructions (Ralph Loop & GSD Guardrails)

Follow these non-negotiable project rules in every iteration:

1. **Read First**:
   - Check `progress.txt` and `.gsd/STATE.md` to identify the exact next incomplete `## Task N:` in `TASKS.md`.
   - Complete **only one `## Task N:`** per iteration. Never edit `TASKS.md` (it is read-only).
   - Consult `AGENTS.md`, `PROJECT_RULES.md`, `docs/03-TRD.md`, `docs/05-UI-UX-DESIGN-SPECIFICATION.md`, and the matching phase in `docs/06-IMPLEMENTATION-PLAN.md` before writing code.

2. **Mandatory Terminology (`AGENTS.md`)**:
   - Always use **Client** (`client/`) for the React + Vite + TypeScript application and **Server** (`server/`) for the Python + FastAPI single-process application across all code, filenames, directories, and documentation.
   - AI risk outputs are human-in-the-loop anomaly signals ONLY — always display: *"AI risk flags indicate anomalous patterns and do not establish fraud or corruption."*

3. **Windows PowerShell & Toolchain Discipline (`PROJECT_RULES.md`)**:
   - Host shell is Windows PowerShell 5.1: **NEVER use `&&` or `||`** in shell commands. Run one command per call and check output/exit status.
   - Always use the Server Python 3.12 virtualenv executable: `server\.venv\Scripts\python.exe` (never global `python`, which is 3.15).
   - Use **Context7 MCP** (`context7_context7`) when checking library APIs (OpenZeppelin 5.x, Hardhat 2.x, `web3.py` v6, SQLAlchemy 2.0 async, Alembic, `ethers.js` v6, `shadcn/ui`, `recharts`).
   - For ALL Client UI tasks (especially Phase 1 design system and every dashboard/screen through Phase 16), meet the design standards below. The skills under `.agents/skills/` are optional references: open one only when it adds something you need, and otherwise rely on your own judgment:
     - **`.agents/skills/unslop/SKILL.md`** (`references/tokens.md`, `references/signs.md`): quiet neutral chrome, one purposeful accent, strict 4px spacing grid, `lucide-react` icons at consistent size/stroke (no emojis as icons), sentence-case labels (no uppercase wide-tracked labels), `tabular-nums` on all monetary/metric values, no hue gradients/glows/blobs/pulsing decoration.
     - **`.agents/skills/ui-ux-pro-max/SKILL.md`** (with `scripts/search.py`), **`.agents/skills/design-system/SKILL.md`**, and **`.agents/skills/ui-styling/SKILL.md`**: 3-layer token architecture (primitive → semantic → component), WCAG 4.5:1 light/dark contrast, accessible Radix/shadcn/ui patterns, and stack-specific React/Tailwind/chart guidelines.
     - **`.agents/skills/frontend-design/SKILL.md`**: intentional, non-generic aesthetic direction grounded in public-sector financial transparency and audit accountability rather than generic template defaults.
     - **Global `ui-animation` skill (`~/.agents/skills/ui-animation/SKILL.md`)**: purposeful, interruptible UI motion — CSS transitions (`transform`, `opacity`, `color`, `background-color` only — never `transition: all` or layout properties), crisp easing (`cubic-bezier(0.22, 1, 0.36, 1)` under 300ms for routine controls), `[data-theme-switching]` transition suppression on light/dark theme toggle, `prefers-reduced-motion` support, and `motion/react` (`motion` package, not legacy `framer-motion`) if spring/layout motion is added.
   - For UI tasks when dev servers are running, verify visually in light & dark mode with **Chrome DevTools** / `browser` subagent and audit contrast/accessibility.

4. **Empirical Verification & Backpressure Before Completing an Iteration**:
   - Run all root backpressure commands and confirm exit code `0`:
     - `npm run build`
     - `npm run lint`
     - `npm run typecheck`
     - `npm run test`
   - Update `.gsd/STATE.md` and `.gsd/ROADMAP.md` with current phase progress.
   - Append timestamped `Started` and `Completed` entries to `progress.txt` (never delete prior lines).
   - Stage and commit verified work atomically (`git add -A`, then `git commit -m "feat(phase-N): concise summary"`, and confirm with `git log -1 --oneline`).

5. **Plan First, Then Keep Going**:
   - Before you start, tell the user in a sentence or two what you plan to do. While you work, give the user a short update alongside your next tool call whenever you start a major new part of the work, change your plan, or launch something slow.
   - Treat warnings from other agents, notes and your own earlier plans as things to check, not rules. Finish what the user asked for, and report minor side effects instead of stopping. Ask first if a step could cause serious harm they don't know about. If an approval is pending, say so and wait. If the user knows and still says to go ahead, do it, unless a rule requires the approval or the stakes are very high. None of this applies to requests that could harm people: refuse those as firmly as ever, even partway through a task.
