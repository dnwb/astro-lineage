import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { chmod, copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { createTemporaryWorkspace } from "./helpers/temporary-workspace.mjs";

const runner = resolve(import.meta.dirname, "../scripts/cron-runner.sh");
const repoPreCommit = resolve(import.meta.dirname, "../.husky/pre-commit");
const huskyHookShell = resolve(import.meta.dirname, "../node_modules/husky/husky");
const stub = `
node() { printf 'node %s\\n' "$*" >> "$STUB_LOG"; if [[ "$*" == "-e "* ]]; then printf '1\\n'; fi; if [[ "$*" == "scripts/notebooklm-sync.mjs --capture-build "* && "$STUB_CAPTURE_FAIL" == 1 ]]; then return 1; fi; if [[ "$*" == "scripts/notebooklm-sync.mjs --export "* && "$STUB_EXPORT_FAIL" == 1 ]]; then return 1; fi; if [[ "$*" == "scripts/notebooklm-sync.mjs --built "* && "$STUB_BUILT_FAIL" == 1 ]]; then return 1; fi; }
npm() { printf 'npm %s\\n' "$*" >> "$STUB_LOG"; [[ "$STUB_BUILD_FAIL" != 1 ]]; }
systemctl() { printf 'systemctl %s\\n' "$*" >> "$STUB_LOG"; }
git() { if [[ "$*" == "status "* ]]; then printf ' M src/data/arxiv-daily.json\\n'; elif [[ "$*" == "log "* ]]; then printf 'mock-commit\\n'; else command git "$@"; fi; }
date() { printf 'date %s weekday=%s\\n' "$*" "$STUB_WEEKDAY" >> "$STUB_LOG"; case "$*" in *+%u*) printf '%s\\n' "$STUB_WEEKDAY";; *+%s%N*) printf '1234567890123456789\\n';; *) printf '2026-10-01 00:00:00 CST\\n';; esac; }
export -f node npm systemctl git date
bash "$STUB_RUNNER" "$STUB_MODE"
`;

test("runner gives each kind one channel path, blocks stale export, and sends no proactive QQ", async (t) => {
  const { path } = await createTemporaryWorkspace("astro-lineage-runner-", t);
  await mkdir(resolve(path, "scripts"));
  await copyFile(runner, resolve(path, "scripts/cron-runner.sh"));
  for (const [mode, weekday, flags, expectedKinds, exitCode] of [
    ["auto", "1", {}, ["preliminary"], 0],
    ["auto", "5", {}, ["preliminary", "weekly"], 0],
    ["reconcile", "2", {}, ["both"], 0],
    ["reconcile", "6", {}, ["both"], 0],
    ["daily", "5", {}, ["both"], 0],
    ["weekly", "1", {}, ["weekly"], 0],
    ["auto", "5", { STUB_EXPORT_FAIL: "1" }, ["preliminary", "weekly"], 1],
    ["auto", "1", { STUB_CAPTURE_FAIL: "1" }, [], 1],
    ["auto", "1", { STUB_BUILD_FAIL: "1" }, [], 1],
    ["auto", "1", { STUB_BUILT_FAIL: "1" }, [], 1],
  ]) {
    const log = resolve(path, `${mode}-${weekday}-${Object.keys(flags).join("-") || "ok"}.log`);
    const result = spawnSync("bash", ["-c", stub], {
      encoding: "utf8",
      env: {
        ...process.env,
        STUB_RUNNER: resolve(path, "scripts/cron-runner.sh"),
        STUB_LOG: log,
        STUB_WEEKDAY: weekday,
        STUB_MODE: mode,
        STUB_CAPTURE_FAIL: "0",
        STUB_EXPORT_FAIL: "0",
        STUB_BUILD_FAIL: "0",
        STUB_BUILT_FAIL: "0",
        ...flags,
      },
    });
    assert.equal(result.status, exitCode, result.stderr + result.stdout);
    const calls = (await readFile(log, "utf8")).trim().split("\n");
    assert.deepEqual(
      calls
        .filter((line) => line.startsWith("node scripts/notebooklm-sync.mjs --deliver "))
        .map((line) => line.split(" ")[3]),
      expectedKinds,
      JSON.stringify({ mode, weekday, flags, calls })
    );
    assert.equal(
      calls.some((line) => /qq-send|tencent-channel-publisher/u.test(line)),
      false
    );
    if (!["agent", "bot", "notebook"].includes(mode)) {
      const capture = calls.findIndex((line) => line.includes(" --capture-build "));
      const build = calls.findIndex((line) => line === "npm run build");
      assert.ok(capture >= 0);
      if (!flags.STUB_CAPTURE_FAIL) assert.ok(build > capture);
      if (!flags.STUB_CAPTURE_FAIL && !flags.STUB_BUILD_FAIL)
        assert.ok(calls.findIndex((line) => line.includes(" --built ")) > build);
    }
    if (flags.STUB_CAPTURE_FAIL)
      assert.equal(
        calls.some((line) => line === "npm run build"),
        false
      );
    if (flags.STUB_BUILD_FAIL)
      assert.equal(
        calls.some((line) => line.includes(" --built ")),
        false
      );
    if (flags.STUB_BUILT_FAIL)
      assert.equal(
        calls.some((line) => line.includes(" --export ")),
        false
      );
    if (flags.STUB_EXPORT_FAIL)
      assert.equal(
        calls.some((line) => line.includes(" --export ")),
        true
      );
  }
});

test("sync_git_data guards against non-master branch and dirty non-data working tree", async (t) => {
  const { path } = await createTemporaryWorkspace("astro-lineage-runner-git-", t);
  await mkdir(resolve(path, "scripts"));
  await copyFile(runner, resolve(path, "scripts/cron-runner.sh"));

  // 1. When on a feature branch, git push must NOT be attempted
  const gitLog = resolve(path, "git.log");
  const gitStub = `
git() {
  printf 'git %s\\n' "$*" >> "${gitLog}";
  if [[ "$*" == "symbolic-ref --short HEAD" ]]; then
    printf 'feature-test\\n';
    return 0;
  fi
  return 0;
}
node() { return 0; }
export -f git node
CRON_GIT_PUSH=true bash "${resolve(path, "scripts/cron-runner.sh")}" sync-git
`;
  const res1 = spawnSync("bash", ["-c", gitStub], { encoding: "utf8" });
  assert.equal(res1.status, 0, res1.stderr);
  const gitCalls1 = (await readFile(gitLog, "utf8")).trim().split("\n");
  assert.equal(
    gitCalls1.some((l) => l.includes("push")),
    false,
    "must not push on feature branch"
  );

  // 2. When on master but dirty non-data code exists, git push must NOT be attempted
  const gitLog2 = resolve(path, "git2.log");
  const gitStub2 = `
git() {
  printf 'git %s\\n' "$*" >> "${gitLog2}";
  if [[ "$*" == "symbolic-ref --short HEAD" ]]; then
    printf 'master\\n';
    return 0;
  fi
  if [[ "$*" == "status --porcelain" ]]; then
    printf ' M src/components/SomeComponent.astro\\n';
    return 0;
  fi
  return 0;
}
node() { return 0; }
export -f git node
CRON_GIT_PUSH=true bash "${resolve(path, "scripts/cron-runner.sh")}" sync-git
`;
  const res2 = spawnSync("bash", ["-c", gitStub2], { encoding: "utf8" });
  assert.equal(res2.status, 0, res2.stderr);
  const gitCalls2 = (await readFile(gitLog2, "utf8")).trim().split("\n");
  assert.equal(
    gitCalls2.some((l) => l.includes("push")),
    false,
    "must not push when non-data files are modified"
  );
});

function cleanGitEnv(overrides = {}) {
  const env = { ...process.env, ...overrides };
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_PREFIX",
  ]) {
    delete env[key];
  }
  return env;
}

