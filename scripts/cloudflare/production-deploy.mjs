#!/usr/bin/env node
/**
 * Deploy of CS2 PRO PRODUCTION to the Cloudflare Worker `cs2pro-web` on gamepro.network (W7 cutover).
 * Run by Workers Builds as the deploy command, after `bun run build`.
 *
 * Refuses to deploy unless ALL of these hold (each one is a test in
 * scripts/__tests__/production-deploy.test.ts):
 *  1. CS2PRO_DEPLOY_TARGET=production in the build environment;
 *  2. the browser bundle talks to the official Supabase project (CS2PRO_EXPECT_SUPABASE_REF) and
 *     contains no reference to the retired Lovable project (gafvvcsnotcczgktourw);
 *  3. the nitro output has a wrangler.json with index.mjs as entry (no staging gate); the
 *     production entry (production-entry.mjs) is installed and becomes `main`, so the app sees
 *     the R2 buckets;
 *  4. the config carries no staging variable (STAGING_GATE, STAGING_ACCESS_TOKEN_SHA256).
 * Then it patches that wrangler.json: name cs2pro-web, custom domains gamepro.network and
 * www.gamepro.network, workers.dev and preview URLs off, keep_vars (dashboard vars and secrets
 * survive), production R2 buckets only, minimum observability. After the deploy it checks the
 * live domain and, if the check fails, rolls back to the previous version and fails the build.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { checkSupabaseTarget, clientFiles, findConfig } from "./staging-deploy.mjs";

export const WORKER_NAME = "cs2pro-web";
export const PRODUCTION_HOSTS = ["gamepro.network", "www.gamepro.network"];
export const PRODUCTION_R2_BUCKETS = [
  { binding: "DEMOS", bucket_name: "cs2pro-demos" },
  { binding: "MEDIA", bucket_name: "cs2pro-media" },
  { binding: "EVIDENCE", bucket_name: "cs2pro-raw-evidence" },
];
/**
 * AI Coach provider order (owner decision 2026-12-21): Anthropic → OpenRouter → controlled error.
 * Versioned here so a deploy always restores it; the keys stay Worker secrets. OpenAI is off.
 */
export const AI_VARS = {
  AI_PRIMARY_PROVIDER: "anthropic",
  AI_FALLBACK_PROVIDERS: "openrouter",
  AI_OPENAI_ENABLED: "false",
};
/**
 * Runs the Worker next to the database (Supabase cs2pro, us-east-1). By default it runs next to
 * the player, so from Brazil each query crossed the continent. The gain on the AI Coach was small
 * (data reading 9-11 s -> 7.9-8.8 s, 2026-12-22): most of that time was the per-row ownership check in
 * RLS, fixed on 2026-12-24, see docs/database/rls-owned-matches/. Static assets are still served near the player.
 */
export const PLACEMENT = { region: "aws:us-east-1" };
export const FORBIDDEN_VARS = ["STAGING_GATE", "STAGING_ACCESS_TOKEN_SHA256"];
/** Production entry that publishes the R2 bindings for the app (see production-entry.mjs). */
export const PRODUCTION_ENTRY = "production-entry.mjs";
export const PRODUCTION_WORKER_MODULE = "production-worker.mjs";
const HERE = dirname(fileURLToPath(import.meta.url));

/** Installs the production entry next to nitro's index.mjs. */
export function installProductionEntry(serverDir, sourceDir = HERE) {
  if (!existsSync(join(serverDir, "index.mjs"))) throw new Error("NITRO_ENTRY_MISSING");
  copyFileSync(
    join(sourceDir, PRODUCTION_WORKER_MODULE),
    join(serverDir, PRODUCTION_WORKER_MODULE),
  );
  copyFileSync(join(sourceDir, PRODUCTION_ENTRY), join(serverDir, PRODUCTION_ENTRY));
}

