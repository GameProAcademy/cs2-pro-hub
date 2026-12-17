import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import * as tsGate from "@/lib/stagingGate";
// @ts-expect-error -- plain ESM module without type declarations
import * as jsGate from "../cloudflare/staging-gate.mjs";

const TOKEN = "t".repeat(40) + "-staging";
const HASH = createHash("sha256").update(TOKEN).digest("hex");
const ON = { STAGING_GATE: "on", STAGING_ACCESS_TOKEN_SHA256: HASH, OTHER: "x" };
const BASE = "https://cs2pro-web.site-x.workers.dev";

function fakeApp() {
  const calls: Array<{ url: string; env: unknown; ctx: unknown }> = [];
  return {
    calls,
    app: {
      async fetch(request: Request, env: unknown, ctx: unknown) {
        calls.push({ url: request.url, env, ctx });
        return new Response("<html><script>app</script></html>", { status: 200 });
      },
    },
  };
}

const PATHS = [
  "/",
  "/login",
  "/admin",
  "/upload",
  "/api/public/pipeline-cron",
  "/_serverFn/abc",
  "/robots.txt",
  "/favicon.ico",
  "/assets/app-1234.js",
  "/__stagingX",
];

describe("outer Worker entry (wraps nitro)", () => {
  it("A: without proof the app is NEVER called, for pages, API and static files", async () => {
    const { app, calls } = fakeApp();
    const worker = jsGate.createGatedWorker(app);
    for (const p of PATHS) {
      for (const method of ["GET", "POST", "PUT", "DELETE", "HEAD", "OPTIONS"]) {
        const res = await worker.fetch(new Request(BASE + p, { method }), ON, {});
        expect(res.status, `${method} ${p}`).toBe(404);
      }
    }
    expect(calls).toHaveLength(0);
  });
  it("B: gate missing on the staging Worker -> 503 and the app is not called", async () => {
    const { app, calls } = fakeApp();
    const worker = jsGate.createGatedWorker(app);
    for (const env of [{}, undefined, { STAGING_GATE: "" }]) {
      expect((await worker.fetch(new Request(BASE + "/"), env, {})).status).toBe(503);
    }
    expect((await worker.fetch(new Request(BASE + "/"), { STAGING_GATE: "on" }, {})).status).toBe(
      503,
    );
    expect(calls).toHaveLength(0);
  });
  it("C: with proof the app receives the request, the real env and ctx; response is noindex", async () => {
    const { app, calls } = fakeApp();
    const worker = jsGate.createGatedWorker(app);
    const ctx = { waitUntil() {} };
    const res = await worker.fetch(
      new Request(BASE + "/login", { headers: { "x-staging-access": TOKEN } }),
      ON,
      ctx,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.env).toBe(ON);
    expect(calls[0]!.ctx).toBe(ctx);
    expect((globalThis as Record<string, unknown>)["__CS2PRO_BINDINGS__"]).toBe(ON);
  });
  it("D: cookie from the unlock form opens the app; the form itself never reaches the app", async () => {
    const { app, calls } = fakeApp();
    const worker = jsGate.createGatedWorker(app);
    expect((await worker.fetch(new Request(BASE + "/__staging"), ON, {})).status).toBe(200);
    const unlock = await worker.fetch(
      new Request(BASE + "/__staging", {
        method: "POST",
        body: new URLSearchParams({ token: TOKEN }),
      }),
      ON,
      {},
    );
    expect(unlock.status).toBe(303);
    const cookie = (unlock.headers.get("set-cookie") ?? "").split(";")[0]!;
    expect(calls).toHaveLength(0);
    expect(
      (await worker.fetch(new Request(BASE + "/upload", { headers: { cookie } }), ON, {})).status,
    ).toBe(200);
    expect(calls).toHaveLength(1);
  });
  it("E: an exception inside the gate fails closed (503)", async () => {
    const { app, calls } = fakeApp();
    const worker = jsGate.createGatedWorker(app);
    const evil = {
      get STAGING_GATE() {
        throw new Error("boom");
      },
    };
    expect((await worker.fetch(new Request(BASE + "/"), evil, {})).status).toBe(503);
    expect(calls).toHaveLength(0);
  });
});

describe("parity: Worker gate (JS) === app gate (src/lib/stagingGate.ts)", () => {
  const envs = [
    ON,
    {},
    { STAGING_GATE: "on" },
    { STAGING_GATE: "off", STAGING_ACCESS_TOKEN_SHA256: HASH },
    { STAGING_GATE: "on", STAGING_ACCESS_TOKEN_SHA256: `${"a".repeat(64)},${HASH}` },
    { STAGING_GATE: "on", STAGING_ACCESS_TOKEN_SHA256: `${HASH},zz` },
  ];
  const cases: Array<[string, RequestInit]> = [
    ["/", {}],
    ["/admin", { method: "POST" }],
    ["/", { headers: { "x-staging-access": TOKEN } }],
    ["/", { headers: { "x-staging-access": TOKEN + "x" } }],
    ["/", { headers: { cookie: `__Host-gp_staging=${encodeURIComponent(TOKEN)}` } }],
    ["/?token=" + TOKEN, {}],
    ["/__staging", {}],
    ["/__staging", { method: "PUT" }],
  ];
  it("F: same decision kind and status for every env × request", async () => {
    for (const env of envs) {
      for (const [path, init] of cases) {
        const a = await tsGate.evaluateStagingGate(new Request(BASE + path, init), env);
        const b = await jsGate.evaluateStagingGate(new Request(BASE + path, init), env);
        expect(b.kind, `${JSON.stringify(env)} ${path}`).toBe(a.kind);
        if (a.kind === "respond" && b.kind === "respond") {
          expect(b.response.status).toBe(a.response.status);
          expect(await b.response.text()).toBe(await a.response.text());
        }
      }
    }
  });
});