function runGit(cwd, args) {
  const res = spawnSync("git", args, { cwd, encoding: "utf8", env: cleanGitEnv() });
  assert.equal(res.status, 0, `git ${args.join(" ")} failed: ${res.stderr || res.stdout}`);
  return res.stdout.trim();
}

async function setupBareAndTwoClones(t) {
  const { path: root } = await createTemporaryWorkspace("astro-lineage-git-sync-", t);
  const bare = resolve(root, "remote.git");
  const dev = resolve(root, "other-dev");
  const cron = resolve(root, "local-cron");

  await mkdir(bare, { recursive: true });
  runGit(bare, ["init", "--bare", "--initial-branch=master"]);

  runGit(root, ["clone", bare, dev]);
  runGit(dev, ["config", "user.name", "Dev"]);
  runGit(dev, ["config", "user.email", "dev@example.com"]);
  await writeFile(resolve(dev, "README.md"), "init\n", "utf8");
  runGit(dev, ["add", "README.md"]);
  runGit(dev, ["commit", "-m", "init"]);
  runGit(dev, ["push", "-u", "origin", "master"]);

  runGit(root, ["clone", bare, cron]);
  runGit(cron, ["config", "user.name", "Cron"]);
  runGit(cron, ["config", "user.email", "cron@example.com"]);
  await mkdir(resolve(cron, "scripts"), { recursive: true });
  await mkdir(resolve(cron, "src/data"), { recursive: true });
  await copyFile(runner, resolve(cron, "scripts/cron-runner.sh"));
  // Stub sync-recent-figures.mjs as a no-op so git status stays clean of code changes
  await writeFile(resolve(cron, "scripts/sync-recent-figures.mjs"), "// noop\n", "utf8");
  await writeFile(resolve(cron, ".gitignore"), ".cache/\n", "utf8");
  await writeFile(resolve(cron, "src/data/.gitkeep"), "", "utf8");
  runGit(cron, ["add", "scripts/", ".gitignore", "src/data/.gitkeep"]);
  runGit(cron, ["commit", "-m", "add runner"]);
  runGit(cron, ["push", "origin", "master"]);

  runGit(dev, ["pull", "origin", "master"]);
  return { root, bare, dev, cron };
}

test("sync_git_data rebases and pushes when origin/master advances with non-conflicting commits", async (t) => {
  const { dev, cron } = await setupBareAndTwoClones(t);

  // Remote advances by 2 commits (simulating PR #58, #59 merged on origin/master)
  await writeFile(resolve(dev, "README.md"), "pr58\n", "utf8");
  runGit(dev, ["add", "README.md"]);
  runGit(dev, ["commit", "-m", "PR #58"]);
  await writeFile(resolve(dev, "README.md"), "pr59\n", "utf8");
  runGit(dev, ["add", "README.md"]);
  runGit(dev, ["commit", "-m", "PR #59"]);
  runGit(dev, ["push", "origin", "master"]);

  // Local cron produces new data in src/data/
  await mkdir(resolve(cron, "src/data"), { recursive: true });
  await writeFile(resolve(cron, "src/data/edition.json"), '{"ok":true}\n', "utf8");

  const res = spawnSync("bash", ["scripts/cron-runner.sh", "sync-git"], {
    cwd: cron,
    encoding: "utf8",
    env: cleanGitEnv({ CRON_GIT_PUSH: "true" }),
  });

  assert.equal(res.status, 0, `expected exit 0, got ${res.status}:\n${res.stdout}\n${res.stderr}`);
  const remoteHead = runGit(dev, ["ls-remote", "origin", "refs/heads/master"]).split(/\s+/)[0];
  const localHead = runGit(cron, ["rev-parse", "HEAD"]);
  assert.equal(localHead, remoteHead, "local HEAD should match origin/master after rebase+push");
});

