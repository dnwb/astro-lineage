#!/usr/bin/env node
import { existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Determine whether Husky hook installation should be skipped in the current worktree.
 * Cron worktrees must not install or mutate shared git core.hooksPath.
 */
export function shouldSkipHookInstall({ cwd = process.cwd(), env = process.env } = {}) {
  if (env.HUSKY === "0") {
    return { skip: true, reason: "HUSKY=0" };
  }
  if (env.ASTRO_LINEAGE_CRON_WORKTREE === "1" || env.ASTRO_LINEAGE_CRON_WORKTREE === "true") {
    return { skip: true, reason: "ASTRO_LINEAGE_CRON_WORKTREE" };
  }
  const resolvedCwd = resolve(cwd);
  if (existsSync(join(resolvedCwd, ".cron-worktree"))) {
    return { skip: true, reason: ".cron-worktree" };
  }
  if (existsSync(join(resolvedCwd, ".cache", "cron-worktree"))) {
    return { skip: true, reason: ".cache/cron-worktree" };
  }
  if (basename(resolvedCwd).endsWith("-cron")) {
    return { skip: true, reason: "cron-worktree-path" };
  }
  return { skip: false, reason: null };
}

/**
 * Install Husky hooks for development worktrees while isolating cron worktrees.
 */
export async function prepareHooks({
  cwd = process.cwd(),
  env = process.env,
  installer = null,
} = {}) {
  const decision = shouldSkipHookInstall({ cwd, env });
  if (decision.skip) {
    return { skipped: true, installed: false, reason: decision.reason };
  }

  if (installer) {
    await installer({ cwd, env });
    return { skipped: false, installed: true, reason: null };
  }

  try {
    const { default: husky } = await import("husky");
    const output = husky();
    if (output) process.stdout.write(output);
    return { skipped: false, installed: true, reason: null };
  } catch (error) {
    if (error?.code === "ERR_MODULE_NOT_FOUND") {
      return { skipped: true, installed: false, reason: "husky-not-installed" };
    }
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const result = await prepareHooks();
  if (result.skipped) {
    console.log(`[prepare-hooks] Skipped hook installation (${result.reason}).`);
  }
}
