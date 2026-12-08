# ADR 目录约定（Research Memory 边界）

本目录存放既有 ADR 系列（`0001`–`0084` 的 `NNNN-*.md`）。

## Research Memory 边界约定

- `version_science_delta`：新版相对旧版改的是哪条物理主张，不是文件名 diff；主张边界变更记入 ADR。
- 个人精读卡片与试算否定账分别放在 `notes/lit/` 与 `experiments/**/RESULTS.md`，不把 raw 笔记贴进 ADR。
- 项目的 `notes/lit/`、`RESULTS.md` 与 ADR 主张边界不等于本体，也不等于 `~/MEMORY.md` 或日记；正式长期知识走共享 wiki，由知识 bot 写入。
- 不修改既有 `NNNN-*.md` 内容，除非用户另开修改某条 ADR 的任务。
- 文献卡片模板：[notes/lit/_TEMPLATE.md](../../notes/lit/_TEMPLATE.md)
- 实验结果模板：[experiments/_template/RESULTS.md](../../experiments/_template/RESULTS.md)
