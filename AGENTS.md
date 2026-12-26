## Agent skills

撰写或修改技术文档与项目流程说明时，必须按 `~/STE.md` 的「业务规则」节执行；物理与科学内容不适用该规则。
工作区布局：`/home/long/astro-lineage` 为主开发与测试工作区（非 bare 仓库）；生产预览服务（`astrolineage-web.service`, `:4321`）与定时任务在 `/home/long/astro-lineage-cron`（`master`）。
代码或数据合入 `master` 后，在 `/home/long/astro-lineage-cron` 执行 `git pull --ff-only origin master && npm run build && systemctl --user restart astrolineage-web.service` 使 `:4321` 生效。

所有发布时间以北京时间（UTC+8）为准。差异检查优先使用 `git --no-optional-locks diff --stat` 并限定具体路径，避免扫描全量 `public/arxiv-figures/`；排查 `src/data/` 时按具体文件路径或 `--stat` 限制范围。

### Automation & Checks

- **PR fast gate** (`.github/workflows/verify.yml`): `npm run verify:fast`（含 `validate`、`check`、`build`、`test:fast`、`test:hygiene`；`test:fast` 覆盖 `academic-domain`、`arxiv-triage` 与 `daily-radar` 等核心离线测试）。
- **Full offline suite** (`.github/workflows/verify-full.yml`, 每日北京时间 02:00): `npm run verify`。
- **Screening rules SSOT**: 论文筛选的负向边界统一在 `src/domain/academic-domain.mjs` 的 `NON_GOAL_RULES` 维护，不在脚本或 prompt 里散落副本。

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