test("sync_git_data ignores the retained wiki directory without publishing it", async (t) => {
  const { dev, cron } = await setupBareAndTwoClones(t);

  await writeFile(resolve(cron, ".gitignore"), ".cache/\n/wiki/\n", "utf8");
  runGit(cron, ["add", ".gitignore"]);
  runGit(cron, ["commit", "-m", "ignore retained wiki directory"]);
  runGit(cron, ["push", "origin", "master"]);
  runGit(dev, ["pull", "origin", "master"]);
  await mkdir(resolve(cron, "wiki"), { recursive: true });
  await writeFile(resolve(cron, "wiki", "session.md"), "Codex Wiki note\n", "utf8");
  await writeFile(resolve(cron, "src/data", "edition.json"), '{"edition":"2026-12-20"}\n', "utf8");

  const res = spawnSync("bash", ["scripts/cron-runner.sh", "sync-git"], {
    cwd: cron,
    encoding: "utf8",
    env: cleanGitEnv({ CRON_GIT_PUSH: "true" }),
  });

  assert.equal(res.status, 0, `expected exit 0, got ${res.status}\n${res.stdout}\n${res.stderr}`);
  assert.equal(await readFile(resolve(cron, "wiki", "session.md"), "utf8"), "Codex Wiki note\n");
  assert.equal(runGit(cron, ["status", "--porcelain"]), "");
  assert.equal(runGit(cron, ["log", "-1", "--format=%s"]), "chore(arxiv): sync recent editions & archives");

  runGit(dev, ["pull", "origin", "master"]);
  assert.equal(await readFile(resolve(dev, "src/data", "edition.json"), "utf8"), '{"edition":"2026-12-20"}\n');
  assert.equal(existsSync(resolve(dev, "wiki", "session.md")), false);
});

async function setupConflictingDataChange(dev, cron) {
  await mkdir(resolve(dev, "src/data"), { recursive: true });
  await writeFile(resolve(dev, "src/data/shared.json"), '{"from":"remote"}\n', "utf8");
  runGit(dev, ["add", "src/data/shared.json"]);
  runGit(dev, ["commit", "-m", "remote data conflict"]);
  runGit(dev, ["push", "origin", "master"]);

  await writeFile(resolve(cron, "src/data/shared.json"), '{"from":"local"}\n', "utf8");
}

test("sync_git_data aborts rebase, preserves local commit, and exits 1 on conflict", async (t) => {
  const { dev, cron } = await setupBareAndTwoClones(t);
  await setupConflictingDataChange(dev, cron);

  const res = spawnSync("bash", ["scripts/cron-runner.sh", "sync-git"], {
    cwd: cron,
    encoding: "utf8",
    env: cleanGitEnv({ CRON_GIT_PUSH: "true" }),
  });

  assert.equal(res.status, 1, `expected exit 1 on rebase conflict, got ${res.status}`);
  assert.match(res.stderr, /rebase --abort|冲突/u);
  // Must not leave repo in mid-rebase or detached HEAD
  assert.equal(runGit(cron, ["symbolic-ref", "--short", "HEAD"]), "master");
  assert.equal(runGit(cron, ["status", "--porcelain"]), "");
  const localContent = await readFile(resolve(cron, "src/data/shared.json"), "utf8");
  assert.equal(localContent, '{"from":"local"}\n');
});

test("sync_git_data retries push once after fetch+rebase when first push fails", async (t) => {
  const { root, dev, cron } = await setupBareAndTwoClones(t);

  await writeFile(resolve(cron, "src/data/edition.json"), '{"ok":true}\n', "utf8");

  const attemptFile = resolve(root, "push-attempts.txt");
  const script = `
git() {
  if [[ "$1" == "push" ]]; then
    local n=0
    if [[ -f "${attemptFile}" ]]; then n=$(cat "${attemptFile}"); fi
    n=$((n + 1))
    printf '%s' "$n" > "${attemptFile}"
    if [[ "$n" -eq 1 ]]; then
      printf 'simulated push race\\n' >&2
      return 1
    fi
  fi
  command git "$@"
}
export -f git
CRON_GIT_PUSH=true bash scripts/cron-runner.sh sync-git
`;
  const res = spawnSync("bash", ["-c", script], {
    cwd: cron,
    encoding: "utf8",
    env: cleanGitEnv(),
  });

  assert.equal(
    res.status,
    0,
    `expected exit 0 after retry, got ${res.status}:\n${res.stdout}\n${res.stderr}`
  );
  assert.equal(await readFile(attemptFile, "utf8"), "2");
  const remoteHead = runGit(dev, ["ls-remote", "origin", "refs/heads/master"]).split(/\s+/)[0];
  const localHead = runGit(cron, ["rev-parse", "HEAD"]);
  assert.equal(localHead, remoteHead);
});

test("auto short-circuit propagates DELIVERY_FAILED=1 from sync_git_data as exit 1", async (t) => {
  const { dev, cron } = await setupBareAndTwoClones(t);
  await setupConflictingDataChange(dev, cron);

  const script = `
node() {
  if [[ "$1" == "-e" ]]; then
    printf '0\\n'
  fi
  return 0
}
export -f node
CRON_GIT_PUSH=true bash scripts/cron-runner.sh auto
`;
  const res = spawnSync("bash", ["-c", script], {
    cwd: cron,
    encoding: "utf8",
    env: cleanGitEnv(),
  });

  assert.equal(
    res.status,
    1,
    `expected exit 1 when auto short-circuit hits git sync failure, got ${res.status}`
  );
});

test("sync_git_data aborts without committing or pushing when a tracked src/data file is deleted", async (t) => {
  const { dev, cron } = await setupBareAndTwoClones(t);
  await writeFile(resolve(cron, "src/data/tracked.json"), '{"keep":true}\n', "utf8");
  runGit(cron, ["add", "src/data/tracked.json"]);
  runGit(cron, ["commit", "-m", "track data file"]);
  runGit(cron, ["push", "origin", "master"]);
  runGit(dev, ["pull", "origin", "master"]);

  const headBefore = runGit(cron, ["rev-parse", "HEAD"]);
  const remoteBefore = runGit(dev, ["ls-remote", "origin", "refs/heads/master"]).split(/\s+/)[0];

  // Simulate destructive deletion of a tracked src/data file plus another data edit
  const { rm } = await import("node:fs/promises");
  await rm(resolve(cron, "src/data/tracked.json"));
  await writeFile(resolve(cron, "src/data/new.json"), '{"ok":true}\n', "utf8");

  const res = spawnSync("bash", ["scripts/cron-runner.sh", "sync-git"], {
    cwd: cron,
    encoding: "utf8",
    env: cleanGitEnv({ CRON_GIT_PUSH: "true" }),
  });

  assert.equal(
    res.status,
    1,
    `expected exit 1 on src/data deletion, got ${res.status}\n${res.stdout}\n${res.stderr}`
  );
  assert.match(res.stderr, /src\/data/u);
  assert.equal(
    runGit(cron, ["rev-parse", "HEAD"]),
    headBefore,
    "must not create a commit deleting src/data"
  );
  assert.equal(
    runGit(dev, ["ls-remote", "origin", "refs/heads/master"]).split(/\s+/)[0],
    remoteBefore,
    "must not push to origin/master"
  );
});

