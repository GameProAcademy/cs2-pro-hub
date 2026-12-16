#!/usr/bin/env node
/**
 * Deploy of the STAGING copy of CS2 PRO to the Cloudflare Worker `cs2pro-web` (infra migration W2).
 * Run by Workers Builds as the deploy command, after `bun run build`.
 *
 * Refuses to deploy unless ALL of these hold (each one is a test in
 * scripts/__tests__/staging-deploy.test.ts):
 *  1. CS2PRO_DEPLOY_TARGET=staging in the build environment (never on the Lovable publish path);
 *  2. the browser bundle talks to the staging Supabase project (CS2PRO_EXPECT_SUPABASE_REF) and
 *     contains no reference to the Lovable production project (gafvvcsnotcczgktourw);
 *  3. the nitro output has a wrangler.json with a module entry.
 * Then it patches that wrangler.json: name cs2pro-web, STAGING_GATE=on in vars (the gate never
 * depends on dashboard state), keep_vars (dashboard vars and secrets survive), workers.dev on,
 * preview URLs off, no routes, and assets.run_worker_first=true so even static files pass through
 * the staging gate in src/server.ts.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const WORKER_NAME = "cs2pro-web";
export const LOVABLE_PROD_REF = "gafvvcsnotcczgktourw";
export const CONFIG_CANDIDATES = [".output/server/wrangler.json", "dist/server/wrangler.json"];

export function findConfig(root) {
  for (const rel of CONFIG_CANDIDATES) {
    const p = resolve(root, rel);
    if (existsSync(p)) return p;
  }
  return null;
}

export function patchConfig(cfg) {
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg))
    throw new Error("WRANGLER_CONFIG_INVALID");
  if (typeof cfg.main !== "string" || !cfg.main) throw new Error("WRANGLER_MAIN_MISSING");
  const out = { ...cfg };
  out.name = WORKER_NAME;
  out.workers_dev = true;
  out.preview_urls = false;
  out.keep_vars = true;
  delete out.routes;
  delete out.route;
  delete out.env;
  out.vars = { ...(cfg.vars ?? {}), STAGING_GATE: "on" };
  if (out.assets && typeof out.assets === "object") {
    out.assets = { ...out.assets, run_worker_first: true };
  }
  return out;
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else yield p;
  }
}

/** Returns the client bundle files (js) under the given dirs. */
export function clientFiles(dirs) {
  const files = [];
  for (const d of dirs)
    if (existsSync(d)) for (const f of walk(d)) if (/\.(m?js)$/.test(f)) files.push(f);
  return files;
}

export function checkSupabaseTarget(files, expectedRef) {
  if (!/^[a-z]{20}$/.test(expectedRef ?? "")) throw new Error("EXPECTED_SUPABASE_REF_INVALID");
  if (expectedRef === LOVABLE_PROD_REF)
    throw new Error("EXPECTED_SUPABASE_REF_IS_LOVABLE_PRODUCTION");
  let expectedHits = 0;
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    if (text.includes(LOVABLE_PROD_REF))
      throw new Error(`BUNDLE_REFERENCES_LOVABLE_PRODUCTION ${f}`);
    if (text.includes(`${expectedRef}.supabase.co`)) expectedHits += 1;
  }
  if (expectedHits === 0) throw new Error("BUNDLE_DOES_NOT_REFERENCE_STAGING_SUPABASE");
  return expectedHits;
}

export function main(root = process.cwd(), env = process.env, run = execFileSync) {
  if (env.CS2PRO_DEPLOY_TARGET !== "staging") throw new Error("CS2PRO_DEPLOY_TARGET_NOT_STAGING");
  const configPath = findConfig(root);
  if (!configPath) throw new Error("WRANGLER_CONFIG_NOT_FOUND");
  const cfg = JSON.parse(readFileSync(configPath, "utf8"));
  const serverDir = resolve(configPath, "..");
  const publicDirs = [resolve(root, ".output/public"), resolve(root, "dist/client")];
  const hits = checkSupabaseTarget(
    clientFiles([...publicDirs, serverDir]),
    env.CS2PRO_EXPECT_SUPABASE_REF,
  );
  const patched = patchConfig(cfg);
  writeFileSync(configPath, JSON.stringify(patched, null, 2));
  console.log(
    JSON.stringify({
      event: "staging_deploy_config",
      config: configPath.replace(root, "."),
      main: patched.main,
      assets: patched.assets
        ? { directory: patched.assets.directory, run_worker_first: true }
        : null,
      compatibility_date: patched.compatibility_date,
      compatibility_flags: patched.compatibility_flags,
      vars: Object.keys(patched.vars),
      supabase_staging_refs_in_bundle: hits,
    }),
  );
  run("npx", ["--yes", "wrangler@4", "deploy", "--config", configPath], { stdio: "inherit" });
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  try {
    main();
  } catch (e) {
    console.error(`[staging-deploy] refused: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
