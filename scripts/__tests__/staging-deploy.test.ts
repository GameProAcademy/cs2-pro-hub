import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// @ts-expect-error -- plain ESM deploy script without type declarations
import {
  checkSupabaseTarget,
  clientFiles,
  main,
  patchConfig,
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
const env = { CS2PRO_DEPLOY_TARGET: "staging", CS2PRO_EXPECT_SUPABASE_REF: STAGING };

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
      vars: { STAGING_GATE: "on" },
      assets: { run_worker_first: true },
    });
  });
  it("I: no wrangler.json -> refused", () => {
    const root = mkdtempSync(join(tmpdir(), "stg-"));
    expect(() => main(root, env, () => undefined)).toThrow("WRANGLER_CONFIG_NOT_FOUND");
  });
});
