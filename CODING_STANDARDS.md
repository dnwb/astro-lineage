# Coding Standards

本文档记录无法由现有自动化脚本替代的设计判断规范，供代码实施与审查参考；技术文档和流程说明按 `~/STE.md` 的「业务规则」节编写。

## 1. UI 与路由对齐

- 页面 UI 使用简洁直接的领域信息展示，使用最简日常词汇作为功能标题，不编写落地页风格的介绍段落（Hero Decks）。
- 聚合首页或列表页展示最新一期时，核心交互（如 PDF 下载）与文案格式必须与单期详情页保持一致。
- 学术作者列表、日期等元数据展示必须统一调用 `src/domain/academic-domain.mjs` 的纯函数（如 `formatAuthorList`），不在 `.astro` 组件内手写字符串截断与拼接。

## 2. 脚本与模块边界

- 调用方直接从 `src/domain/` 导入领域函数，不在 `scripts/` 中二次 `re-export`。
- `scripts/` 核心模块仅通过 `export` 暴露公共能力，不嵌入未声明的离线批处理 `main()` 入口；独立 CLI 脚本以 `-cli.mjs` 或 `cli.mjs` 结尾，或在 `package.json` 注册执行命令。
- 任何生成文件或 PDF 的脚本与函数必须支持目标目录注入，测试中统一使用沙盒工作区并在 `t.after` 清理。

## 3. 审查与测试工作流

- 执行代码审查时，Spec Reviewer 必须动态从当前会话与关联 Issue 提取真实需求，不继承历史会话的过期上下文。
- 单票实施与 TDD 循环中运行针对性测试文件（`node --test tests/xxx.test.mjs`）或轻量套件（`npm run test:fast`）；全量测试（`npm test` 或 `npm run verify`）仅在集成分支合流或集成审查前统一执行一次。