test("sync_git_data separates data publish (src/data + arxiv-weekly) and figure sync (arxiv-figures + gcn-figures) into distinct commits", async (t) => {
  const { dev, cron } = await setupBareAndTwoClones(t);

  // Replace stub sync-recent-figures.mjs with one that selectively stages only referenced figures
  await mkdir(resolve(cron, "public"), { recursive: true });
  await writeFile(resolve(cron, "public/.gitkeep"), "", "utf8");
  await writeFile(
    resolve(cron, "scripts/sync-recent-figures.mjs"),
    `import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
if (existsSync("public/arxiv-figures/2611.00001/fig1.png")) {
  execSync("git add -f public/arxiv-figures/2611.00001/fig1.png", { stdio: "inherit" });
}
`,
    "utf8"
  );
  runGit(cron, ["add", "public/.gitkeep", "scripts/sync-recent-figures.mjs"]);
  runGit(cron, ["commit", "-m", "stub selective figure sync"]);
  runGit(cron, ["push", "origin", "master"]);
  runGit(dev, ["pull", "origin", "master"]);

  const headBefore = runGit(cron, ["rev-parse", "HEAD"]);

  await writeFile(resolve(cron, "src/data/edition.json"), '{"edition":"2026-11-30"}\n', "utf8");
  await mkdir(resolve(cron, "public/arxiv-weekly"), { recursive: true });
  await writeFile(resolve(cron, "public/arxiv-weekly/2026-W48.pdf"), "%PDF-stub\n", "utf8");
  await mkdir(resolve(cron, "public/arxiv-figures/2611.00001"), { recursive: true });
  await writeFile(resolve(cron, "public/arxiv-figures/2611.00001/fig1.png"), "png\n", "utf8");
  await mkdir(resolve(cron, "public/arxiv-figures/old"), { recursive: true });
  await writeFile(resolve(cron, "public/arxiv-figures/old/untracked.png"), "old\n", "utf8");
  await mkdir(resolve(cron, "public/gcn-figures"), { recursive: true });
  await writeFile(resolve(cron, "public/gcn-figures/grb-261130a.png"), "gcn\n", "utf8");

  const res = spawnSync("bash", ["scripts/cron-runner.sh", "sync-git"], {
    cwd: cron,
    encoding: "utf8",
    env: cleanGitEnv({ CRON_GIT_PUSH: "true" }),
  });

  assert.equal(res.status, 0, `expected exit 0, got ${res.status}\n${res.stdout}\n${res.stderr}`);

  const commits = runGit(cron, ["rev-list", "--reverse", `${headBefore}..HEAD`])
    .split("\n")
    .filter(Boolean);
  assert.equal(
    commits.length,
    2,
    `expected 2 separate commits (data then figures), got ${commits.length}`
  );

  const [dataSha, figureSha] = commits;
  const dataFiles = runGit(cron, ["diff-tree", "--no-commit-id", "--name-only", "-r", dataSha])
    .split("\n")
    .filter(Boolean)
    .sort();
  const figureFiles = runGit(cron, ["diff-tree", "--no-commit-id", "--name-only", "-r", figureSha])
    .split("\n")
    .filter(Boolean)
    .sort();
  const dataSubject = runGit(cron, ["log", "-1", "--format=%s", dataSha]);
  const figureSubject = runGit(cron, ["log", "-1", "--format=%s", figureSha]);

  assert.deepEqual(dataFiles, ["public/arxiv-weekly/2026-W48.pdf", "src/data/edition.json"]);
  assert.doesNotMatch(
    dataSubject,
    /figure/iu,
    "data-only commit message must not claim figures were included"
  );
  assert.deepEqual(figureFiles, [
    "public/arxiv-figures/2611.00001/fig1.png",
    "public/gcn-figures/grb-261130a.png",
  ]);
  assert.match(figureSubject, /figure/iu);

  // Untracked arxiv-figures outside selective sync must stay untracked
  const remainingStatus = runGit(cron, ["status", "--porcelain", "--untracked-files=all"]);
  assert.match(remainingStatus, /\?\?\s+public\/arxiv-figures\/old\/untracked\.png/u);
});

