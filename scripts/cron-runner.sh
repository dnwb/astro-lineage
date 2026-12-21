#!/usr/bin/env bash
# ==============================================================================
# AstroLineage Crontab Task Runner (统一学术任务调度入口)
#
# 用法:
#   bash scripts/cron-runner.sh auto      # [默认/定时任务] 每日抓取+研判+推送；周五自动追加周报生成与推送
#   bash scripts/cron-runner.sh daily     # 强制仅执行每日流程
#   bash scripts/cron-runner.sh weekly    # 强制仅执行每周综述流程
#   bash scripts/cron-runner.sh backfill [--dates=YYYY-MM-DD,...]  # 带全局锁补跑积压待分析批次与周报
#   bash scripts/cron-runner.sh build     # 仅重新构建静态页面
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

cd "${PROJECT_DIR}"

# 确保 Node 与 npm 全局路径在精简的 cron 环境中可用
export PATH="/home/long/.npm-global/bin:/usr/local/bin:/usr/bin:/bin:/home/long/.local/bin:${PATH:-}"

if [ -f "${PROJECT_DIR}/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "${PROJECT_DIR}/.env"
  set +a
fi

# 隔离定时任务工作区的 Git hooks，防止数据提交触发预提交检查或改写数据树
export HUSKY=0
export ASTRO_LINEAGE_CRON_WORKTREE=1

TASK="${1:-auto}"
TIMESTAMP="$(TZ="Asia/Shanghai" date '+%Y-%m-%d %H:%M:%S CST')"
# ponytail: one host-wide runner lock; split locks only if independent builds are needed.
mkdir -p .cache
exec 9>.cache/cron-runner.lock
flock -n 9 || { echo '[cron-runner] Another run is active; skipping overlapping invocation.'; exit 0; }
DELIVERY_FAILED=0

handle_error() {
  local exit_code=$?
  local line_no=$1
  echo "[$TIMESTAMP] ✗ [cron-runner] 任务执行失败，退出码: ${exit_code}，行号: ${line_no}"
  exit "${exit_code}"
}
trap 'handle_error $LINENO' ERR

capture_current_build() {
  BUILD_ID="$(date +%s%N)-$$"
  node scripts/notebooklm-sync.mjs --capture-build "${BUILD_ID}"
}

record_current_build() {
  node scripts/notebooklm-sync.mjs --built "${BUILD_ID}"
  node scripts/notebooklm-sync.mjs --export "${BUILD_ID}" || DELIVERY_FAILED=1
}

finish_task() {
  local end_timestamp
  end_timestamp="$(TZ="Asia/Shanghai" date '+%Y-%m-%d %H:%M:%S CST')"
  if [ "${DELIVERY_FAILED}" -ne 0 ]; then
    echo "[$end_timestamp] ✗ AstroLineage Task ${TASK}: delivery or git sync incomplete; see stderr and .cache/notebooklm/delivery.json / status.json." >&2
    exit 1
  fi
  echo "[$end_timestamp] AstroLineage Task ${TASK} completed successfully (QQ proactive delivery remains waiting_permission)."
  echo "========================================================"
  exit 0
}

sync_with_origin_master() {
  if ! git fetch origin master; then
    echo "[cron-runner] ✗ 错误: git fetch origin master 失败，无法同步远程 master" >&2
    return 1
  fi

  local behind_count
  behind_count="$(git rev-list --count HEAD..origin/master 2>/dev/null || echo 0)"
  if [ "${behind_count}" -gt 0 ]; then
    echo "[cron-runner] 本地 master 落后远程 origin/master ${behind_count} 个提交，正在执行 rebase..."
    if ! git rebase origin/master; then
      echo "[cron-runner] ✗ 错误: git rebase origin/master 发生冲突，已执行 git rebase --abort 并保留本地提交" >&2
      git rebase --abort || true
      return 1
    fi
  fi
  return 0
}

check_staged_data_deletions() {
  local staged_data_deletions
  staged_data_deletions="$(git diff --cached --no-renames --name-status --diff-filter=D -- src/data/ 2>/dev/null || true)"
  if [ -n "${staged_data_deletions}" ]; then
    echo "[cron-runner] ✗ 错误: 检测到暂存区包含已跟踪 src/data 文件的删除，已中止提交与推送以保护数据树：" >&2
    echo "${staged_data_deletions}" >&2
    return 1
  fi
  return 0
}

check_push_data_deletions() {
  if ! git rev-parse --verify --quiet "origin/master^{tree}" >/dev/null || \
     ! git rev-parse --verify --quiet "HEAD^{tree}" >/dev/null; then
    echo "[cron-runner] ✗ 错误: pre-push 数据保护门禁无法解析 origin/master 或 HEAD 树，已中止推送" >&2
    return 1
  fi

  local push_data_deletions
  if ! push_data_deletions="$(git diff --no-renames --name-status --diff-filter=D origin/master HEAD -- src/data/)"; then
    echo "[cron-runner] ✗ 错误: pre-push 数据保护门禁检查失败，已中止推送" >&2
    return 1
  fi

  if [ -n "${push_data_deletions}" ]; then
    local deletion_count=0
    local sample_lines=""
    local line
    while IFS= read -r line; do
      [ -n "${line}" ] || continue
      deletion_count=$((deletion_count + 1))
      if [ "${deletion_count}" -le 20 ]; then
        sample_lines+="${line}"$'\n'
      fi
    done <<< "${push_data_deletions}"

    echo "[cron-runner] ✗ 错误: pre-push 数据保护门禁检测到待推送提交相对 origin/master 缺失 ${deletion_count} 个受保护 src/data 文件，已中止推送并保留本地提交：" >&2
    printf '%s' "${sample_lines}" >&2
    if [ "${deletion_count}" -gt 20 ]; then
      echo "[cron-runner] ... 其余 $((deletion_count - 20)) 条缺失已省略" >&2
    fi
    return 1
  fi
  return 0
}

commit_staged_paths() {
  local commit_message="$1"
  shift

  if ! check_staged_data_deletions; then
    DELIVERY_FAILED=1
    return 1
  fi

  local -a commit_paths=()
  local path
  for path in "$@"; do
    if ! git diff --cached --quiet -- "${path}"; then
      commit_paths+=("${path}")
    fi
  done

  if [ "${#commit_paths[@]}" -gt 0 ]; then
    if ! HUSKY=0 ASTRO_LINEAGE_CRON_WORKTREE=1 git commit --no-verify -m "${commit_message}" -- "${commit_paths[@]}"; then
      echo "[cron-runner] ✗ 错误: git commit (${commit_message}) 失败" >&2
      DELIVERY_FAILED=1
      return 1
    fi
  fi
  return 0
}

sync_git_data() {
  if [ "${CRON_GIT_PUSH:-false}" = "true" ]; then
    echo "[cron-runner] 检查并同步数据变更与最近 7 周图表至 Git 仓库以触发 Cloudflare 部署..."

    # 1. 严格分支隔离门禁：仅在 master 分支允许自动提交与推送，防止污染特性分支
    local current_branch
    current_branch="$(git symbolic-ref --short HEAD 2>/dev/null || echo '')"
    if [ "${current_branch}" != "master" ]; then
      echo "[cron-runner] 当前处于分支 '${current_branch}' (非 master)，安全跳过自动 Git 提交与远程推送以保护工作区"
      return 0
    fi

    # 2. 工作区纯净度门禁：除数据和图片外，若存在任何未提交的代码改动，安全跳过提交与推送
    local dirty_non_data
    dirty_non_data="$(git status --porcelain | grep -v -E '^..\s+(src/data/|public/arxiv-figures/|public/arxiv-weekly/|public/gcn-figures/|wiki/)' || true)"
    if [ -n "${dirty_non_data}" ]; then
      echo "[cron-runner] 检测到工作区存在未提交的代码改动，为防止代码被误推或污染，安全跳过自动 Git 提交与远程推送："
      echo "${dirty_non_data}"
      return 0
    fi

    # 3. 数据提交（仅含 src/data/ 与 public/arxiv-weekly/，不含图片树）
    if [ -n "$(git status --porcelain src/data/)" ]; then
      git add src/data/
    fi

    if [ -d "public/arxiv-weekly" ] && [ -n "$(git status --porcelain public/arxiv-weekly/)" ]; then
      git add public/arxiv-weekly/
    fi

    if ! commit_staged_paths "chore(arxiv): sync recent editions & archives" "src/data/" "public/arxiv-weekly/"; then
      return 0
    fi

    # 4. 图表独立提交（仅含 public/arxiv-figures/ 与 public/gcn-figures/）
    # 暂时停用滑动窗口解绑历史图片 (保留更早以前的图片，避免 git rm --cached 解绑历史图)
    node scripts/sync-recent-figures.mjs --no-untrack --weeks "${SYNC_FIGURES_WEEKS:-7}" --max-mb "${SYNC_FIGURES_MAX_MB:-300}" || true

    if [ -d "public/gcn-figures" ] && [ -n "$(git status --porcelain public/gcn-figures/)" ]; then
      git add public/gcn-figures/
    fi

    if ! commit_staged_paths "chore(arxiv): sync recent 7-week figures" "public/arxiv-figures/" "public/gcn-figures/"; then
      return 0
    fi

    # 检查是否有待推送的提交（含本次提交或历史未推送成功的提交）
    UNPUSHED="$(git log origin/master..HEAD --oneline 2>/dev/null || true)"
    if [ -n "${UNPUSHED}" ]; then
      echo "[cron-runner] 检测到待同步提交，正在同步远程 master 并推送..."
      if ! sync_with_origin_master; then
        DELIVERY_FAILED=1
      elif ! check_push_data_deletions; then
        DELIVERY_FAILED=1
      elif git push origin master:master; then
        echo "[cron-runner] ✓ 数据与图表已成功推送到远程 master 分支"
      else
        echo "[cron-runner] ⚠️ 警告: 首次推送失败，正在重新 fetch + rebase 后重试一次..." >&2
        if sync_with_origin_master && check_push_data_deletions && git push origin master:master; then
          echo "[cron-runner] ✓ 重试成功：数据与图表已推送到远程 master 分支"
        else
          echo "[cron-runner] ✗ 错误: 重试推送至远程 master 分支仍失败，本地提交已保留" >&2
          DELIVERY_FAILED=1
        fi
      fi
    else
      echo "[cron-runner] 暂无新数据需要推送到远程 Git 仓库"
    fi
  fi
}

echo "========================================================"
echo "[$TIMESTAMP] Starting AstroLineage Task: ${TASK}"
echo "Project root: ${PROJECT_DIR}"
echo "Node binary:  $(which node 2>/dev/null || echo 'not found')"
echo "NPM binary:   $(which npm 2>/dev/null || echo 'not found')"
echo "========================================================"

check_model_gateway() {
  if [ -n "${IOA_API_KEY:-}" ] || [ -n "${OPENAI_API_KEY:-}" ]; then
    echo "[cron-runner] 预检 AI 网关模型契约..."
    node scripts/deploy-doctor.mjs --models-only --scope=pipeline
  fi
}

case "${TASK}" in
  auto|sync)
    check_model_gateway
    echo "[cron-runner] 步骤 1/4: 执行每日 arXiv 调度器与 AI 研判..."
    node scripts/arxiv-daily-scheduler.mjs

    # 前置短路守卫 (Early Short-circuit Guard):
    # 若本轮未拉取到新论文批次且无积压脏周：
    # 直接短路跳过后续步骤与全站静态构建，避免无谓消耗模型与计算资源。
    REFRESHED_COUNT=$(node -e "try { const r = JSON.parse(require('fs').readFileSync('.cache/arxiv-daily/last-run.json')); console.log(r.refreshed_dates?.length || 0); } catch { console.log(0); }")
    DIRTY_WEEKS_COUNT=$(node -e "try { const d = JSON.parse(require('fs').readFileSync('.cache/dirty-weeks.json')); console.log(Array.isArray(d) ? d.length : 0); } catch { console.log(0); }")

    if [ "${REFRESHED_COUNT}" -eq 0 ] && [ "${DIRTY_WEEKS_COUNT}" -eq 0 ]; then
      echo "[cron-runner] ✓ 本轮调度器无新论文批次且无脏周积压，短路跳过周报生成、暂现源聚类与全量构建。"
      sync_git_data
      finish_task
    fi

    echo "[cron-runner] 步骤 1.5/4: 检查每周学术脉络总结与脏周级联更新..."
    WEEKDAY="$(TZ="Asia/Shanghai" date +%u)"
    if [ "${WEEKDAY}" -eq 5 ]; then
      echo "[cron-runner] 周五检测：当周所有批次已就绪，执行学术脉络终稿总结..."
      node scripts/arxiv-weekly-summary.mjs || true
    fi
    if [ "${DIRTY_WEEKS_COUNT:-0}" -gt 0 ]; then
      echo "[cron-runner] 检测到 ${DIRTY_WEEKS_COUNT} 个脏周，执行级联更新..."
      node scripts/arxiv-weekly-summary.mjs --cascade || true
    fi

    echo "[cron-runner] 步骤 1.8/4: 执行 GCN 暂现源巡检与光变曲线绘制..."
    node scripts/gcn-tracker-cli.mjs --all || true
    node scripts/transient-event-cluster.mjs || true

    # 短路守卫 (Short-circuit Guard):
    # 若本轮未拉取到新论文（如上游空批次或当日已处理），且暂无数据/图表变更或未推送提交，
    # 则跳过耗时的全站静态构建（~1.5 分钟）与下游重复交付，以退出码 0 快速完成。
    DATA_CHANGES="$(git status --porcelain src/data/ public/arxiv-weekly/ public/gcn-figures/ 2>/dev/null || true)"
    UNPUSHED_CHANGES="$(git log origin/master..HEAD --oneline 2>/dev/null || true)"
    if [ -z "${DATA_CHANGES}" ] && [ -z "${UNPUSHED_CHANGES}" ]; then
      echo "[cron-runner] ✓ 本轮无新论文或数据变更，系统已是最新状态，短路跳过全量构建与推送。"
      exit 0
    fi

    echo "[cron-runner] 步骤 2/4: 重新构建全站静态发布页面并热加载 Web 服务..."
    capture_current_build
    npm run build
    record_current_build
    systemctl --user restart astrolineage-web.service || true

    echo "[cron-runner] 步骤 3/4: 预运行发布（仅推送必读单篇讨论帖，不发布整期导读与周报）..."
    node scripts/notebooklm-sync.mjs --deliver preliminary "${BUILD_ID}" || DELIVERY_FAILED=1
    if [ "${WEEKDAY}" -eq 5 ]; then
      echo "[cron-runner] 周五检测：同步发布并置顶本周学术周报..."
      node scripts/notebooklm-sync.mjs --deliver weekly "${BUILD_ID}" || DELIVERY_FAILED=1
    fi

    echo "[cron-runner] 检查并确保 AstroLineage 智能体机器人守护进程运行正常..."
    systemctl --user is-active --quiet astrolineage-bot.service || systemctl --user start astrolineage-bot.service || true
    systemctl --user is-active --quiet astrolineage-qq-bot.service || systemctl --user start astrolineage-qq-bot.service || true
    sync_git_data
    ;;

  reconcile|fallback)
    check_model_gateway
    echo "[cron-runner] 执行次日 02:00 兜底扫描与增量对账封板..."
    node scripts/arxiv-daily-scheduler.mjs --reconcile-previous

    echo "[cron-runner] 步骤 1.5/4: 检查每周学术脉络总结与脏周级联更新..."
    WEEKDAY="$(TZ="Asia/Shanghai" date +%u)"
    if [ "${WEEKDAY}" -eq 6 ]; then
      echo "[cron-runner] 周六 02:00 检测：当周五日批次全量对账封板，执行学术脉络终稿总结..."
      node scripts/arxiv-weekly-summary.mjs || true
    fi
    DIRTY_WEEKS_COUNT=$(node -e "try { const d = JSON.parse(require('fs').readFileSync('.cache/dirty-weeks.json')); console.log(Array.isArray(d) ? d.length : 0); } catch { console.log(0); }")
    if [ "${DIRTY_WEEKS_COUNT:-0}" -gt 0 ]; then
      echo "[cron-runner] 检测到 ${DIRTY_WEEKS_COUNT} 个脏周，执行级联更新..."
      node scripts/arxiv-weekly-summary.mjs --cascade || true
    fi

    echo "[cron-runner] 重新构建全站静态发布页面并热加载 Web 服务..."
    capture_current_build
    npm run build
    record_current_build
    systemctl --user restart astrolineage-web.service || true

    echo "[cron-runner] 兜底定稿发布到腾讯频道社区与年度 NotebookLM..."
    WEEKDAY="$(TZ="Asia/Shanghai" date +%u)"
    if [ "${WEEKDAY}" -eq 6 ] || [ "${DIRTY_WEEKS_COUNT:-0}" -gt 0 ]; then
      node scripts/notebooklm-sync.mjs --deliver both "${BUILD_ID}" || DELIVERY_FAILED=1
    else
      node scripts/notebooklm-sync.mjs --deliver daily "${BUILD_ID}" || DELIVERY_FAILED=1
    fi
    sync_git_data
    ;;

  group-weekly)
    echo "[cron-runner] 执行周一上午 08:00 前一周学术周报群广播..."
    PREV_WEEK="$(node -e 'import("./src/domain/academic-domain.mjs").then(m => console.log(m.getPreviousAcademicWeekId()))')"
    echo "[cron-runner] 上一周学术周标识: ${PREV_WEEK}"
    node scripts/qq-send.mjs --group --brief weekly --week "${PREV_WEEK}" --broadcast
    ;;

  daily)
    check_model_gateway
    echo "[cron-runner] 执行每日流程..."
    node scripts/arxiv-daily-scheduler.mjs
    echo "[cron-runner] 同步更新本周学术脉络总结与脏周级联..."
    node scripts/arxiv-weekly-summary.mjs || true
    node scripts/arxiv-weekly-summary.mjs --cascade || true
    node scripts/weekly-pdf.mjs || true
    capture_current_build
    npm run build
    record_current_build
    systemctl --user restart astrolineage-web.service || true
    node scripts/notebooklm-sync.mjs --deliver both "${BUILD_ID}" || DELIVERY_FAILED=1
    sync_git_data
    ;;

  weekly)
    check_model_gateway
    echo "[cron-runner] 执行每周综述流程..."
    node scripts/arxiv-weekly-summary.mjs
    node scripts/arxiv-weekly-summary.mjs --cascade || true
    node scripts/weekly-pdf.mjs || true
    capture_current_build
    npm run build
    record_current_build
    systemctl --user restart astrolineage-web.service || true
    node scripts/notebooklm-sync.mjs --deliver weekly "${BUILD_ID}" || DELIVERY_FAILED=1
    sync_git_data
    ;;

  backfill|analyze-pending)
    shift
    check_model_gateway
    echo "[cron-runner] 带锁补跑积压待分析论文并同步归档与周报..."
    node scripts/arxiv-ai-analyzer.mjs --limit=0 "$@"
    node scripts/arxiv-archive.mjs
    node scripts/arxiv-weekly-summary.mjs --cascade || true
    node scripts/transient-event-cluster.mjs || true
    node scripts/sync-recent-figures.mjs --no-untrack --weeks "${SYNC_FIGURES_WEEKS:-7}" --max-mb "${SYNC_FIGURES_MAX_MB:-300}" || true
    capture_current_build
    npm run build
    record_current_build
    systemctl --user restart astrolineage-web.service || true
    sync_git_data
    ;;

  agent|bot)
    echo "[cron-runner] 执行单次智能体交互扫描..."
    node scripts/tencent-channel-bot.mjs --once
    ;;

  build)
    echo "[cron-runner] 仅重新构建静态发布页面..."
    capture_current_build
    npm run build
    record_current_build
    ;;

  notebook)
    # Retry only NotebookLM from the last successful build; no fetch/model/channel calls.
    node scripts/notebooklm-sync.mjs || DELIVERY_FAILED=1
    ;;

  sync-git)
    sync_git_data
    ;;

  *)
    echo "[cron-runner] 错误：未知任务 '${TASK}'。可用参数: auto, reconcile, group-weekly, daily, weekly, backfill, agent, build, notebook, sync-git" >&2
    exit 1
    ;;
esac

finish_task
