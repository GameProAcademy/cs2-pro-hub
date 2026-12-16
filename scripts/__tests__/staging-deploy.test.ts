import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// @ts-expect-error -- plain ESM deploy script without type declarations
import {
  checkSupabaseTarget,
  clientFiles,
  main,
  patchConfig,
  selfCheck,
  SELF_CHECK_PATHS,
} from "../cloudflare/staging-deploy.mjs";

const STAGING = "wnrqnkvuclvtfdkuuabs";
const BASE = {
  main: "index.mjs",
  compatibility_date: "2026-12-01",
  assets: { directory: "../public", binding: "ASSETS" },
};

function fixture(bundle: string, cfg: object = BASE) {
  const root = mkdtempSync(join(tmpdir(), "stg-"));
  mkdirSync(join(root, ".output/server"), { recursive: true });
  mkdirSync(join(root, ".output/public/assets"), { recursive: true });
  writeFileSync(join(root, ".output/server/wrangler.json"), JSON.stringify(cfg));
  writeFileSync(join(root, ".output/server/index.mjs"), "export default {}");
  writeFileSync(join(root, ".output/public/assets/app.js"), bundle);
  return root;
}
const env = {
  CS2PRO_DEPLOY_TARGET: "staging",
  CS2PRO_EXPECT_SUPABASE_REF: STAGING,
  CLOUDFLARE_ACCOUNT_ID: "acc",
  CLOUDFLARE_API_TOKEN: "tok",
};

describe("staging deploy — config patch", () => {
  it("A: forces name, gate var, run_worker_first, keep_vars, workers.dev, no routes", () => {
    const p = patchConfig({
      ...BASE,
      name: "x",
      routes: [{ pattern: "gamepro.network/*" }],
      vars: { A: "1" },
    });
    expect(p).toMatchObject({
      name: "cs2pro-web",
      workers_dev: true,
      preview_urls: false,
      keep_vars: true,
      vars: { A: "1", STAGING_GATE: "on" },
      assets: { directory: "../public", binding: "ASSETS", run_worker_first: true },
    });
    expect(p.routes).toBeUndefined();
    expect(p.main).toBe("staging-gate-entry.mjs");
    expect(p.observability).toEqual({
      enabled: true,
      head_sampling_rate: 1,
      redact_query_string: true,
      logs: { enabled: true, invocation_logs: false, head_sampling_rate: 1 },
      traces: { enabled: false },
    });
    expect(p.logpush).toBeUndefined();
    expect(p.r2_buckets).toEqual([
      { binding: "DEMOS", bucket_name: "cs2pro-demos-staging" },
      { binding: "MEDIA", bucket_name: "cs2pro-media-staging" },
      { binding: "EVIDENCE", bucket_name: "cs2pro-raw-evidence-staging" },
    ]);
    for (const b of p.r2_buckets) expect(b.bucket_name).toMatch(/-staging$/);
    expect(p.tail_consumers).toBeUndefined();
  });
  it("J: an unexpected nitro main is refused (the wrapper must wrap index.mjs)", () => {
    expect(() => patchConfig({ ...BASE, main: "other.mjs" })).toThrow("WRANGLER_MAIN_UNEXPECTED");
  });
  it("B: a config without a module entry is refused", () => {
    expect(() => patchConfig({})).toThrow("WRANGLER_MAIN_MISSING");
    expect(() => patchConfig(null)).toThrow("WRANGLER_CONFIG_INVALID");
  });
});

describe("staging deploy — Supabase target guard", () => {
  it("C: refuses a bundle that references the Lovable production project", () => {
    const root = fixture(
      `x="https://${STAGING}.supabase.co";y="https://gafvvcsnotcczgktourw.supabase.co"`,
    );
    expect(() => checkSupabaseTarget(clientFiles([join(root, ".output")]), STAGING)).toThrow(
      "BUNDLE_REFERENCES_LOVABLE_PRODUCTION",
    );
  });
  it("D: refuses a bundle that does not reference the staging project", () => {
    const root = fixture(`x="https://example.supabase.co"`);
    expect(() => checkSupabaseTarget(clientFiles([join(root, ".output")]), STAGING)).toThrow(
      "BUNDLE_DOES_NOT_REFERENCE_STAGING_SUPABASE",
    );
  });
  it("E: refuses an invalid or production expected ref", () => {
    expect(() => checkSupabaseTarget([], "")).toThrow("EXPECTED_SUPABASE_REF_INVALID");
    expect(() => checkSupabaseTarget([], "gafvvcsnotcczgktourw")).toThrow(
      "EXPECTED_SUPABASE_REF_IS_LOVABLE_PRODUCTION",
    );
  });
});