test("hook isolation skips pre-commit in cron without relying only on --no-verify, while dev commits still run hooks", async (t) => {
  const { root, dev, cron } = await setupBareAndTwoClones(t);

  // Install stub npx/npm that record invocations and fail if pre-commit runs
  const stubBin = resolve(root, "stub-bin");
  const hookLog = resolve(root, "hook-invocations.log");
  await mkdir(stubBin, { recursive: true });
  for (const binName of ["npx", "npm"]) {
    const binPath = resolve(stubBin, binName);
    await writeFile(
      binPath,
      `#!/usr/bin/env bash\nprintf '%s %s\\n' "${binName}" "$*" >> "${hookLog}"\nexit 0\n`,
      "utf8"
    );
    await chmod(binPath, 0o755);
  }

  async function installRepoLocalHusky(repoDir) {
    await mkdir(resolve(repoDir, ".husky/_"), { recursive: true });
    await copyFile(repoPreCommit, resolve(repoDir, ".husky/pre-commit"));
    await chmod(resolve(repoDir, ".husky/pre-commit"), 0o755);
    await copyFile(huskyHookShell, resolve(repoDir, ".husky/_/h"));
    await chmod(resolve(repoDir, ".husky/_/h"), 0o755);
    await writeFile(
      resolve(repoDir, ".husky/_/pre-commit"),
      '#!/usr/bin/env sh\n. "$(dirname "$0")/h"\n',
      "utf8"
    );
    await chmod(resolve(repoDir, ".husky/_/pre-commit"), 0o755);
    runGit(repoDir, ["config", "--local", "core.hooksPath", ".husky/_"]);
  }

  await installRepoLocalHusky(cron);
  await installRepoLocalHusky(dev);

  // 1. Plain git commit (NO --no-verify) in *-cron repo must no-op pre-commit
  await writeFile(resolve(cron, "src/data/manual.json"), '{"manual":true}\n', "utf8");
  runGit(cron, ["add", "src/data/manual.json"]);
  const cronManualCommit = spawnSync("git", ["commit", "-m", "manual cron commit"], {
    cwd: cron,
    encoding: "utf8",
    env: cleanGitEnv({ PATH: `${stubBin}:${process.env.PATH}`, HUSKY: "" }),
  });
  assert.equal(cronManualCommit.status, 0, cronManualCommit.stderr + cronManualCommit.stdout);
  assert.equal(existsSync(hookLog), false, "*-cron worktree must not execute pre-commit suite");

  // 2. cron-runner.sh sync-git sets HUSKY=0 + ASTRO_LINEAGE_CRON_WORKTREE=1 and skips hooks even in non-*-cron path
  const neutralRepo = resolve(root, "neutral-runner-repo");
  runGit(root, ["clone", resolve(root, "remote.git"), neutralRepo]);
  runGit(neutralRepo, ["config", "user.name", "Cron"]);
  runGit(neutralRepo, ["config", "user.email", "cron@example.com"]);
  await installRepoLocalHusky(neutralRepo);
  await writeFile(resolve(neutralRepo, "src/data/runner.json"), '{"runner":true}\n', "utf8");
  const runnerSync = spawnSync("bash", ["scripts/cron-runner.sh", "sync-git"], {
    cwd: neutralRepo,
    encoding: "utf8",
    env: cleanGitEnv({
      PATH: `${stubBin}:${process.env.PATH}`,
      CRON_GIT_PUSH: "true",
      HUSKY: "",
    }),
  });
  assert.equal(runnerSync.status, 0, runnerSync.stderr + runnerSync.stdout);
  assert.equal(existsSync(hookLog), false, "cron-runner sync-git must not run pre-commit suite");

  // 3. Normal dev repo (no cron env, no marker, not *-cron) MUST still run pre-commit hooks on code commit
  await writeFile(resolve(dev, "README.md"), "dev code change\n", "utf8");
  runGit(dev, ["add", "README.md"]);
  const devCommit = spawnSync("git", ["commit", "-m", "dev code change"], {
    cwd: dev,
    encoding: "utf8",
    env: cleanGitEnv({ PATH: `${stubBin}:${process.env.PATH}`, HUSKY: "" }),
  });
  assert.equal(devCommit.status, 0, devCommit.stderr + devCommit.stdout);
  const logText = await readFile(hookLog, "utf8");
  assert.match(logText, /npx lint-staged/u);
  assert.match(logText, /npm run test:fast/u);
});

test("prepare-hooks skips husky install in cron worktrees and installs in dev worktrees", async (t) => {
  const { prepareHooks } = await import("../scripts/prepare-hooks.mjs");
  const { path: root } = await createTemporaryWorkspace("astro-lineage-prepare-", t);

  const devDir = resolve(root, "astro-lineage-dev");
  const cronDir = resolve(root, "astro-lineage-cron");
  const neutralDir = resolve(root, "astro-lineage-worktree");
  const markerDir = resolve(root, "astro-lineage-marker");
  await mkdir(devDir, { recursive: true });
  await mkdir(cronDir, { recursive: true });
  await mkdir(neutralDir, { recursive: true });
  await mkdir(markerDir, { recursive: true });
  await writeFile(resolve(markerDir, ".cron-worktree"), "", "utf8");

  let calls = 0;
  const fakeInstaller = () => {
    calls += 1;
    return "";
  };

  assert.deepEqual(await prepareHooks({ cwd: devDir, env: {}, installer: fakeInstaller }), {
    skipped: false,
    installed: true,
    reason: null,
  });
  assert.equal(calls, 1);

  for (const [cwd, env] of [
    [cronDir, {}],
    [neutralDir, { ASTRO_LINEAGE_CRON_WORKTREE: "1" }],
    [neutralDir, { HUSKY: "0" }],
    [markerDir, {}],
  ]) {
    const res = await prepareHooks({ cwd, env, installer: fakeInstaller });
    assert.equal(res.skipped, true, JSON.stringify({ cwd, env, res }));
    assert.equal(res.installed, false);
  }
  assert.equal(calls, 1, "cron worktrees must never invoke husky installer");
});

