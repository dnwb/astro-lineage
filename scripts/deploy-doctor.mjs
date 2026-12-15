#!/usr/bin/env node
/**
 * scripts/deploy-doctor.mjs
 *
 * AstroLineage Deployment & Cloudflare Sync Diagnostic Tool
 *
 * Inspects:
 * 1. Environment configuration (CRON_GIT_PUSH, PUBLIC_SITE_URL, LOCAL_SITE_URL)
 * 2. Git working tree state and branch isolation
 * 3. Pending unpushed commits against origin/master
 */

import { execSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeModelName } from "./agent-core.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, "..");

export function parseEnv(content) {
  const env = {};
  if (!content) return env;
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = rawLine.indexOf("=");
    if (eqIdx === -1) continue;
    const key = rawLine.slice(0, eqIdx).trim();
    const rawVal = rawLine.slice(eqIdx + 1).trim();

    let val = "";
    if (rawVal.startsWith('"') || rawVal.startsWith("'")) {
      const quote = rawVal[0];
      const endQuoteIdx = rawVal.indexOf(quote, 1);
      if (endQuoteIdx !== -1) {
        val = rawVal.slice(1, endQuoteIdx);
        const remainder = rawVal.slice(endQuoteIdx + 1);
        const commentIdx = remainder.search(/\s+#/);
        const trailingUnquoted = commentIdx !== -1 ? remainder.slice(0, commentIdx) : remainder;
        val += trailingUnquoted.trim();
      } else {
        val = rawVal.slice(1);
      }
    } else {
      const commentIdx = rawVal.search(/\s+#/);
      val = commentIdx !== -1 ? rawVal.slice(0, commentIdx).trim() : rawVal;
    }
    env[key] = val;
  }
  return env;
}

export function getEffectiveRunnerEnv(projectRoot) {
  const modelKeys = [
    "OPENAI_BASE_URL",
    "IOA_API_KEY",
    "OPENAI_API_KEY",
    "AI_MODEL",
    "AI_MODEL_TRIAGE",
    "AI_TRIAGE_FALLBACK_MODELS",
    "AI_MODEL_BODY",
    "AI_BODY_FALLBACK_MODELS",
    "AI_MODEL_WEEKLY",
    "AI_MODEL_LEARNING",
    "AI_FALLBACK_MODELS",
    "BOT_AI_MODEL",
    "BOT_FALLBACK_MODELS",
  ];
  try {
    const printfFormats = Array(5 + modelKeys.length)
      .fill("%s\\0")
      .join("");
    const printfArgs = [
      '"${CRON_GIT_PUSH:-}"',
      '"${PUBLIC_SITE_URL:-}"',
      '"${LOCAL_SITE_URL:-}"',
      '"${SYNC_FIGURES_WEEKS:-}"',
      '"${SYNC_FIGURES_MAX_MB:-}"',
      ...modelKeys.map((k) => `"\${${k}:-}"`),
    ].join(" \\\n        ");
    const cmd = `bash -c '
      cd "${projectRoot}" 2>/dev/null || exit 1
      if [ -f .env ]; then
        set -a
        source .env
        set +a
      fi
      printf "${printfFormats}" \\
        ${printfArgs}
    '`;
    const stdout = execSync(cmd, { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
    const parts = stdout.split("\0");
    const result = {
      CRON_GIT_PUSH: parts[0] || "",
      PUBLIC_SITE_URL: parts[1] || "",
      LOCAL_SITE_URL: parts[2] || "",
      SYNC_FIGURES_WEEKS: parts[3] || "7",
      SYNC_FIGURES_MAX_MB: parts[4] || "300",
    };
    modelKeys.forEach((k, idx) => {
      result[k] = parts[5 + idx] || "";
    });
    return result;
  } catch {
    const envPath = resolve(projectRoot, ".env");
    const content = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
    const parsed = parseEnv(content);
    const result = {
      CRON_GIT_PUSH: parsed.CRON_GIT_PUSH ?? process.env.CRON_GIT_PUSH ?? "",
      PUBLIC_SITE_URL: parsed.PUBLIC_SITE_URL || process.env.PUBLIC_SITE_URL || "",
      LOCAL_SITE_URL: parsed.LOCAL_SITE_URL || process.env.LOCAL_SITE_URL || "",
      SYNC_FIGURES_WEEKS: parsed.SYNC_FIGURES_WEEKS || process.env.SYNC_FIGURES_WEEKS || "7",
      SYNC_FIGURES_MAX_MB: parsed.SYNC_FIGURES_MAX_MB || process.env.SYNC_FIGURES_MAX_MB || "300",
    };
    for (const k of modelKeys) {
      result[k] = parsed[k] ?? process.env[k] ?? "";
    }
    return result;
  }
}

export function collectConfiguredModelSpecs(effectiveEnv = {}, { scope = "all" } = {}) {
  const pipelineSingles = [
    "AI_MODEL",
    "AI_MODEL_TRIAGE",
    "AI_MODEL_BODY",
    "AI_MODEL_WEEKLY",
    "AI_MODEL_LEARNING",
  ];
  const pipelineLists = [
    "AI_TRIAGE_FALLBACK_MODELS",
    "AI_BODY_FALLBACK_MODELS",
    "AI_FALLBACK_MODELS",
  ];
  const botSingles = ["BOT_AI_MODEL"];
  const botLists = ["BOT_FALLBACK_MODELS"];
  const singleKeys =
    scope === "pipeline"
      ? pipelineSingles
      : scope === "bot"
        ? botSingles
        : [...pipelineSingles, ...botSingles];
  const listKeys =
    scope === "pipeline"
      ? pipelineLists
      : scope === "bot"
        ? botLists
        : [...pipelineLists, ...botLists];
  const seen = new Map();
  const addEntry = (key, raw) => {
    const trimmed = String(raw || "").trim();
    if (!trimmed) return;
    const normalized = normalizeModelName(trimmed);
    const existing = seen.get(normalized);
    if (existing) {
      if (!existing.keys.includes(key)) existing.keys.push(key);
    } else {
      seen.set(normalized, { model: normalized, rawModel: trimmed, keys: [key] });
    }
  };
  for (const key of singleKeys) {
    addEntry(key, effectiveEnv[key]);
  }
  for (const key of listKeys) {
    for (const item of String(effectiveEnv[key] || "").split(",")) {
      addEntry(key, item);
    }
  }
  return [...seen.values()];
}

export async function checkModelGatewayContract({
  baseUrl = "http://localhost:8318/v1",
  apiKey = "",
  models = [],
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
} = {}) {
  const specs = Array.isArray(models) ? models : [];
  if (!apiKey) {
    return {
      ok: true,
      skipped: true,
      reason: "no_api_key",
      availableModels: [],
      missingModels: [],
      error: null,
    };
  }
  if (specs.length === 0) {
    return {
      ok: true,
      skipped: true,
      reason: "no_models_configured",
      availableModels: [],
      missingModels: [],
      error: null,
    };
  }

  const endpoint = `${String(baseUrl || "http://localhost:8318/v1").replace(/\/+$/u, "")}/models`;
  try {
    const res = await fetchImpl(endpoint, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return {
        ok: false,
        skipped: false,
        availableModels: [],
        missingModels: specs.map((s) => (typeof s === "string" ? { model: s, keys: [] } : s)),
        error: `GET ${endpoint} returned HTTP ${res.status}`,
      };
    }
    const json = await res.json();
    const availableModels = Array.isArray(json?.data)
      ? json.data.map((m) => String(m?.id || "").trim()).filter(Boolean)
      : [];
    const availableSet = new Set(availableModels);
    const missingModels = specs
      .map((s) => (typeof s === "string" ? { model: s, keys: [] } : s))
      .filter((s) => !availableSet.has(s.model));
    return {
      ok: missingModels.length === 0,
      skipped: false,
      availableModels,
      missingModels,
      error:
        missingModels.length > 0
          ? `网关缺少已配置模型: ${missingModels.map((m) => `${m.model} (${m.keys.join("/") || "env"})`).join(", ")}`
          : null,
    };
  } catch (err) {
    return {
      ok: false,
      skipped: false,
      availableModels: [],
      missingModels: specs.map((s) => (typeof s === "string" ? { model: s, keys: [] } : s)),
      error: `无法连接模型网关 ${endpoint}: ${err.message}`,
    };
  }
}

export async function runModelGatewayDoctor(options = {}) {
  const root = options.projectRoot || projectRoot;
  const scope = options.scope || "all";
  const effectiveEnv = options.effectiveEnv || getEffectiveRunnerEnv(root);
  const baseUrl = effectiveEnv.OPENAI_BASE_URL || "http://localhost:8318/v1";
  const apiKey = effectiveEnv.IOA_API_KEY || effectiveEnv.OPENAI_API_KEY || "";
  const models = collectConfiguredModelSpecs(effectiveEnv, { scope });
  const result = await checkModelGatewayContract({
    baseUrl,
    apiKey,
    models,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
  });
  if (result.skipped) {
    console.log(`[deploy-doctor] 模型契约预检已跳过 (${result.reason})`);
  } else if (result.ok) {
    console.log(
      `[deploy-doctor] ✓ AI 网关 (${baseUrl}) 模型契约通过: 已校验 ${models.length} 个配置模型`
    );
  } else {
    console.error(`[deploy-doctor] ✗ AI 网关模型契约检查失败: ${result.error}`);
  }
  return result;
}

export function classifyWorkingTree(porcelainOutput) {
  if (!porcelainOutput || !porcelainOutput.trim()) {
    return { clean: true, nonDataFiles: [], dataFiles: [] };
  }
  const lines = porcelainOutput.trimEnd().split(/\r?\n/).filter(Boolean);
  const dataFiles = [];
  const nonDataFiles = [];

  const isAllowedData = (p) =>
    p.startsWith("src/data/") ||
    p.startsWith("public/arxiv-figures/") ||
    p.startsWith("public/arxiv-weekly/") ||
    p.startsWith("public/gcn-figures/") ||
    p.startsWith("public/figures/");

  for (const line of lines) {
    const match = line.match(/^(?:..|[A-Z?]{1,2})\s+(.+)$/u);
    const rawPath = match ? match[1].trim() : line.trim();

    let isDataOnly = false;
    if (rawPath.includes(" -> ")) {
      const [src, dest] = rawPath.split(" -> ").map((p) => p.trim());
      // Both source and destination must be data directories
      isDataOnly = isAllowedData(src) && isAllowedData(dest);
    } else {
      isDataOnly = isAllowedData(rawPath);
    }

    if (isDataOnly) {
      dataFiles.push(rawPath);
    } else {
      nonDataFiles.push(rawPath);
    }
  }

  return {
    clean: lines.length === 0,
    nonDataFiles,
    dataFiles,
  };
}

export function checkGitRemoteConnectivity(root, options = {}) {
  const remote = options.remote || "origin";
  const target = options.target || "HEAD";
  const timeoutMs = options.timeoutMs ?? 6000;
  const execFn = options.execFn || execSync;

  try {
    const rawOut = execFn(`git ls-remote --exit-code ${remote} ${target}`, {
      cwd: root,
      encoding: "utf8",
      timeout: timeoutMs,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const firstLine =
      String(rawOut || "")
        .trim()
        .split(/\r?\n/)[0] || "";
    const hash = firstLine.split(/\s+/)[0] || "";
    return {
      ok: true,
      hash,
      output: firstLine,
      error: null,
    };
  } catch (err) {
    const stderr = err.stderr ? err.stderr.toString().trim() : "";
    const errorMsg = stderr || err.message || "Connection failed";
    return {
      ok: false,
      hash: null,
      output: null,
      error: errorMsg,
    };
  }
}

export function runDeployDoctor(options = {}) {
  const root = options.projectRoot || projectRoot;
  console.log("========================================================");
  console.log("  AstroLineage 部署与 Cloudflare 同步状态诊断");
  console.log("========================================================\n");

  // 1. 检查环境变量配置 (通过 getEffectiveRunnerEnv 保持与 cron-runner.sh source .env 语义 100% 对齐)
  const effectiveEnv = getEffectiveRunnerEnv(root);
  const cronPush = effectiveEnv.CRON_GIT_PUSH === "true";
  const publicUrl = effectiveEnv.PUBLIC_SITE_URL || "未配置";
  const localUrl = effectiveEnv.LOCAL_SITE_URL || "未配置";
  const syncWeeks = effectiveEnv.SYNC_FIGURES_WEEKS || "7";
  const syncMaxMb = effectiveEnv.SYNC_FIGURES_MAX_MB || "300";

  console.log("[1/4] 环境与站点配置:");
  console.log(`  - 公网 CDN (Cloudflare): ${publicUrl}`);
  console.log(`  - 本地局域网服务:         ${localUrl}`);
  console.log(
    `  - 定时自动推送 (CRON_GIT_PUSH): ${cronPush ? "✅ 已开启 (true)" : "⚠️ 已关闭 (false - 定时任务将不会自动推送到 GitHub)"}`
  );
  console.log(`  - 论文切图同步预算:       最近 ${syncWeeks} 周，上限 ${syncMaxMb}MB\n`);

  const blockers = [];
  if (!cronPush) {
    blockers.push("定时自动推送未开启 (CRON_GIT_PUSH != true)");
  }

  // 2. 检查 Git 仓库状态与分支隔离
  console.log("[2/4] Git 状态与分支隔离:");
  let currentBranch = "unknown";
  try {
    currentBranch = execSync("git symbolic-ref --short HEAD", {
      cwd: root,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();
    if (currentBranch === "master") {
      console.log(`  - 当前活跃分支:           ✅ master (与生产部署分支对齐)`);
    } else {
      console.log(
        `  - 当前活跃分支:           ⚠️ ${currentBranch} (非 master 分支，定时推送门禁将自动拦截)`
      );
      blockers.push(`当前分支为 '${currentBranch}' (非 master 生产分支)`);
    }
  } catch (err) {
    console.log(`  - 当前活跃分支:           ⚠️ 头指针处于分离状态或非 git 仓库`);
    blockers.push("当前活跃分支处于分离状态 (Detached HEAD) 或非 git 仓库");
  }

  // 检查工作区纯净度
  let workingTree = { clean: true, nonDataFiles: [], dataFiles: [] };
  try {
    const rawPorcelain = execSync("git status --porcelain", {
      cwd: root,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    });
    workingTree = classifyWorkingTree(rawPorcelain);
    if (workingTree.clean) {
      console.log(`  - 工作区状态:             ✅ 完全干净 (Working tree clean)`);
    } else if (workingTree.nonDataFiles.length > 0) {
      console.log(
        `  - 工作区状态:             ⚠️ 存在 ${workingTree.nonDataFiles.length} 个未提交的代码文件 (定时推送将安全挂起)`
      );
      blockers.push(
        `工作区存在 ${workingTree.nonDataFiles.length} 个未提交的代码文件 (推送门禁挂起)`
      );
    } else {
      console.log(
        `  - 工作区状态:             ℹ️ 仅存在数据/图表更新 (${workingTree.dataFiles.length} 项)`
      );
    }
  } catch (err) {
    const msg = err.stderr ? err.stderr.toString().trim() : err.message;
    console.log(`  - 工作区检查失败:         ⚠️ ${msg}`);
    blockers.push(`工作区状态检查失败: ${msg}`);
  }

  // 3. 检查远程同步与待推送状态
  console.log("\n[3/4] 远程 master 差异对比:");
  let unpushedCommits = [];
  let remoteCheckError = null;
  try {
    const rawUnpushed = execSync("git log origin/master..HEAD --oneline", {
      cwd: root,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();
    if (rawUnpushed) {
      unpushedCommits = rawUnpushed.split(/\r?\n/).filter(Boolean);
      const count = unpushedCommits.length;
      console.log(
        `  - 待推送到远程 master:   ⚠️ 存在 ${count} 个未同步提交 (Cloudflare 页面尚未包含最新数据)`
      );
      console.log("    近期未同步提交:");
      unpushedCommits.slice(0, 3).forEach((c) => console.log(`      • ${c}`));
      if (count > 3) console.log(`      ... 以及另外 ${count - 3} 个提交`);
    } else {
      console.log(`  - 待推送到远程 master:   ✅ 0 (本地与 origin/master 完全同步)`);
    }
  } catch (err) {
    const stderr = err.stderr ? err.stderr.toString().trim() : "";
    remoteCheckError = stderr || err.message;
    console.log(`  - 远程差异检查失败:       ⚠️ 无法对比 origin/master (${remoteCheckError})`);
    blockers.push(`远程 master 差异对比失败: ${remoteCheckError}`);
  }

  // 4. 检查网络出网与 Git 远程写权限连通性 (轻量探测 origin HEAD)
  console.log("\n[4/4] 远程网络出网与 Git 连通性:");
  const connectivity = options.skipConnectivityCheck
    ? { ok: true, hash: "skip", output: "skip HEAD", error: null }
    : (options.connectivityResult ?? checkGitRemoteConnectivity(root, options));

  if (connectivity.ok) {
    const shortHash = connectivity.hash ? connectivity.hash.slice(0, 7) : "ok";
    console.log(`  - 远程 Git 出网与凭据:   ✅ 连通正常 (origin HEAD: ${shortHash})`);
  } else {
    console.log(`  - 远程 Git 出网与凭据:   ❌ 连接失败 (无法探测 origin HEAD)`);
    console.log(`    失败详情: ${connectivity.error}`);
    console.log(`    💡 校园网 / Clash TUN 代理修复指引:`);
    console.log(`       1. 确保本地 SOCKS5 代理处于监听状态 (如 127.0.0.1:7890)。`);
    console.log(
      `       2. 校园网封锁出网 22 端口，且 Clash TUN 嗅探 443 端口 TLS 会导致连接被重置。`
    );
    console.log(`       3. 在 ~/.ssh/config 中为 github.com:22 配置 SOCKS5 代理穿透:`);
    console.log(`          Host github.com`);
    console.log(`              HostName github.com`);
    console.log(`              Port 22`);
    console.log(`              User git`);
    console.log(`              IdentityFile ~/.ssh/id_ed25519`);
    console.log(`              ProxyCommand socat - SOCKS5-CONNECT:127.0.0.1:7890:%h:%p`);
    blockers.push(`远程 Git 连通性探测失败: ${connectivity.error}`);
  }

  const modelCheck = options.modelCheckResult ?? null;
  if (modelCheck) {
    console.log("\n[5/5] AI 网关模型契约:");
    if (modelCheck.skipped) {
      console.log(`  - 网关模型校验:           ℹ️ 已跳过 (${modelCheck.reason})`);
    } else if (modelCheck.ok) {
      console.log(`  - 网关模型校验:           ✅ 全部已配置模型与回退链路在网关 /v1/models 可用`);
    } else {
      console.log(`  - 网关模型校验:           ❌ ${modelCheck.error}`);
      blockers.push(`AI 网关模型契约检查失败: ${modelCheck.error}`);
    }
  }

  console.log("\n========================================================");
  if (blockers.length === 0) {
    console.log("✅ 诊断结论: 部署链路配置完整，工作在主分支，门禁处于健康状态。");
    if (unpushedCommits.length > 0) {
      console.log(
        `   (注: 当前有 ${unpushedCommits.length} 个本地提交待推送至远程，将在下次定时运行或手动触发时推送)`
      );
    }
  } else {
    console.log("⚠️ 诊断结论: 部署门禁处于非就绪/挂起状态，自动同步将不会执行：");
    for (const blocker of blockers) {
      console.log(`   • ${blocker}`);
    }
  }
  console.log("========================================================\n");

  return {
    ok: blockers.length === 0,
    blockers,
    unpushedCommits,
    workingTree,
    connectivity,
    modelCheck,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const scopeArg = args.find((a) => a.startsWith("--scope="));
  const scope = scopeArg ? scopeArg.slice("--scope=".length) : "all";
  if (args.includes("--models-only")) {
    const res = await runModelGatewayDoctor({ scope });
    if (!res.ok) process.exit(1);
  } else {
    const effectiveEnv = getEffectiveRunnerEnv(projectRoot);
    const modelCheckResult = args.includes("--skip-model-check")
      ? { ok: true, skipped: true, reason: "cli_skip" }
      : await checkModelGatewayContract({
          baseUrl: effectiveEnv.OPENAI_BASE_URL || "http://localhost:8318/v1",
          apiKey: effectiveEnv.IOA_API_KEY || effectiveEnv.OPENAI_API_KEY || "",
          models: collectConfiguredModelSpecs(effectiveEnv, { scope }),
        });
    const report = runDeployDoctor({ effectiveEnv, modelCheckResult });
    if (!report.ok && args.includes("--strict")) process.exit(1);
  }
}
