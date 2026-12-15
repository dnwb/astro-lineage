import test from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  parseEnv,
  classifyWorkingTree,
  getEffectiveRunnerEnv,
  checkGitRemoteConnectivity,
  collectConfiguredModelSpecs,
  checkModelGatewayContract,
  runDeployDoctor,
} from "../scripts/deploy-doctor.mjs";
import { createTemporaryWorkspace } from "./helpers/temporary-workspace.mjs";

test("deploy-doctor: parseEnv handles quoted values, empty values and prevents multiline bleeding", () => {
  const envText = `
# Comment line
CRON_GIT_PUSH="true"
PUBLIC_SITE_URL=
QQ_APP_SECRET=my-secret-token
LOCAL_SITE_URL='http://192.168.1.100:4321'
SYNC_FIGURES_WEEKS=5
`;

  const env = parseEnv(envText);
  assert.equal(env.CRON_GIT_PUSH, "true");
  assert.equal(env.PUBLIC_SITE_URL, "");
  assert.notEqual(env.PUBLIC_SITE_URL, "my-secret-token");
  assert.equal(env.QQ_APP_SECRET, "my-secret-token");
  assert.equal(env.LOCAL_SITE_URL, "http://192.168.1.100:4321");
  assert.equal(env.SYNC_FIGURES_WEEKS, "5");
});

test("deploy-doctor: parseEnv handles inline shell comments and preserves embedded hashes", () => {
  const envText = `
CRON_GIT_PUSH=true # automatic deployment
APP_TOKEN="secret#with#hash" # comment with #
URL_WITH_FRAGMENT=https://example.test/#papers
PUSH_WITH_HASH=true#disabled
CONCAT_PUSH="true"false
`;
  const env = parseEnv(envText);
  assert.equal(env.CRON_GIT_PUSH, "true");
  assert.equal(env.APP_TOKEN, "secret#with#hash");
  assert.equal(env.URL_WITH_FRAGMENT, "https://example.test/#papers");
  assert.equal(env.PUSH_WITH_HASH, "true#disabled");
  assert.notEqual(env.PUSH_WITH_HASH, "true");
  assert.equal(env.CONCAT_PUSH, "truefalse");
  assert.notEqual(env.CONCAT_PUSH, "true");
});

test("deploy-doctor: parseEnv distinguishes exact true from prefix truefalse", () => {
  const env1 = parseEnv("CRON_GIT_PUSH=truefalse");
  assert.notEqual(env1.CRON_GIT_PUSH, "true");

  const env2 = parseEnv("CRON_GIT_PUSH=true");
  assert.equal(env2.CRON_GIT_PUSH, "true");
});

test("deploy-doctor: getEffectiveRunnerEnv evaluates isolated .env via bash", async (t) => {
  const ws = await createTemporaryWorkspace("deploy-doctor-test-", t);
  const mockEnv = `
CRON_GIT_PUSH=true
PUBLIC_SITE_URL=https://isolated-test.pages.dev
LOCAL_SITE_URL=http://localhost:4321
SYNC_FIGURES_WEEKS=6
SYNC_FIGURES_MAX_MB=250
`;
  await writeFile(join(ws.path, ".env"), mockEnv, "utf8");

  const env = getEffectiveRunnerEnv(ws.path);
  assert.equal(env.CRON_GIT_PUSH, "true");
  assert.equal(env.PUBLIC_SITE_URL, "https://isolated-test.pages.dev");
  assert.equal(env.LOCAL_SITE_URL, "http://localhost:4321");
  assert.equal(env.SYNC_FIGURES_WEEKS, "6");
  assert.equal(env.SYNC_FIGURES_MAX_MB, "250");
});

test("deploy-doctor: classifyWorkingTree preserves leading whitespace and handles porcelain lines", () => {
  const porcelain = [
    " M src/data/arxiv-daily/2026-10-24.json",
    "?? public/figures/2026/w43/sample.jpg",
    " M scripts/deploy-doctor.mjs",
  ].join("\n");

  const result = classifyWorkingTree(porcelain);
  assert.equal(result.clean, false);
  assert.equal(result.dataFiles.length, 2);
  assert.deepEqual(result.dataFiles, [
    "src/data/arxiv-daily/2026-10-24.json",
    "public/figures/2026/w43/sample.jpg",
  ]);
  assert.equal(result.nonDataFiles.length, 1);
  assert.deepEqual(result.nonDataFiles, ["scripts/deploy-doctor.mjs"]);
});

test("deploy-doctor: classifyWorkingTree treats public/arxiv-figures and public/gcn-figures as allowed data", () => {
  const porcelain = [
    "?? public/arxiv-figures/2610.01214/soft-hard.png",
    "?? public/gcn-figures/GRB250419A/skymap.png",
    "?? public/arxiv-weekly/2026-W42.pdf",
    " M src/data/scientific-events.json",
  ].join("\n");

  const result = classifyWorkingTree(porcelain);
  assert.equal(result.clean, false);
  assert.equal(result.nonDataFiles.length, 0);
  assert.equal(result.dataFiles.length, 4);
});

test("deploy-doctor: classifyWorkingTree keeps code-to-data renames blocked", () => {
  // Cross-boundary rename from code to data must be treated as non-data (blocked)
  const crossPorcelain = "R  scripts/sample.json -> src/data/sample.json";
  const crossResult = classifyWorkingTree(crossPorcelain);
  assert.equal(crossResult.nonDataFiles.length, 1);
  assert.equal(crossResult.dataFiles.length, 0);

  // Rename within data boundary is allowed
  const dataPorcelain = "R  src/data/old.json -> src/data/new.json";
  const dataResult = classifyWorkingTree(dataPorcelain);
  assert.equal(dataResult.nonDataFiles.length, 0);
  assert.equal(dataResult.dataFiles.length, 1);
});

