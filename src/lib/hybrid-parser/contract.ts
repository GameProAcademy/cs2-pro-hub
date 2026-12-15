/**
 * HYBRID PARSER INTEGRATION 1.0 — Capability Router + result contract (pure, no I/O).
 *
 * Owner policy (2026-12-14, recorded in docs/hybrid-parser/HYBRID_PARSER_ARCHITECTURE.md):
 * PERMANENT SHADOW. The Server Parser (Server Parser 2.0, engine B) is the ONLY authority that may
 * publish RAW / HOT / CANONICAL. A browser engine may run on the same normalized bytes to give an
 * early, clearly-provisional preview and to measure equivalence, but its output:
 *   - is never written to product tables by this module or by any caller of it;
 *   - never cancels, delays or replaces the server job (the server job is ALWAYS enqueued);
 *   - is classified against the server result, never the other way round.
 * This keeps docs/client-parser/canonical-admission.md intact: "Browser output is untrusted and
 * cannot authorize Canonical persistence."
 */

export const HYBRID_CONTRACT_VERSION = 1 as const;

export type ParserEngine = "server-demoparser2" | "browser-cs2parser-adapter";

/** Every reason the router can give for NOT running (or abandoning) the browser shadow. */
export const ROUTER_REASON_CODES = [
  "DEMO_TOO_LARGE",
  "LOW_MEMORY",
  "UNSUPPORTED_BROWSER",
  "WORKER_UNAVAILABLE",
  "WASM_UNAVAILABLE",
  "ASSET_FETCH_FAILED",
  "INDEXEDDB_UNAVAILABLE",
  "NETWORK_UNAVAILABLE",
  "PARSER_VERSION_MISMATCH",
  "USER_CANCELLED",
  "ENGINE_TIMEOUT",
  "ENGINE_CRASH",
  "RESULT_INVALID",
  "RESULT_DIVERGENT",
  // not in the mission list, but required to be explicit rather than implicit:
  "SHADOW_DISABLED",
] as const;
export type RouterReasonCode = (typeof ROUTER_REASON_CODES)[number];

/** Product client limit for browser parsing (unchanged from the POC / Lab 5.2). */
export const BROWSER_MAX_DEMO_BYTES = 128 * 1024 * 1024;

/**
 * Peak-memory model from Lab 5.2 (docs/parser-lab/PARSER_LAB_5_2_MEMORY_ANALYSIS.md): fixed runtime
 * + per-demo-byte cost. Used only to REFUSE early; it can never admit a demo the size limit refuses.
 */
export function estimateBrowserPeakBytes(demoBytes: number): number {
  return 1.6 * 2 ** 30 + 11.5 * demoBytes;
}

export interface BrowserCapabilityInput {
  demoBytes: number;
  /** navigator.deviceMemory (Chromium; rounded, often capped at 8): a hint that can only refuse. */
  deviceMemoryGiB: number | null;
  hasWorker: boolean;
  hasModuleWorker: boolean;
  hasWebAssembly: boolean;
  hasIndexedDB: boolean;
  online: boolean;
  /** Browser family; only physically homologated families may run the shadow. */
  family: "chrome" | "edge" | "firefox" | "safari" | "other";
}

/** Families with physical homologation evidence (Lab 5.2: Chrome 158, Edge 159). */
export const HOMOLOGATED_BROWSER_FAMILIES = new Set<BrowserCapabilityInput["family"]>([
  "chrome",
  "edge",
]);

export interface RouterPolicy {
  /** Kill switch; default false. When false the browser never runs. */
  shadowEnabled: boolean;
  /** Engine version the page bundle carries vs the one the release pinned. */
  bundledEngineVersion: string;
  pinnedEngineVersion: string;
}

export interface RouteDecision {
  contractVersion: typeof HYBRID_CONTRACT_VERSION;
  /** Always true: the server parse is never skipped, under any input. */
  server: { run: true; authoritative: true };
  browserShadow: { run: boolean; reasons: RouterReasonCode[]; estimatedPeakBytes: number };
}

export function routeDemo(c: BrowserCapabilityInput, policy: RouterPolicy): RouteDecision {
  const reasons: RouterReasonCode[] = [];
  if (!policy.shadowEnabled) reasons.push("SHADOW_DISABLED");
  if (policy.bundledEngineVersion !== policy.pinnedEngineVersion)
    reasons.push("PARSER_VERSION_MISMATCH");
  if (!Number.isFinite(c.demoBytes) || c.demoBytes <= 0 || c.demoBytes > BROWSER_MAX_DEMO_BYTES)
    reasons.push("DEMO_TOO_LARGE");
  if (!HOMOLOGATED_BROWSER_FAMILIES.has(c.family)) reasons.push("UNSUPPORTED_BROWSER");
  if (!c.hasWorker || !c.hasModuleWorker) reasons.push("WORKER_UNAVAILABLE");
  if (!c.hasWebAssembly) reasons.push("WASM_UNAVAILABLE");
  if (!c.hasIndexedDB) reasons.push("INDEXEDDB_UNAVAILABLE");
  if (!c.online) reasons.push("NETWORK_UNAVAILABLE");
  const peak = estimateBrowserPeakBytes(Math.max(0, c.demoBytes || 0));
  if (c.deviceMemoryGiB !== null && c.deviceMemoryGiB * 2 ** 30 < 2 * peak)
    reasons.push("LOW_MEMORY");
  return {
    contractVersion: HYBRID_CONTRACT_VERSION,
    server: { run: true, authoritative: true },
    browserShadow: { run: reasons.length === 0, reasons, estimatedPeakBytes: peak },
  };
}

