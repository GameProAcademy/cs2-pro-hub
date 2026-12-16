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
import {
  copyFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const WORKER_NAME = "cs2pro-web";
export const LOVABLE_PROD_REF = "gafvvcsnotcczgktourw";
export const CONFIG_CANDIDATES = [".output/server/wrangler.json", "dist/server/wrangler.json"];
export const GATE_ENTRY = "staging-gate-entry.mjs";
export const STAGING_R2_BUCKETS = [
  { binding: "DEMOS", bucket_name: "cs2pro-demos-staging" },
  { binding: "MEDIA", bucket_name: "cs2pro-media-staging" },
  { binding: "EVIDENCE", bucket_name: "cs2pro-raw-evidence-staging" },
];
export const GATE_MODULE = "staging-gate.mjs";
const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Paths that must answer 404 to a request WITHOUT the staging proof right after the deploy
 * (pages, admin, API, server functions, static files). /__staging must serve only the form.
 */
export const SELF_CHECK_PATHS = [
  "/",
  "/login",
  "/register",
  "/upload",
  "/admin",
  "/api/public/pipeline-cron",
  "/api/public/storage-transfer-r2",
  "/_serverFn/x",
  "/robots.txt",
  "/favicon.ico",
];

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
  if (cfg.main !== "index.mjs") throw new Error("WRANGLER_MAIN_UNEXPECTED");
  const out = { ...cfg };
  // The gate wraps nitro: our entry imports ./index.mjs and becomes the Worker main.
  out.main = GATE_ENTRY;
  out.name = WORKER_NAME;
  out.workers_dev = true;
  out.preview_urls = false;
  out.keep_vars = true;
  delete out.routes;
  delete out.route;
  delete out.env;
  out.vars = { ...(cfg.vars ?? {}), STAGING_GATE: "on" };
  // Workers Logs, minimum config approved by the owner (16/12/2026): console logs and exceptions
  // only; no invocation logs (no URLs/headers), query strings redacted, no traces, no Logpush.
  out.observability = {
    enabled: true,
    head_sampling_rate: 1,
    redact_query_string: true,
    logs: { enabled: true, invocation_logs: false, head_sampling_rate: 1 },
    traces: { enabled: false },
  };
  delete out.logpush;
  // W3: staging buckets only (production buckets are bound by the production deploy at the cutover).
  out.r2_buckets = STAGING_R2_BUCKETS.map((b) => ({ ...b }));
  delete out.tail_consumers;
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

/** Installs the gate entry next to nitro's index.mjs. */
export function installGate(serverDir, sourceDir = HERE) {
  if (!existsSync(join(serverDir, "index.mjs"))) throw new Error("NITRO_ENTRY_MISSING");
  copyFileSync(join(sourceDir, GATE_MODULE), join(serverDir, GATE_MODULE));
  copyFileSync(join(sourceDir, GATE_ENTRY), join(serverDir, GATE_ENTRY));
}

/**
 * Cloudflare's managed robots.txt replaces the body of the gate's 404 for GET /robots.txt with its own
 * "content signals" text (observed 16/12/2026). Accepted only when the response still carries the gate's own
 * CSP and none of the app's robots.txt.
 */
export async function isManagedRobotsOverGate(res) {
  if (res.status !== 200) return false;
  const csp = res.headers.get("content-security-policy") ?? "";
  if (!csp.startsWith("default-src 'none'")) return false;
  const body = await res.text();
  return /content.signal/i.test(body) && !/googlebot/i.test(body);
}

/**
 * After the deploy: every SELF_CHECK_PATHS request without proof must be 404 and /__staging must
 * be the bare form (200, no <script>). On any failure the workers.dev route is switched off
 * through the API token Workers Builds provides, and the deploy fails.
 */
export async function selfCheck(
  env,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
) {
  const account = env.CLOUDFLARE_ACCOUNT_ID;
  const token = env.CLOUDFLARE_API_TOKEN;
  if (!account || !token) throw new Error("SELF_CHECK_NO_API_CREDENTIALS");
  const api = `https://api.cloudflare.com/client/v4/accounts/${account}`;
  const auth = { authorization: `Bearer ${token}` };
  const sub = await (await fetchImpl(`${api}/workers/subdomain`, { headers: auth })).json();
  const host = sub?.result?.subdomain;
  if (!host) throw new Error("SELF_CHECK_NO_SUBDOMAIN");
  const base = `https://${WORKER_NAME}.${host}.workers.dev`;
  const failures = [];
  await sleep(8000);
  for (const path of SELF_CHECK_PATHS) {
    for (const method of ["GET", "POST"]) {
      const res = await fetchImpl(base + path, { method, redirect: "manual" });
      if (res.status === 404) continue;
      if (method === "GET" && path === "/robots.txt" && (await isManagedRobotsOverGate(res)))
        continue;
      failures.push(`${method} ${path} -> ${res.status}`);
    }
  }
  const form = await fetchImpl(`${base}/__staging`, { redirect: "manual" });
  const formBody = await form.text();
  if (form.status !== 200 || /<script/i.test(formBody))
    failures.push(`GET /__staging -> ${form.status}`);
  if (failures.length) {
    await fetchImpl(`${api}/workers/scripts/${WORKER_NAME}/subdomain`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ enabled: false, previews_enabled: false }),
    });
    throw new Error(`SELF_CHECK_FAILED_WORKERS_DEV_DISABLED ${failures.join("; ")}`);
  }
  console.log(
    JSON.stringify({ event: "staging_self_check_ok", checked: SELF_CHECK_PATHS.length * 2 + 1 }),
  );
}

export function main(root = process.cwd(), env = process.env, run = execFileSync) {
  if (env.CS2PRO_DEPLOY_TARGET !== "staging") throw new Error("CS2PRO_DEPLOY_TARGET_NOT_STAGING");
  // The post-deploy self check needs the build token; refuse BEFORE deploying if it is not there.
  if (!env.CLOUDFLARE_ACCOUNT_ID || !env.CLOUDFLARE_API_TOKEN)
    throw new Error("SELF_CHECK_NO_API_CREDENTIALS");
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
  installGate(serverDir);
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
    await selfCheck(process.env);
  } catch (e) {
    console.error(`[staging-deploy] refused: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
