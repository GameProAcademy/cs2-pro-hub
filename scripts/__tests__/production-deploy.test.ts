import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  FORBIDDEN_VARS,
  PRODUCTION_ENTRY,
  main,
  patchProductionConfig,
  productionCheck,
} from "../cloudflare/production-deploy.mjs";

const REF = "wnrqnkvuclvtfdkuuabs";
const base = { main: "index.mjs", name: "x", vars: { A: "1" }, assets: { directory: "../public" } };

function project(bundleText: string, cfg: Record<string, unknown> = base) {
  const root = mkdtempSync(join(tmpdir(), "prd-"));
  mkdirSync(join(root, ".output/server"), { recursive: true });
  mkdirSync(join(root, ".output/public"), { recursive: true });
  writeFileSync(join(root, ".output/server/wrangler.json"), JSON.stringify(cfg));
  writeFileSync(join(root, ".output/server/index.mjs"), "export default {}");
  writeFileSync(join(root, ".output/public/app.js"), bundleText);
  return root;
}

describe("W7 — production deploy", () => {
  it("patches: custom domains, no workers.dev, production buckets, keep_vars, minimum logs", () => {
    const out = patchProductionConfig(base);
    expect(out.name).toBe("cs2pro-web");
    expect(out.main).toBe(PRODUCTION_ENTRY);
    expect(out.workers_dev).toBe(false);
    expect(out.preview_urls).toBe(false);
    expect(out.keep_vars).toBe(true);
    // AI Coach order: Claude first, OpenRouter as the only fallback, OpenAI off; never a key here.
    expect(out.vars).toEqual({
      A: "1",
      AI_PRIMARY_PROVIDER: "anthropic",
      AI_FALLBACK_PROVIDERS: "openrouter",
      AI_OPENAI_ENABLED: "false",
    });
    expect(out.placement).toEqual({ region: "aws:us-east-1" }); // next to the database
    expect(out.routes).toEqual([
      { pattern: "gamepro.network", custom_domain: true },
      { pattern: "www.gamepro.network", custom_domain: true },
    ]);
    expect(out.r2_buckets.map((b: { bucket_name: string }) => b.bucket_name)).toEqual([
      "cs2pro-demos",
      "cs2pro-media",
      "cs2pro-raw-evidence",
    ]);
    expect(JSON.stringify(out)).not.toMatch(/-staging/);
    expect(out.observability.logs.invocation_logs).toBe(false);
    expect(out.observability.redact_query_string).toBe(true);
  });

  it("refuses the staging gate entry and staging variables", () => {
    expect(() => patchProductionConfig({ ...base, main: "staging-gate-entry.mjs" })).toThrow(
      "WRANGLER_MAIN_UNEXPECTED",
    );
    for (const v of FORBIDDEN_VARS)
      expect(() => patchProductionConfig({ ...base, vars: { [v]: "on" } })).toThrow(
        "STAGING_VAR_IN_PRODUCTION",
      );
  });

  it("refuses without the production target, and a bundle pointing at Lovable", () => {
    const run = vi.fn();
    expect(() =>
      main(
        project(`x ${REF}.supabase.co`),
        { CS2PRO_DEPLOY_TARGET: "staging", CS2PRO_EXPECT_SUPABASE_REF: REF },
        run,
      ),
    ).toThrow("CS2PRO_DEPLOY_TARGET_NOT_PRODUCTION");
    expect(() =>
      main(
        project(`x ${REF}.supabase.co gafvvcsnotcczgktourw`),
        { CS2PRO_DEPLOY_TARGET: "production", CS2PRO_EXPECT_SUPABASE_REF: REF },
        run,
      ),
    ).toThrow("BUNDLE_REFERENCES_LOVABLE_PRODUCTION");
    expect(run).not.toHaveBeenCalled();
  });

  it("deploys with wrangler when every check holds", () => {
    const run = vi.fn();
    main(
      project(`x ${REF}.supabase.co`),
      { CS2PRO_DEPLOY_TARGET: "production", CS2PRO_EXPECT_SUPABASE_REF: REF },
      run,
    );
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]?.[1]).toEqual(expect.arrayContaining(["deploy"]));
  });

  it("installs the production entry, which publishes the R2 bindings before the app runs", async () => {
    const root = project(`x ${REF}.supabase.co`);
    main(root, { CS2PRO_DEPLOY_TARGET: "production", CS2PRO_EXPECT_SUPABASE_REF: REF }, vi.fn());
    const server = join(root, ".output/server");
    const cfg = JSON.parse(readFileSync(join(server, "wrangler.json"), "utf8")) as { main: string };
    expect(cfg.main).toBe("production-entry.mjs");
    expect(existsSync(join(server, "production-entry.mjs"))).toBe(true);
    expect(readFileSync(join(server, "production-entry.mjs"), "utf8")).toContain(
      'from "./index.mjs"',
    );
    const { createProductionWorker } = await import("../cloudflare/production-worker.mjs");
    const seen: unknown[] = [];
    const app = {
      fetch: async () => {
        seen.push((globalThis as Record<string, unknown>)["__CS2PRO_BINDINGS__"]);
        return new Response("ok");
      },
    };
    const env = { DEMOS: {}, MEDIA: {}, EVIDENCE: {} };
    const res = await createProductionWorker(app).fetch(
      new Request("https://gamepro.network/"),
      env,
      {},
    );
    expect(await res.text()).toBe("ok");
    expect(seen[0]).toBe(env);
  });

  it("the registry key matches the one the app reads", async () => {
    const { BINDINGS_REGISTRY_KEY } = await import("../cloudflare/production-worker.mjs");
    const appKey = readFileSync("src/lib/storage/bindings.server.ts", "utf8").match(
      /BINDINGS_REGISTRY_KEY = "([^"]+)"/,
    )?.[1];
    expect(BINDINGS_REGISTRY_KEY).toBe(appKey);
  });

  it("live check: healthy production passes; gate, missing HSTS or open cron fail", async () => {
    const ok = (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/public/pipeline-cron"))
        return Promise.resolve(new Response("", { status: 401 }));
      return Promise.resolve(
        new Response("<html><body>CS2 PRO</body></html>", {
          status: 200,
          headers: { "strict-transport-security": "max-age=63072000" },
        }),
      );
    };
    expect(await productionCheck(ok as typeof fetch)).toEqual([]);
    const followed: RequestInit[] = [];
    const redirecting = (url: string, init?: RequestInit) => {
      if (init) followed.push(init);
      return ok(url, init);
    };
    expect(await productionCheck(redirecting as typeof fetch)).toEqual([]);
    expect(followed[0]?.redirect).toBe("follow");
    const gate = () => Promise.resolve(new Response("not found", { status: 404 }));
    expect((await productionCheck(gate as typeof fetch)).length).toBeGreaterThan(0);
    const open = (url: string) =>
      url.endsWith("/api/public/pipeline-cron")
        ? Promise.resolve(new Response("{}", { status: 200 }))
        : ok(url);
    expect(await productionCheck(open as typeof fetch)).toContain(
      "POST /api/public/pipeline-cron (no auth) -> 200",
    );
  });
});