export function patchProductionConfig(cfg) {
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg))
    throw new Error("WRANGLER_CONFIG_INVALID");
  if (cfg.main !== "index.mjs") throw new Error("WRANGLER_MAIN_UNEXPECTED");
  for (const name of FORBIDDEN_VARS)
    if (cfg.vars && Object.prototype.hasOwnProperty.call(cfg.vars, name))
      throw new Error(`STAGING_VAR_IN_PRODUCTION ${name}`);
  const out = { ...cfg };
  // The entry wraps nitro's index.mjs and publishes the R2 bindings for the app.
  out.main = PRODUCTION_ENTRY;
  out.name = WORKER_NAME;
  out.workers_dev = false;
  out.preview_urls = false;
  out.keep_vars = true;
  delete out.route;
  delete out.env;
  out.routes = PRODUCTION_HOSTS.map((pattern) => ({ pattern, custom_domain: true }));
  out.vars = { ...(cfg.vars ?? {}), ...AI_VARS };
  // Workers Logs, minimum config approved by the owner (16/12/2026).
  out.observability = {
    enabled: true,
    head_sampling_rate: 1,
    redact_query_string: true,
    logs: { enabled: true, invocation_logs: false, head_sampling_rate: 1 },
    traces: { enabled: false },
  };
  out.placement = { ...PLACEMENT };
  delete out.logpush;
  delete out.tail_consumers;
  out.r2_buckets = PRODUCTION_R2_BUCKETS.map((b) => ({ ...b }));
  return out;
}

/** Live checks on the production domain. Returns the list of failures (empty = healthy). */
export async function productionCheck(fetchImpl = fetch) {
  const failures = [];
  // The app redirects "/" (locale/login), so follow redirects and judge the final page.
  const home = await fetchImpl("https://gamepro.network/", { redirect: "follow" });
  const body = await home.text();
  if (home.status !== 200) failures.push(`GET / (final) -> ${home.status}`);
  if (!/<html/i.test(body)) failures.push("GET / -> not html");
  if (/__staging|staging access/i.test(body)) failures.push("GET / -> staging gate answered");
  if (!home.headers.get("strict-transport-security")) failures.push("GET / -> no HSTS");
  const cron = await fetchImpl("https://gamepro.network/api/public/pipeline-cron", {
    method: "POST",
    redirect: "manual",
  });
  if (cron.status !== 401)
    failures.push(`POST /api/public/pipeline-cron (no auth) -> ${cron.status}`);
  const www = await fetchImpl("https://www.gamepro.network/", { redirect: "manual" });
  if (![200, 301, 302, 307, 308].includes(www.status)) failures.push(`GET www -> ${www.status}`);
  return failures;
}

export function main(root = process.cwd(), env = process.env, run = execFileSync) {
  if (env.CS2PRO_DEPLOY_TARGET !== "production")
    throw new Error("CS2PRO_DEPLOY_TARGET_NOT_PRODUCTION");
  const configPath = findConfig(root);
  if (!configPath) throw new Error("WRANGLER_CONFIG_NOT_FOUND");
  const cfg = JSON.parse(readFileSync(configPath, "utf8"));
  const serverDir = resolve(configPath, "..");
  const publicDirs = [resolve(root, ".output/public"), resolve(root, "dist/client")];
  const hits = checkSupabaseTarget(
    clientFiles([...publicDirs, serverDir]),
    env.CS2PRO_EXPECT_SUPABASE_REF,
  );
  const patched = patchProductionConfig(cfg);
  installProductionEntry(serverDir);
  writeFileSync(configPath, JSON.stringify(patched, null, 2));
  console.log(
    JSON.stringify({
      event: "production_deploy_config",
      main: patched.main,
      routes: patched.routes,
      r2: patched.r2_buckets.map((b) => b.bucket_name),
      vars: Object.keys(patched.vars),
      supabase_refs_in_bundle: hits,
    }),
  );
  run("npx", ["--yes", "wrangler@4", "deploy", "--config", configPath], { stdio: "inherit" });
  return configPath;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  let configPath;
  try {
    configPath = main();
  } catch (e) {
    console.error(`[production-deploy] refused: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 10000));
  const failures = await productionCheck().catch((e) => [`check error ${String(e)}`]);
  if (failures.length) {
    console.error(`[production-deploy] live check failed: ${failures.join("; ")}`);
    try {
      execFileSync(
        "npx",
        [
          "--yes",
          "wrangler@4",
          "rollback",
          "--config",
          configPath,
          "--message",
          "auto-rollback: live check failed",
          "-y",
        ],
        { stdio: "inherit" },
      );
      console.error("[production-deploy] rolled back to the previous version");
    } catch (e) {
      console.error(`[production-deploy] ROLLBACK FAILED: ${String(e)}`);
    }
    process.exit(1);
  }
  console.log(JSON.stringify({ event: "production_live_check_ok" }));
}
