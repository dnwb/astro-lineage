---
description: Load thin lasaflow project context and skill pointers at session start
---

# Lasaflow Session Start

Use this project-local workflow on platforms that do not run a project `SessionStart` hook. Do not copy the `lasaflow` source tree into this repository.

1. Resolve `<lasaflow-skill>` in this order:
   - `$LASAFLOW_SKILL_DIR` when set;
   - the `Lasaflow skill` path recorded inside `AGENTS.md` (`LASAFLOW:START` ... `LASAFLOW:END`), when present;
   - `.agents/skills/lasaflow` or `.agent/skills/lasaflow` inside this project;
   - `~/.agents/skills/lasaflow` or the active agent's loaded `lasaflow` skill directory.
2. Run the thin session injector from the repository root and read its stdout:
   ```bash
   python3 "<lasaflow-skill>/scripts/inject_session_context.py"
   ```
3. Read `WORKFLOW.md`, `PHYSICAL.md`, or `SESSION-STATE.md` only when the current task depends on them (`SESSION-STATE.md` is resume scratch for interrupted work, not scientific evidence).
4. Proceed directly with the user's request. Do not run `scigit.py recommend` at session start, and do not create a second task ledger.