// ------------------------------------------------------------------ idempotency

export interface IdempotencyParts {
  userId: string;
  normalizedSha256: string;
  contractVersion: number;
  engine: ParserEngine;
  engineVersion: string;
  /** Logical attempt: a retry of the SAME attempt reuses the key; only an explicit reprocess bumps it. */
  logicalAttempt: number;
}

const SHA = /^[0-9a-f]{64}$/;
const SAFE = /^[A-Za-z0-9._@+:-]{1,64}$/;

/**
 * user + normalized SHA + contract version + engine + engine version + logical attempt.
 * Browser and server runs of the same demo get different keys, so they coexist (shadow comparison).
 */
export function idempotencyKey(k: IdempotencyParts): string {
  if (!SHA.test(k.normalizedSha256)) throw new Error("normalizedSha256 must be lowercase SHA-256");
  if (!SAFE.test(k.userId) || !SAFE.test(k.engineVersion)) throw new Error("unsafe key component");
  if (!Number.isInteger(k.contractVersion) || k.contractVersion < 1)
    throw new Error("contractVersion");
  if (!Number.isInteger(k.logicalAttempt) || k.logicalAttempt < 1)
    throw new Error("logicalAttempt");
  return [
    "hp1",
    k.userId,
    k.normalizedSha256,
    k.contractVersion,
    k.engine,
    k.engineVersion,
    k.logicalAttempt,
  ].join("|");
}

// ------------------------------------------------------------------ result classes

export type RunStatus =
  "SUCCEEDED" | "FAILED" | "CANCELLED" | "INTERRUPTED" | "RUNNING" | "NOT_STARTED";

export interface RunSummary {
  status: RunStatus;
  /** Fingerprint of the engine outputs (digest tree), never the data. */
  digest: string | null;
  contractVersion: number;
}

/**
 * candidate  — browser finished, server not (yet): provisional, display-only, never published.
 * validated  — browser digest == server digest for the same contract.
 * official   — the server result (what the pipeline consumes). Every class with a server success is
 *              official from the server side; "validated"/"divergent" describe the browser run.
 * divergent  — browser digest != server digest: recorded, never used.
 * incomplete — no server success and no usable browser candidate.
 */
export type ResultClass = "candidate" | "validated" | "official" | "divergent" | "incomplete";

export interface Classification {
  browserClass: ResultClass;
  /** Who may publish. Never "browser". */
  publisher: "server" | null;
  reason: RouterReasonCode | null;
}

export function classify(browser: RunSummary | null, server: RunSummary | null): Classification {
  const serverOk = server?.status === "SUCCEEDED" && !!server.digest;
  const browserOk =
    browser?.status === "SUCCEEDED" &&
    !!browser.digest &&
    browser.contractVersion === HYBRID_CONTRACT_VERSION;
  const browserInvalid = browser?.status === "SUCCEEDED" && !browserOk;
  if (serverOk) {
    if (browserOk)
      return browser!.digest === server!.digest &&
        browser!.contractVersion === server!.contractVersion
        ? { browserClass: "validated", publisher: "server", reason: null }
        : { browserClass: "divergent", publisher: "server", reason: "RESULT_DIVERGENT" };
    return {
      browserClass: "official",
      publisher: "server",
      reason: browserInvalid ? "RESULT_INVALID" : null,
    };
  }
  if (browserOk) return { browserClass: "candidate", publisher: null, reason: null };
  return {
    browserClass: "incomplete",
    publisher: null,
    reason: browserInvalid ? "RESULT_INVALID" : null,
  };
}

// ------------------------------------------------------------------ fallback matrix

export type FallbackAction =
  | "SERVER_ONLY" // shadow not started; server job runs as always
  | "SERVER_CONTINUES" // shadow abandoned mid-way; server job unaffected
  | "RECORD_ONLY"; // shadow finished; outcome is telemetry

export const FALLBACK_MATRIX: Record<RouterReasonCode, FallbackAction> = {
  SHADOW_DISABLED: "SERVER_ONLY",
  DEMO_TOO_LARGE: "SERVER_ONLY",
  LOW_MEMORY: "SERVER_ONLY",
  UNSUPPORTED_BROWSER: "SERVER_ONLY",
  WORKER_UNAVAILABLE: "SERVER_ONLY",
  WASM_UNAVAILABLE: "SERVER_ONLY",
  INDEXEDDB_UNAVAILABLE: "SERVER_ONLY",
  NETWORK_UNAVAILABLE: "SERVER_ONLY",
  PARSER_VERSION_MISMATCH: "SERVER_ONLY",
  ASSET_FETCH_FAILED: "SERVER_CONTINUES",
  USER_CANCELLED: "SERVER_CONTINUES",
  ENGINE_TIMEOUT: "SERVER_CONTINUES",
  ENGINE_CRASH: "SERVER_CONTINUES",
  RESULT_INVALID: "RECORD_ONLY",
  RESULT_DIVERGENT: "RECORD_ONLY",
};
