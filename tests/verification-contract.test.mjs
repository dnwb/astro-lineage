import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const packagePath = join(projectRoot, "package.json");
const workflowPath = join(projectRoot, ".github", "workflows", "verify.yml");
const fullWorkflowPath = join(projectRoot, ".github", "workflows", "verify-full.yml");

async function readPackage() {
  return JSON.parse(await readFile(packagePath, "utf8"));
}

function assertCleanOfflineRunnerJob(workflow, config, job, expectedCommand, timeoutMinutes) {
  assert.deepEqual(config.permissions, { contents: "read" });
  assert.equal(job?.["runs-on"], "ubuntu-24.04");
  assert.equal(job?.["timeout-minutes"], timeoutMinutes);
  assert.deepEqual(job?.env, {
    CI: true,
    ASTRO_TELEMETRY_DISABLED: "1",
  });
  assert.deepEqual(
    job?.steps?.map((step) => step.uses ?? step.run),
    ["actions/checkout@v4", "actions/setup-node@v4", "npm ci --ignore-scripts", expectedCommand]
  );
  assert.equal(job?.steps?.[1]?.with?.["node-version"], "22.20.0");
  assert.equal(job?.steps?.[1]?.with?.cache, "npm");
  assert.doesNotMatch(workflow, /\b(?:deploy|publish|pages|netlify|vercel|wrangler)\b/iu);
  assert.equal(
    workflow.indexOf("npm ci --ignore-scripts") < workflow.indexOf(expectedCommand),
    true
  );
}

test("the frozen npm commands and fast PR gate script retain their verification contract", async () => {
  const packageJson = await readPackage();
  assert.equal(packageJson.name, "astro-lineage");
  assert.equal(packageJson.engines?.node, ">=22.20.0");
  assert.equal(packageJson.scripts.dev, "node scripts/validate.mjs && astro dev");
  assert.equal(packageJson.scripts["arxiv:refresh"], "node scripts/arxiv-daily.mjs");
  assert.deepEqual(
    {
      validate: packageJson.scripts.validate,
      test: packageJson.scripts.test,
      check: packageJson.scripts.check,
      build: packageJson.scripts.build,
      verify: packageJson.scripts.verify,
    },
    {
      validate: "node scripts/validate.mjs",
      test: "node --test --test-concurrency=4 tests/*.test.mjs",
      check: "astro check",
      build: "npm run validate && node scripts/editorial-index.mjs && astro build",
      verify: "npm run validate && npm run test && npm run check && npm run build",
    }
  );

  const verify = packageJson.scripts.verify;
  assert.equal(packageJson.scripts["verify:offline"], verify);
  assert.deepEqual(verify.split(" && "), [
    "npm run validate",
    "npm run test",
    "npm run check",
    "npm run build",
  ]);
  const verifyFast = packageJson.scripts["verify:fast"];
  assert.deepEqual(verifyFast?.split(" && "), [
    "npm run validate",
    "npm run check",
    "npm run build",
    "npm run test:fast",
    "npm run test:hygiene",
  ]);
  assert.match(packageJson.scripts["test:hygiene"], /\btests\/verification-contract\.test\.mjs\b/u);
  assert.match(packageJson.scripts.build, /^npm run validate && /u);
  assert.doesNotMatch(packageJson.scripts.verify, /arxiv|refresh/iu);
  assert.equal(verifyFast.split(" && ").includes("npm run test"), false);
  assert.doesNotMatch(verifyFast, /arxiv|refresh/iu);
});

test("the PR gate workflow preserves the required check name and runs fast verification", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const config = parse(workflow);
  const job = config.jobs?.verify;
  assert.equal(config.name, "AstroLineage verification");
  assert.deepEqual(config.on, {
    push: null,
    pull_request: null,
    workflow_dispatch: null,
  });
  assert.equal(job?.name, "Offline V0.1 verification");
  assertCleanOfflineRunnerJob(workflow, config, job, "npm run verify:fast", 15);
});

test("the non-required full suite workflow runs npm run verify on schedule and manual dispatch", async () => {
  const workflow = await readFile(fullWorkflowPath, "utf8");
  const config = parse(workflow);
  const job = config.jobs?.["verify-full"];
  assert.equal(config.name, "AstroLineage full verification");
  assert.equal("pull_request" in (config.on ?? {}), false);
  assert.equal("workflow_dispatch" in (config.on ?? {}), true);
  assert.equal(Array.isArray(config.on?.schedule) && config.on.schedule.length > 0, true);
  assert.equal(typeof config.on.schedule[0]?.cron, "string");
  assert.equal(job?.name, "Full V0.1 offline suite");
  assert.notEqual(job?.name, "Offline V0.1 verification");
  assertCleanOfflineRunnerJob(workflow, config, job, "npm run verify", 25);
});

test("the verification workflows keep scholarly source refresh outside production CI", async () => {
  const workflows = [
    await readFile(workflowPath, "utf8"),
    await readFile(fullWorkflowPath, "utf8"),
  ];
  const productionEntrypoints = [
    "scripts/validate.mjs",
    "scripts/content-validator.mjs",
    "scripts/validation/works.mjs",
    "scripts/validation/versions.mjs",
    "scripts/validation/evidence.mjs",
    "scripts/validation/ontology.mjs",
    "scripts/validation/methods.mjs",
    "scripts/validation/edges.mjs",
    "scripts/validation/editorial.mjs",
    "scripts/validation/visibility.mjs",
    "scripts/editorial-index.mjs",
    "scripts/reader-projection.mjs",
  ];

  for (const relativePath of productionEntrypoints) {
    const source = await readFile(join(projectRoot, relativePath), "utf8");
    assert.doesNotMatch(
      source,
      /(?:from\s+["']node:(?:http|https)["']|\b(?:fetch|XMLHttpRequest)\s*\()/u,
      relativePath
    );
  }

  for (const workflow of workflows) {
    assert.match(workflow, /committed canonical content/u);
    assert.match(workflow, /never\n\s+# contacts bibliographic providers/u);
    assert.doesNotMatch(workflow, /(?:source.?refresh|export\.arxiv|api\.crossref|adsabs)/iu);
  }
});