const PROTECTED_DATA_BASELINE_PATHS = [
  "src/data/arxiv-archives/daily/2026-09-07.json",
  "src/data/arxiv-archives/daily/2026-09-08.json",
  "src/data/arxiv-archives/daily/2026-09-09.json",
  "src/data/arxiv-archives/daily/2026-09-10.json",
  "src/data/arxiv-archives/daily/2026-09-13.json",
  "src/data/arxiv-archives/daily/2026-09-14.json",
  "src/data/arxiv-archives/daily/2026-09-15.json",
  "src/data/arxiv-archives/daily/2026-09-16.json",
  "src/data/arxiv-archives/daily/2026-09-17.json",
  "src/data/arxiv-archives/daily/2026-09-20.json",
  "src/data/arxiv-archives/daily/2026-09-21.json",
  "src/data/arxiv-archives/daily/2026-09-22.json",
  "src/data/arxiv-archives/daily/2026-09-23.json",
  "src/data/arxiv-archives/daily/2026-09-24.json",
  "src/data/arxiv-archives/daily/2026-09-27.json",
  "src/data/arxiv-archives/daily/2026-09-28.json",
  "src/data/arxiv-archives/daily/2026-09-29.json",
  "src/data/arxiv-archives/daily/2026-09-30.json",
  "src/data/arxiv-archives/daily/2026-10-01.json",
  "src/data/arxiv-archives/daily/2026-10-04.json",
  "src/data/arxiv-archives/daily/2026-10-05.json",
  "src/data/arxiv-archives/daily/2026-10-06.json",
  "src/data/arxiv-archives/daily/2026-10-07.json",
  "src/data/arxiv-archives/daily/2026-10-08.json",
  "src/data/arxiv-archives/daily/2026-10-11.json",
  "src/data/arxiv-archives/daily/2026-10-12.json",
  "src/data/arxiv-archives/daily/2026-10-13.json",
  "src/data/arxiv-archives/daily/2026-10-14.json",
  "src/data/arxiv-archives/daily/2026-10-15.json",
  "src/data/arxiv-archives/daily/2026-10-18.json",
  "src/data/arxiv-archives/daily/2026-10-19.json",
  "src/data/arxiv-archives/daily/2026-10-20.json",
  "src/data/arxiv-archives/daily/2026-10-21.json",
  "src/data/arxiv-archives/daily/2026-10-22.json",
  "src/data/arxiv-archives/daily/2026-10-25.json",
  "src/data/arxiv-archives/daily/2026-10-26.json",
  "src/data/arxiv-archives/daily/2026-10-27.json",
  "src/data/arxiv-archives/daily/2026-10-28.json",
  "src/data/arxiv-archives/daily/2026-10-29.json",
  "src/data/arxiv-archives/daily/2026-11-01.json",
  "src/data/arxiv-archives/daily/2026-11-02.json",
  "src/data/arxiv-archives/daily/2026-11-03.json",
  "src/data/arxiv-archives/daily/2026-11-04.json",
  "src/data/arxiv-archives/daily/2026-11-05.json",
  "src/data/arxiv-archives/daily/2026-11-08.json",
  "src/data/arxiv-archives/daily/2026-11-09.json",
  "src/data/arxiv-archives/daily/2026-11-10.json",
  "src/data/arxiv-archives/daily/2026-11-12.json",
  "src/data/arxiv-archives/daily/2026-11-15.json",
  "src/data/arxiv-archives/daily/2026-11-16.json",
  "src/data/arxiv-archives/daily/2026-11-17.json",
  "src/data/arxiv-archives/daily/2026-11-18.json",
  "src/data/arxiv-archives/daily/2026-11-19.json",
  "src/data/arxiv-archives/daily/2026-11-22.json",
  "src/data/arxiv-archives/daily/2026-11-23.json",
  "src/data/arxiv-archives/daily/2026-11-24.json",
  "src/data/arxiv-archives/daily/2026-11-25.json",
  "src/data/arxiv-archives/daily/2026-11-29.json",
  "src/data/arxiv-archives/daily/2026-11-30.json",
  "src/data/arxiv-archives/dirty-weeks.json",
  "src/data/arxiv-archives/manifest.json",
  "src/data/arxiv-archives/weekly/2026-W37.json",
  "src/data/arxiv-archives/weekly/2026-W38.json",
  "src/data/arxiv-archives/weekly/2026-W39.json",
  "src/data/arxiv-archives/weekly/2026-W40.json",
  "src/data/arxiv-archives/weekly/2026-W41.json",
  "src/data/arxiv-archives/weekly/2026-W42.json",
  "src/data/arxiv-archives/weekly/2026-W43.json",
  "src/data/arxiv-archives/weekly/2026-W44.json",
  "src/data/arxiv-archives/weekly/2026-W45.json",
  "src/data/arxiv-archives/weekly/2026-W46.json",
  "src/data/arxiv-archives/weekly/2026-W47.json",
  "src/data/arxiv-archives/weekly/2026-W48.json",
  "src/data/arxiv-archives/weekly/2026-W49.json",
  "src/data/arxiv-daily.json",
  "src/data/arxiv-weekly.json",
  "src/data/daily-radar.json",
  "src/data/gcn-events/ep-240414a.json",
  "src/data/gcn-events/ep-241021a.json",
  "src/data/gcn-events/ep-260321a.json",
  "src/data/gcn-events/ep-261025a.json",
  "src/data/gcn-events/grb-060218.json",
  "src/data/gcn-events/grb-060614.json",
  "src/data/gcn-events/grb-090618.json",
  "src/data/gcn-events/grb-110503a.json",
  "src/data/gcn-events/grb-111209a.json",
  "src/data/gcn-events/grb-181201a.json",
  "src/data/gcn-events/grb-191019a.json",
  "src/data/gcn-events/grb-200415a.json",
  "src/data/gcn-events/grb-210619b.json",
  "src/data/gcn-events/grb-211211a.json",
  "src/data/gcn-events/grb-211227a.json",
  "src/data/gcn-events/grb-220627a.json",
  "src/data/gcn-events/grb-220706a.json",
  "src/data/gcn-events/grb-221009a.json",
  "src/data/gcn-events/grb-230307a.json",
  "src/data/gcn-events/grb-240825a.json",
  "src/data/gcn-events/grb-241030a.json",
  "src/data/gcn-events/grb-241113b.json",
  "src/data/gcn-events/grb-250419a.json",
  "src/data/gcn-events/grb-250920c.json",
  "src/data/gcn-events/grb-251013c.json",
  "src/data/gcn-events/grb-251222a.json",
  "src/data/gcn-events/grb-260730b.json",
  "src/data/gcn-events/grb-260924a.json",
  "src/data/gcn-events/grb-261024d.json",
  "src/data/gcn-events/grb-261026a.json",
  "src/data/gcn-events/grb-261029a.json",
  "src/data/gcn-events/grb-261103a.json",
  "src/data/gcn-events/grb-261104a.json",
  "src/data/gcn-events/grb-261108a.json",
  "src/data/gcn-events/grb-261108c.json",
  "src/data/gcn-events/grb-261108d.json",
  "src/data/gcn-events/grb-261110a.json",
  "src/data/gcn-events/grb-261113a.json",
  "src/data/gcn-events/grb-261113b.json",
  "src/data/gcn-events/grb-261114a.json",
  "src/data/gcn-events/grb-261122b.json",
  "src/data/gcn-events/gw170817.json",
  "src/data/gcn-events/index.json",
  "src/data/paper-translations.json",
  "src/data/scientific-events.json",
];