test("deploy-doctor: classifyWorkingTree reports clean on empty output", () => {
  assert.equal(classifyWorkingTree("").clean, true);
  assert.equal(classifyWorkingTree("   \n\n").clean, true);
});

test("deploy-doctor: checkGitRemoteConnectivity parses hash on success", () => {
  const mockExec = () => "664a0c0af22be74a9a635f2b916dc49c08cb2279\tHEAD\n";
  const result = checkGitRemoteConnectivity("/fake/root", { execFn: mockExec });
  assert.equal(result.ok, true);
  assert.equal(result.hash, "664a0c0af22be74a9a635f2b916dc49c08cb2279");
  assert.equal(result.error, null);
});

test("deploy-doctor: checkGitRemoteConnectivity captures failure and error output", () => {
  const mockExec = () => {
    const err = new Error("Command failed");
    err.stderr = Buffer.from("Connection closed by 198.18.0.82 port 443");
    throw err;
  };
  const result = checkGitRemoteConnectivity("/fake/root", { execFn: mockExec });
  assert.equal(result.ok, false);
  assert.equal(result.hash, null);
  assert.ok(result.error.includes("Connection closed by 198.18.0.82 port 443"));
});

test("deploy-doctor: runDeployDoctor registers network blocker when remote connectivity fails", (t) => {
  const logLines = [];
  const originalLog = console.log;
  console.log = (...args) => logLines.push(args.join(" "));
  t.after(() => {
    console.log = originalLog;
  });

  const failure = {
    ok: false,
    hash: null,
    output: null,
    error: "ssh: connect to host github.com port 22: Connection timed out",
  };

  const report = runDeployDoctor({
    connectivityResult: failure,
  });

  assert.equal(report.ok, false);
  const connBlocker = report.blockers.find((b) => b.includes("远程 Git 连通性探测失败"));
  assert.ok(connBlocker);
  assert.ok(connBlocker.includes("Connection timed out"));

  const fullOutput = logLines.join("\n");
  assert.ok(fullOutput.includes("SOCKS5-CONNECT:127.0.0.1:7890"));
  assert.ok(fullOutput.includes("校园网 / Clash TUN 代理修复指引"));
});

test("deploy-doctor: checkModelGatewayContract catches missing configured models and passes when present", async () => {
  const specs = collectConfiguredModelSpecs({
    AI_MODEL: "gpt-6-luna",
    AI_MODEL_BODY: "agy/gemini-4-hydrogen-medium",
    AI_BODY_FALLBACK_MODELS: "gpt-6.1-sol,missing-model",
    BOT_AI_MODEL: "bot-only-model",
  });
  assert.deepEqual(
    specs.map((s) => s.model),
    ["gpt-6-luna", "agy/gemini-4-hydrogen-medium", "bot-only-model", "gpt-6.1-sol", "missing-model"]
  );

  const pipelineSpecs = collectConfiguredModelSpecs(
    {
      AI_MODEL: "gpt-6-luna",
      BOT_AI_MODEL: "bot-only-model",
    },
    { scope: "pipeline" }
  );
  assert.deepEqual(
    pipelineSpecs.map((s) => s.model),
    ["gpt-6-luna"]
  );

  const mockFetch = async () =>
    new Response(
      JSON.stringify({
        data: [{ id: "gpt-6-luna" }, { id: "agy/gemini-4-hydrogen-medium" }, { id: "gpt-6.1-sol" }],
      }),
      { status: 200 }
    );

  const failRes = await checkModelGatewayContract({
    baseUrl: "http://localhost:8318/v1",
    apiKey: "test-key",
    models: specs,
    fetchImpl: mockFetch,
  });
  assert.equal(failRes.ok, false);
  assert.deepEqual(
    failRes.missingModels.map((m) => m.model),
    ["bot-only-model", "missing-model"]
  );

  const okRes = await checkModelGatewayContract({
    baseUrl: "http://localhost:8318/v1",
    apiKey: "test-key",
    models: specs.filter((s) => !["missing-model", "bot-only-model"].includes(s.model)),
    fetchImpl: mockFetch,
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.missingModels.length, 0);

  const skipRes = await checkModelGatewayContract({
    baseUrl: "http://localhost:8318/v1",
    apiKey: "",
    models: specs,
  });
  assert.equal(skipRes.ok, true);
  assert.equal(skipRes.skipped, true);
});

test("deploy-doctor: runDeployDoctor registers blocker when modelCheckResult fails", (t) => {
  const originalLog = console.log;
  console.log = () => {};
  t.after(() => {
    console.log = originalLog;
  });

  const report = runDeployDoctor({
    connectivityResult: { ok: true, hash: "abc1234", output: "abc1234 HEAD", error: null },
    modelCheckResult: {
      ok: false,
      skipped: false,
      availableModels: [],
      missingModels: [{ model: "gemini-4-hydrogen-medium", keys: ["AI_MODEL"] }],
      error: "网关缺少已配置模型: gemini-4-hydrogen-medium (AI_MODEL)",
    },
  });

  assert.equal(report.ok, false);
  assert.ok(report.blockers.some((b) => b.includes("AI 网关模型契约检查失败")));
});
