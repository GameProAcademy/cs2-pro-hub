import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  BROWSER_MAX_DEMO_BYTES,
  classify,
  FALLBACK_MATRIX,
  HYBRID_CONTRACT_VERSION,
  idempotencyKey,
  ROUTER_REASON_CODES,
  routeDemo,
  type BrowserCapabilityInput,
  type RouterPolicy,
} from "../contract";

const OK: BrowserCapabilityInput = {
  demoBytes: 60_601_900,
  deviceMemoryGiB: 16,
  hasWorker: true,
  hasModuleWorker: true,
  hasWebAssembly: true,
  hasIndexedDB: true,
  online: true,
  family: "chrome",
};
const ON: RouterPolicy = {
  shadowEnabled: true,
  bundledEngineVersion: "cs2parser@3.1.1",
  pinnedEngineVersion: "cs2parser@3.1.1",
};
const SHA = "a".repeat(64);

describe("Capability Router — permanent shadow", () => {
  it("ALWAYS runs the server, authoritatively, whatever the input", () => {
    const inputs: Array<[BrowserCapabilityInput, RouterPolicy]> = [
      [OK, ON],
      [OK, { ...ON, shadowEnabled: false }],
      [{ ...OK, demoBytes: 2e9, family: "safari", hasWorker: false }, ON],
      [{ ...OK, demoBytes: Number.NaN }, ON],
    ];
    for (const [c, p] of inputs)
      expect(routeDemo(c, p).server).toEqual({ run: true, authoritative: true });
  });

  it("runs the browser shadow only when every gate passes", () => {
    expect(routeDemo(OK, ON).browserShadow).toMatchObject({ run: true, reasons: [] });
    expect(routeDemo(OK, { ...ON, shadowEnabled: false }).browserShadow.reasons).toEqual([
      "SHADOW_DISABLED",
    ]);
  });

  it.each<[Partial<BrowserCapabilityInput> | null, Partial<RouterPolicy> | null, string]>([
    [{ demoBytes: BROWSER_MAX_DEMO_BYTES + 1 }, null, "DEMO_TOO_LARGE"],
    [{ demoBytes: 0 }, null, "DEMO_TOO_LARGE"],
    [{ deviceMemoryGiB: 4 }, null, "LOW_MEMORY"],
    [{ family: "firefox" }, null, "UNSUPPORTED_BROWSER"],
    [{ family: "safari" }, null, "UNSUPPORTED_BROWSER"],
    [{ hasModuleWorker: false }, null, "WORKER_UNAVAILABLE"],
    [{ hasWebAssembly: false }, null, "WASM_UNAVAILABLE"],
    [{ hasIndexedDB: false }, null, "INDEXEDDB_UNAVAILABLE"],
    [{ online: false }, null, "NETWORK_UNAVAILABLE"],
    [null, { bundledEngineVersion: "cs2parser@3.1.2" }, "PARSER_VERSION_MISMATCH"],
  ])("refuses the shadow: %j %j → %s", (c, p, code) => {
    const d = routeDemo({ ...OK, ...c }, { ...ON, ...p });
    expect(d.browserShadow.run).toBe(false);
    expect(d.browserShadow.reasons).toContain(code);
    expect(FALLBACK_MATRIX[code as keyof typeof FALLBACK_MATRIX]).toBe("SERVER_ONLY");
  });

  it("8 GiB hint still allows the 60 MB demo; 4 GiB refuses (conservative simulation)", () => {
    expect(routeDemo({ ...OK, deviceMemoryGiB: 8 }, ON).browserShadow.run).toBe(true);
    expect(routeDemo({ ...OK, deviceMemoryGiB: 4 }, ON).browserShadow.run).toBe(false);
    expect(routeDemo({ ...OK, deviceMemoryGiB: null }, ON).browserShadow.run).toBe(true);
  });

  it("every reason code has a fallback action and none of them skips the server", () => {
    for (const code of ROUTER_REASON_CODES) expect(FALLBACK_MATRIX[code]).toBeDefined();
    expect(Object.values(FALLBACK_MATRIX)).not.toContain("SKIP_SERVER");
  });
});

describe("idempotency key", () => {
  const base = {
    userId: "u1",
    normalizedSha256: SHA,
    contractVersion: HYBRID_CONTRACT_VERSION,
    engine: "server-demoparser2" as const,
    engineVersion: "0.42.2",
    logicalAttempt: 1,
  };
  it("is stable and separates engines, versions and logical attempts", () => {
    expect(idempotencyKey(base)).toBe(idempotencyKey({ ...base }));
    const keys = new Set([
      idempotencyKey(base),
      idempotencyKey({ ...base, engine: "browser-cs2parser-adapter", engineVersion: "3.1.1" }),
      idempotencyKey({ ...base, engineVersion: "0.42.3" }),
      idempotencyKey({ ...base, logicalAttempt: 2 }),
      idempotencyKey({ ...base, contractVersion: 2 }),
      idempotencyKey({ ...base, userId: "u2" }),
    ]);
    expect(keys.size).toBe(6);
  });
  it("refuses malformed parts (no injection of separators)", () => {
    expect(() => idempotencyKey({ ...base, normalizedSha256: SHA.toUpperCase() })).toThrow();
    expect(() => idempotencyKey({ ...base, userId: "a|b" })).toThrow();
    expect(() => idempotencyKey({ ...base, logicalAttempt: 0 })).toThrow();
  });
});

describe("result classes — the browser never publishes", () => {
  const ok = (digest: string, contractVersion = 1) =>
    ({ status: "SUCCEEDED", digest, contractVersion }) as const;
  it.each([
    [ok("d1"), ok("d1"), "validated", "server", null],
    [ok("d1"), ok("d2"), "divergent", "server", "RESULT_DIVERGENT"],
    [null, ok("d2"), "official", "server", null],
    [ok("d1", 9), ok("d1"), "official", "server", "RESULT_INVALID"],
    [ok("d1"), null, "candidate", null, null],
    [ok("d1"), { status: "FAILED", digest: null, contractVersion: 1 }, "candidate", null, null],
    [{ status: "FAILED", digest: null, contractVersion: 1 }, null, "incomplete", null, null],
  ] as const)("%j vs %j → %s", (b, s, cls, publisher, reason) => {
    expect(classify(b, s)).toEqual({ browserClass: cls, publisher, reason });
  });

  it("no product module imports the hybrid contract into a database write path", () => {
    const root = join(process.cwd(), "src");
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== "__tests__" && e.name !== "hybrid-parser") walk(p);
        } else if (
          /\.server\.tsx?$/.test(e.name) ||
          p.includes(`${join("supabase", "functions")}`)
        ) {
          if (readFileSync(p, "utf8").includes("hybrid-parser/contract")) hits.push(p);
        }
      }
    };
    walk(root);
    expect(hits).toEqual([]);
  });
});
