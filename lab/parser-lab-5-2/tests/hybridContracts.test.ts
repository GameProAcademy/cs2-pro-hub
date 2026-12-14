// Lab 5.2 — the future hybrid contracts (pure, not wired to anything).
import { describe, expect, it } from "vitest";
import { canTransition, classifyResults, CLIENT_MAX_DEMO_BYTES, decideBrowserCapability, FALLBACK_MATRIX, idempotencyKey } from "../hybrid/contracts";

const ok = { demoBytes: 60_601_900, deviceMemoryGiB: 16, jsHeapLimitBytes: 4e9, hardwareConcurrency: 20, hasWorker: true, hasModuleWorker: true, hasNestedWorker: true, hasIndexedDB: true, hasWebAssembly: true, hasFileReaderSync: true, pageVisibility: "visible" as const, powerSaver: null, userAgent: "x" };
const sha = "84a1a4191302bdd2a3bbb5a727842093744b1fb1a228aeec630369e44b622cb2";

describe("hybrid contracts", () => {
  it("capability: the client limit and missing features refuse; deviceMemory never accepts alone", () => {
    expect(decideBrowserCapability(ok).start).toBe(true);
    expect(decideBrowserCapability({ ...ok, demoBytes: CLIENT_MAX_DEMO_BYTES + 1 }).reasons).toContain("DEMO_TOO_LARGE");
    expect(decideBrowserCapability({ ...ok, hasIndexedDB: false }).reasons).toEqual(["NO_INDEXEDDB"]);
    expect(decideBrowserCapability({ ...ok, deviceMemoryGiB: 4 }).reasons).toContain("LOW_MEMORY_HINT");
    expect(decideBrowserCapability({ ...ok, deviceMemoryGiB: null }).start).toBe(true);
  });
  it("transitions: terminal states are terminal, an interrupted run restarts as a new attempt", () => {
    expect(canTransition("RUNNING", "SUCCEEDED")).toBe(true);
    expect(canTransition("SUCCEEDED", "CANCELLED")).toBe(false);
    expect(canTransition("INTERRUPTED", "RUNNING")).toBe(true);
    expect(canTransition("CANCELLED", "RUNNING")).toBe(false);
  });
  it("idempotency: engines and versions never share a key; a retry reuses it", () => {
    const base = { user_id: "u", demo_sha256: sha, contract_version: 1, parser_version: "v" };
    const b = idempotencyKey({ ...base, parser_engine: "browser-cs2parser-adapter" });
    const s = idempotencyKey({ ...base, parser_engine: "server-demoparser2" });
    expect(b).not.toBe(s);
    expect(idempotencyKey({ ...base, parser_engine: "browser-cs2parser-adapter" })).toBe(b);
    expect(idempotencyKey({ ...base, parser_engine: "browser-cs2parser-adapter", reprocess_nonce: "r1" })).not.toBe(b);
    expect(() => idempotencyKey({ ...base, demo_sha256: "BAD", parser_engine: "server-demoparser2" })).toThrow();
  });
  it("results: the server stays authoritative; a browser candidate alone is never official", () => {
    expect(classifyResults({ status: "SUCCEEDED", digest: "a" }, null)).toEqual({ kind: "BROWSER_CANDIDATE", authoritative: null });
    expect(classifyResults({ status: "SUCCEEDED", digest: "a" }, { status: "SUCCEEDED", digest: "a" })).toEqual({ kind: "VALIDATED", authoritative: "server" });
    expect(classifyResults({ status: "SUCCEEDED", digest: "a" }, { status: "SUCCEEDED", digest: "b" })).toEqual({ kind: "DIVERGENT", authoritative: "server" });
    expect(classifyResults({ status: "FAILED", digest: null }, null).kind).toBe("INCOMPLETE");
  });
  it("fallback matrix covers every listed condition once", () => {
    const c = FALLBACK_MATRIX.map((r) => r.condition);
    expect(new Set(c).size).toBe(c.length);
    for (const k of ["DEMO_TOO_LARGE", "OUT_OF_MEMORY", "NO_WORKER", "NO_INDEXEDDB", "PAGE_CLOSED", "INTERRUPTED", "TIMEOUT", "PARSE_FAILED", "CONTRACT_ERROR", "RESULT_INVALID", "DIGEST_DIVERGENCE", "ENGINE_SILENT"]) expect(c).toContain(k);
  });
});
