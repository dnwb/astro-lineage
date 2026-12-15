## Agent skills

撰写或修改技术文档与项目流程说明时，必须按 `~/STE.md` 的「业务规则」节执行；物理与科学内容不适用该规则。
工作区布局：`/home/long/astro-lineage` 为 bare 仓库；开发与测试在 `/home/long/astro-lineage-dev`（`develop`），生产预览服务（`astrolineage-web.service`, `:4321`）与定时任务在 `/home/long/astro-lineage-cron`（`master`）。
代码或数据合入 `master` 后，在 `/home/long/astro-lineage-cron` 执行 `git pull --ff-only origin master && npm run build && systemctl --user restart astrolineage-web.service` 使 `:4321` 生效。

所有发布时间以北京时间（UTC+8）为准。差异检查优先使用 `git diff --stat`，排查 `src/data/` 时按具体文件路径或 `--stat` 限制范围。

### Navigation & Standards

- **System blueprint**: `ARCHITECTURE.md`（`docs/adr/` 为历史决策存档，日常开发无需阅读）
- **Domain terminology**: `GLOSSARY.md`
- **Coding & review standards**: `CODING_STANDARDS.md`
- **Service topology & operations**: `docs/runbooks/service-topology-and-operations.md`
- **Agent context policy**: `docs/agent-context-policy.md`
- **Issue tracker & triage**: `docs/agents/issue-tracker.md`, `docs/agents/triage-labels.md`
- **Domain layout**: `docs/agents/domain.md` (single-context repository)
- **Pi project agent**: `.pi/APPEND_SYSTEM.md`

<!-- LASAFLOW:START -->

## Lasaflow Runtime Pointers

Edits outside `LASAFLOW:START` and `LASAFLOW:END` are preserved. Edits inside this block can be overwritten by `agents_block.py`.

- **Lasaflow skill:** `/home/long/.agents/skills/lasaflow`
- **Session start:** Follow `.agent/workflows/lasaflow-start.md` when present; otherwise run `python3 "/home/long/.agents/skills/lasaflow/scripts/inject_session_context.py"`.

### Live project records

- `CONTEXT.md`: shared observation vocabulary (not a status file or task ledger)
- `.planning/STATE.md`: coding and planning state (separate from scientific evidence state)

### Runtime guardrails

- When `WORKFLOW.md` or `SESSION-STATE.md` is present, continue from them instead of inventing a parallel process.
- `SESSION-STATE.md` is non-authoritative resume scratch, not scientific evidence.
- Keep a single task tracker; do not create a second task ledger or mix coding-task status with scientific evidence states (`complete -> validated -> promoted -> released`).
- Do not commit, tag, or promote scientific evidence unless the user explicitly asks.

<!-- LASAFLOW:END -->