describe("staging deploy — main", () => {
  it("F: without CS2PRO_DEPLOY_TARGET=staging nothing is deployed", () => {
    const root = fixture(`x="https://${STAGING}.supabase.co"`);
    let ran = false;
    expect(() =>
      main(root, { ...env, CS2PRO_DEPLOY_TARGET: "production" }, () => (ran = true)),
    ).toThrow("CS2PRO_DEPLOY_TARGET_NOT_STAGING");
    expect(() => main(root, {}, () => (ran = true))).toThrow("CS2PRO_DEPLOY_TARGET_NOT_STAGING");
    expect(ran).toBe(false);
  });
  it("G: a bad bundle stops before wrangler runs and leaves the config untouched", () => {
    const root = fixture(`x="https://gafvvcsnotcczgktourw.supabase.co"`);
    let ran = false;
    expect(() => main(root, env, () => (ran = true))).toThrow(
      "BUNDLE_REFERENCES_LOVABLE_PRODUCTION",
    );
    expect(ran).toBe(false);
    expect(
      JSON.parse(readFileSync(join(root, ".output/server/wrangler.json"), "utf8")).name,
    ).toBeUndefined();
  });
  it("H: the happy path patches the config and calls wrangler deploy with it", () => {
    const root = fixture(`x="https://${STAGING}.supabase.co"`);
    const calls: unknown[][] = [];
    main(root, env, (...a: unknown[]) => calls.push(a));
    expect(calls).toHaveLength(1);
    expect(calls[0]![0]).toBe("npx");
    expect(calls[0]![1]).toEqual([
      "--yes",
      "wrangler@4",
      "deploy",
      "--config",
      join(root, ".output/server/wrangler.json"),
    ]);
    const cfg = JSON.parse(readFileSync(join(root, ".output/server/wrangler.json"), "utf8"));
    expect(cfg).toMatchObject({
      name: "cs2pro-web",
      main: "staging-gate-entry.mjs",
      vars: { STAGING_GATE: "on" },
      assets: { run_worker_first: true },
    });
    const entry = readFileSync(join(root, ".output/server/staging-gate-entry.mjs"), "utf8");
    expect(entry).toContain('import app from "./index.mjs"');
    expect(existsSync(join(root, ".output/server/staging-gate.mjs"))).toBe(true);
  });
  it("I: no wrangler.json -> refused", () => {
    const root = mkdtempSync(join(tmpdir(), "stg-"));
    expect(() => main(root, env, () => undefined)).toThrow("WRANGLER_CONFIG_NOT_FOUND");
  });
});

describe("staging deploy — post-deploy self check", () => {
  const env = { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok" };
  function fakeFetch(statusFor: (url: string, method: string) => number) {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const f = async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      calls.push({ url, method, body: init.body as string | undefined });
      if (url.endsWith("/workers/subdomain"))
        return Response.json({ result: { subdomain: "site-x" } });
      if (url.endsWith("/workers/scripts/cs2pro-web/subdomain"))
        return Response.json({ success: true });
      if (url.endsWith("/__staging")) return new Response("<form method=post>", { status: 200 });
      return new Response("Not found.", { status: statusFor(url, method) });
    };
    return { f, calls };
  }
  const noSleep = async () => undefined;
  it("K: all paths 404 -> ok, nothing disabled", async () => {
    const { f, calls } = fakeFetch(() => 404);
    await selfCheck(env, f, noSleep);
    expect(calls.filter((c) => c.url.includes("cs2pro-web.site-x.workers.dev")).length).toBe(
      SELF_CHECK_PATHS.length * 2 + 1,
    );
    expect(calls.some((c) => c.url.endsWith("/scripts/cs2pro-web/subdomain"))).toBe(false);
  });
  it("L: one open path -> workers.dev disabled through the API and the deploy fails", async () => {
    const { f, calls } = fakeFetch((url) => (url.endsWith("/robots.txt") ? 200 : 404));
    await expect(selfCheck(env, f, noSleep)).rejects.toThrow(
      "SELF_CHECK_FAILED_WORKERS_DEV_DISABLED",
    );
    const disable = calls.find((c) => c.url.endsWith("/scripts/cs2pro-web/subdomain"));
    expect(disable?.method).toBe("POST");
    expect(JSON.parse(disable!.body!)).toEqual({ enabled: false, previews_enabled: false });
  });
  it("N: without the build token nothing is deployed (refused before wrangler)", () => {
    let ran = false;
    const noToken = {
      CS2PRO_DEPLOY_TARGET: "staging",
      CS2PRO_EXPECT_SUPABASE_REF: STAGING,
      CLOUDFLARE_ACCOUNT_ID: "acc",
    };
    expect(() => main(process.cwd(), noToken, () => (ran = true))).toThrow(
      "SELF_CHECK_NO_API_CREDENTIALS",
    );
    expect(ran).toBe(false);
  });
  it("O: GET /robots.txt replaced by Cloudflare's managed text over the gate 404 is accepted", async () => {
    const gateCsp = "default-src 'none'; style-src 'unsafe-inline'";
    const managed = "# content signals\nUser-agent: *\nContent-Signal: search=yes\n";
    const { f, calls } = fakeFetch(() => 404);
    const wrapped = async (url: string, init: RequestInit = {}) =>
      url.endsWith("/robots.txt") && (init.method ?? "GET") === "GET"
        ? new Response(managed, { status: 200, headers: { "content-security-policy": gateCsp } })
        : f(url, init);
    await selfCheck(env, wrapped, noSleep);
    expect(calls.some((c) => c.url.endsWith("/scripts/cs2pro-web/subdomain"))).toBe(false);
  });
  it("P: the app's own robots.txt (no gate CSP, or app content) is a failure", async () => {
    const appRobots = "User-agent: Googlebot\nAllow: /\n";
    for (const headers of [{}, { "content-security-policy": "default-src 'none'" }]) {
      const { f } = fakeFetch(() => 404);
      const wrapped = async (url: string, init: RequestInit = {}) =>
        url.endsWith("/robots.txt") && (init.method ?? "GET") === "GET"
          ? new Response(appRobots, { status: 200, headers })
          : f(url, init);
      await expect(selfCheck(env, wrapped, noSleep)).rejects.toThrow(
        "SELF_CHECK_FAILED_WORKERS_DEV_DISABLED",
      );
    }
  });
  it("M: without API credentials the check refuses", async () => {
    await expect(selfCheck({}, fakeFetch(() => 404).f, noSleep)).rejects.toThrow(
      "SELF_CHECK_NO_API_CREDENTIALS",
    );
  });
});