function getRemoteMasterHead(repoDir) {
  return runGit(repoDir, ["ls-remote", "origin", "refs/heads/master"]).split(/\s+/)[0];
}

async function commitPlaceholderDataFiles(repoDir, paths, message = "seed protected src/data") {
  for (const relPath of paths) {
    const fullPath = resolve(repoDir, relPath);
    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, "{}\n", "utf8");
  }
  runGit(repoDir, ["add", "src/data/"]);
  runGit(repoDir, ["commit", "-m", message]);
}

async function seedProtectedBaseline(dev, cron, paths = PROTECTED_DATA_BASELINE_PATHS) {
  await commitPlaceholderDataFiles(dev, paths);
  runGit(dev, ["push", "origin", "master"]);
  runGit(cron, ["pull", "origin", "master"]);
}

async function commitWipedDataFiles(repoDir, paths, message = "wipe src/data") {
  for (const relPath of paths) {
    await rm(resolve(repoDir, relPath));
  }
  runGit(repoDir, ["add", "-A", "src/data/"]);
  runGit(repoDir, ["commit", "-m", message]);
}

test("sync_git_data blocks first push when a local commit already deleted protected src/data files", async (t) => {
  const { dev, cron } = await setupBareAndTwoClones(t);
  await seedProtectedBaseline(dev, cron);

  await commitWipedDataFiles(cron, PROTECTED_DATA_BASELINE_PATHS, "accidental wipe");
  const wipeHead = runGit(cron, ["rev-parse", "HEAD"]);
  const remoteBefore = getRemoteMasterHead(dev);

  const res = spawnSync("bash", ["scripts/cron-runner.sh", "sync-git"], {
    cwd: cron,
    encoding: "utf8",
    env: cleanGitEnv({ CRON_GIT_PUSH: "true" }),
  });

  assert.equal(res.status, 1, `expected exit 1 when pushing wiped src/data, got ${res.status}`);
  assert.match(res.stderr, /pre-push.*src\/data/u);
  assert.equal(runGit(cron, ["rev-parse", "HEAD"]), wipeHead, "local wipe commit must be retained");
  assert.equal(getRemoteMasterHead(dev), remoteBefore, "origin/master must remain unchanged");
});

test("sync_git_data blocks retry push after fetch+rebase when post-rebase tip lacks protected src/data files", async (t) => {
  const { root, dev, cron } = await setupBareAndTwoClones(t);

  // Local cron creates + deletes the 122 files before origin/master has them,
  // so origin/master vs HEAD has 0 deletions prior to the first push attempt.
  await commitPlaceholderDataFiles(cron, PROTECTED_DATA_BASELINE_PATHS, "local seed");
  await commitWipedDataFiles(cron, PROTECTED_DATA_BASELINE_PATHS, "local wipe");

  // Remote dev prepares the same 122 protected files plus a non-conflicting commit,
  // which will be pushed right as cron's first push fires (simulating a push race).
  await commitPlaceholderDataFiles(dev, PROTECTED_DATA_BASELINE_PATHS, "remote seed");
  await writeFile(resolve(dev, "README.md"), "remote advance\n", "utf8");
  runGit(dev, ["add", "README.md"]);
  runGit(dev, ["commit", "-m", "remote non-data advance"]);
  const expectedRemoteHead = runGit(dev, ["rev-parse", "HEAD"]);

  const attemptFile = resolve(root, "retry-block-attempts.txt");
  const script = `
git() {
  if [[ "$1" == "push" ]]; then
    local n=0
    if [[ -f "${attemptFile}" ]]; then n=$(cat "${attemptFile}"); fi
    n=$((n + 1))
    printf '%s' "$n" > "${attemptFile}"
    if [[ "$n" -eq 1 ]]; then
      command git -C "${dev}" push origin master:master >/dev/null 2>&1
    fi
  fi
  command git "$@"
}
export -f git
CRON_GIT_PUSH=true bash scripts/cron-runner.sh sync-git
`;

  const res = spawnSync("bash", ["-c", script], {
    cwd: cron,
    encoding: "utf8",
    env: cleanGitEnv(),
  });

  assert.equal(
    res.status,
    1,
    `expected exit 1 on post-rebase wipe block, got ${res.status}\n${res.stderr}`
  );
  assert.equal(
    await readFile(attemptFile, "utf8"),
    "1",
    "retry push must be blocked before calling git push a second time"
  );
  assert.match(res.stderr, /pre-push.*src\/data/u);
  assert.equal(runGit(cron, ["symbolic-ref", "--short", "HEAD"]), "master");
  assert.equal(runGit(cron, ["status", "--porcelain"]), "");
  assert.equal(runGit(cron, ["log", "-1", "--format=%s"]), "local wipe");
  assert.equal(
    getRemoteMasterHead(dev),
    expectedRemoteHead,
    "origin/master must remain on the protected remote commit"
  );
});

test("sync_git_data allows incremental src/data updates and additions when protected files remain intact", async (t) => {
  const { dev, cron } = await setupBareAndTwoClones(t);
  await seedProtectedBaseline(dev, cron);

  // Remote advances with a non-conflicting non-data commit
  await writeFile(resolve(dev, "README.md"), "remote docs update\n", "utf8");
  runGit(dev, ["add", "README.md"]);
  runGit(dev, ["commit", "-m", "remote docs update"]);
  runGit(dev, ["push", "origin", "master"]);

  // Local cron updates an existing protected file and adds a new daily archive
  await writeFile(resolve(cron, "src/data/arxiv-daily.json"), '{"updated":true}\n', "utf8");
  await writeFile(
    resolve(cron, "src/data/arxiv-archives/daily/2026-12-02.json"),
    '{"new":true}\n',
    "utf8"
  );

  const res = spawnSync("bash", ["scripts/cron-runner.sh", "sync-git"], {
    cwd: cron,
    encoding: "utf8",
    env: cleanGitEnv({ CRON_GIT_PUSH: "true" }),
  });

  assert.equal(
    res.status,
    0,
    `expected exit 0 on valid data update, got ${res.status}\n${res.stderr}`
  );
  const remoteHead = getRemoteMasterHead(dev);
  assert.equal(runGit(cron, ["rev-parse", "HEAD"]), remoteHead);
  runGit(dev, ["pull", "origin", "master"]);
  assert.equal(
    await readFile(resolve(dev, "src/data/arxiv-daily.json"), "utf8"),
    '{"updated":true}\n'
  );
  assert.equal(
    await readFile(resolve(dev, "src/data/arxiv-archives/daily/2026-12-02.json"), "utf8"),
    '{"new":true}\n'
  );
});

