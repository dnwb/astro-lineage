## Agent skills

技术文档和回复参考 `~/STE.md`
系统核心架构与规范以 `ARCHITECTURE.md` 为唯一蓝图，领域术语与概念定义以 `GLOSSARY.md` 为准，`docs/adr/` 为历史归档决策（日常开发无需阅读）。

对于页面 UI，严禁编写任何落地页风格的产品介绍段落（Hero Decks）；
功能标题使用最简日常词汇。

所有发布的时间一律以北京时间 UTC+8 为准。
代码审查与差异检查优先使用 `git diff --stat`，严禁对 `src/data/` 等大规模数据目录运行无约束的裸 `git diff`。
部署拓扑：校园网预览服务 (`astrolineage-web.service`, `:4321`) 运行在 `/home/long/astro-lineage-cron` (`master`)；数据或代码更新后需在 `cron` 工作区执行 `npm run build && systemctl --user restart astrolineage-web.service` 方可在 `:4321` 生效。

### Architecture blueprint

see `ARCHITECTURE.md`

### Architecture & Hygiene Guardrails

- 零测试泄漏：任何生成文件或 PDF 的脚本/函数必须支持目标目录注入；测试必须使用沙盒工作区并在 `t.after` 清除，严禁在 `public/` 等工作区遗留未跟踪文件。
- 数学排版统一收敛：数学公式渲染（KaTeX/Markdown）的唯一真实源（SSOT）是 `src/domain/scientific-text/`，外部脚本与页面严禁直接 `import katex`。
- 领域模型单向流动：严禁在 `scripts/` 中二次 re-export 领域函数；调用方一律直接从 `src/domain/` 引用。
- 路由功能对齐：聚合首页/列表页展示最新一期时，核心交互（如 PDF 下载）与文案格式必须与单期详情页保持对齐。
- 模块独立与脚本规范：`scripts/` 核心模块严禁嵌入未声明的离线批处理 `main()` 入口，公共能力仅通过 export 暴露；独立 CLI 脚本必须以 `-cli.mjs`、`cli.mjs` 结尾或在 `package.json` 注册执行命令。
- 审查契约动态提取：执行代码审查时，Spec Reviewer 必须动态从当前会话提取真实需求，严禁继承过往历史会话的过期 spec 上下文。
- 元数据格式化单源（SSOT）：学术作者列表、日期显示等元数据展示格式必须统一引用 `src/domain/academic-domain.mjs` 中的纯函数（如 `formatAuthorList`），严禁在 `.astro` 等组件内部编写内联字符串截断与拼接。
- 实施测试轻量化：单票/单功能实施与 TDD 循环中，严禁运行全量测试套件（如 `npm test` 或 `verify`）；仅允许针对当前改动相关的单一测试文件（如 `node --test tests/xxx.test.mjs`）或轻量套件（`npm run test:fast`）建立紧密反馈循环；全量测试仅在集成分支合流或集成审查前由主编排 Agent 统一执行一次。

### Agent context policy.md

see docs/agent-context-policy.md

### Issue tracker

Issues and specs use GitHub Issues. See `docs/agents/issue-tracker.md`.

### Triage labels

Triage uses the five canonical label names. See `docs/agents/triage-labels.md`.

### Domain docs

This is a single-context repository. See `docs/agents/domain.md`.

### Pi project agent

Pi 的项目级配置在 `.pi/`（以 `.pi/APPEND_SYSTEM.md` 追加项目说明）。

## Trellis 停用说明

- Trellis 已停用，不再是本项目的现行流程。
- 开发者与 Agent 严禁运行 `trellis update`（该命令会写回旧的 Trellis 受管块）。
- `.trellis/` 仅作历史留存，Agent 严禁将其当作当前工作流入口。
- Agent 严禁优先调用遗留的 `.agent/skills/trellis-*`、`.agent/workflows/{start,continue,finish-work}.md` 或 `/trellis:*` 命令。
- 本项目现行科学流程必须使用 `lasaflow`。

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