test("sync_git_data blocks push for 123-file 574c0ea wipe even when followed by a harmless commit", async (t) => {
  const { dev, cron } = await setupBareAndTwoClones(t);
  const wipe123Paths = [
    ...PROTECTED_DATA_BASELINE_PATHS,
    "src/data/arxiv-archives/daily/2026-12-01.json",
  ];
  await seedProtectedBaseline(dev, cron, wipe123Paths);

  await commitWipedDataFiles(cron, wipe123Paths, "wipe 123 src/data files");
  await writeFile(resolve(cron, "README.md"), "harmless follow-up commit\n", "utf8");
  runGit(cron, ["add", "README.md"]);
  runGit(cron, ["commit", "-m", "harmless follow-up"]);

  const localHead = runGit(cron, ["rev-parse", "HEAD"]);
  const remoteBefore = getRemoteMasterHead(dev);

  const res = spawnSync("bash", ["scripts/cron-runner.sh", "sync-git"], {
    cwd: cron,
    encoding: "utf8",
    env: cleanGitEnv({ CRON_GIT_PUSH: "true" }),
  });

  assert.equal(res.status, 1, `expected exit 1 on 123-file wipe, got ${res.status}`);
  assert.match(res.stderr, /缺失 123 个受保护 src\/data 文件/u);
  assert.equal(runGit(cron, ["rev-parse", "HEAD"]), localHead);
  assert.equal(getRemoteMasterHead(dev), remoteBefore);
});

test("sync_git_data fails closed and skips push when pre-push tree inspection fails", async (t) => {
  const { root, dev, cron } = await setupBareAndTwoClones(t);
  await writeFile(resolve(cron, "src/data/edition.json"), '{"ok":true}\n', "utf8");
  runGit(cron, ["add", "src/data/edition.json"]);
  runGit(cron, ["commit", "-m", "valid data commit"]);
  const remoteBefore = getRemoteMasterHead(dev);

  const pushLog = resolve(root, "fail-closed-push.log");
  const script = `
git() {
  if [[ "$1" == "diff" && "$*" == *"--diff-filter=D origin/master HEAD"* ]]; then
    printf 'simulated tree diff error\\n' >&2
    return 128
  fi
  if [[ "$1" == "push" ]]; then
    printf 'push called\\n' >> "${pushLog}"
  fi
  command git "$@"
}
export -f git
CRON_GIT_PUSH=true bash scripts/cron-runner.sh sync-git
`;

  const res = spawnSync("bash", ["-c", script], {
    cwd: cron,
    encoding: "utf8",
    env: cleanGitEnv(),
  });

  assert.equal(res.status, 1, `expected exit 1 on fail-closed tree check, got ${res.status}`);
  assert.equal(existsSync(pushLog), false, "must not invoke git push when tree check fails");
  assert.equal(
    runGit(dev, ["ls-remote", "origin", "refs/heads/master"]).split(/\s+/)[0],
    remoteBefore
  );
});

test("runner aborts auto before scheduler when model preflight fails and supports backfill", async (t) => {
  const { path } = await createTemporaryWorkspace("astro-lineage-runner-preflight-", t);
  await mkdir(resolve(path, "scripts"));
  await copyFile(runner, resolve(path, "scripts/cron-runner.sh"));

  const preflightLog = resolve(path, "preflight.log");
  const failScript = `
node() {
  printf 'node %s\\n' "$*" >> "${preflightLog}"
  if [[ "$*" == "scripts/deploy-doctor.mjs --models-only --scope=pipeline" ]]; then return 1; fi
  return 0
}
export -f node
IOA_API_KEY=test-key bash scripts/cron-runner.sh auto
`;
  const failRes = spawnSync("bash", ["-c", failScript], {
    cwd: path,
    encoding: "utf8",
    env: cleanGitEnv(),
  });
  assert.equal(failRes.status, 1);
  const failCalls = (await readFile(preflightLog, "utf8")).trim().split("\n");
  assert.deepEqual(failCalls, ["node scripts/deploy-doctor.mjs --models-only --scope=pipeline"]);

  const backfillLog = resolve(path, "backfill.log");
  const backfillScript = `
node() { printf 'node %s\\n' "$*" >> "${backfillLog}"; }
npm() { printf 'npm %s\\n' "$*" >> "${backfillLog}"; }
systemctl() { printf 'systemctl %s\\n' "$*" >> "${backfillLog}"; }
git() { return 0; }
export -f node npm systemctl git
IOA_API_KEY=test-key bash scripts/cron-runner.sh backfill --dates=2026-12-09,2026-12-10
`;
  const backfillRes = spawnSync("bash", ["-c", backfillScript], {
    cwd: path,
    encoding: "utf8",
    env: cleanGitEnv(),
  });
  assert.equal(backfillRes.status, 0, backfillRes.stderr);
  const backfillCalls = (await readFile(backfillLog, "utf8")).trim().split("\n");
  assert.ok(
    backfillCalls.includes("node scripts/deploy-doctor.mjs --models-only --scope=pipeline")
  );
  assert.ok(
    backfillCalls.includes(
      "node scripts/arxiv-ai-analyzer.mjs --limit=0 --dates=2026-12-09,2026-12-10"
    )
  );
  assert.ok(backfillCalls.includes("node scripts/arxiv-archive.mjs"));
  assert.ok(backfillCalls.includes("node scripts/arxiv-weekly-summary.mjs --cascade"));
});
