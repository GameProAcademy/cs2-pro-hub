/**
 * Lab 5.2 — contracts for the FUTURE hybrid integration (Browser-first + Server fallback).
 *
 * Types and pure functions only. NOTHING here is wired to the product, the database, the upload
 * flow or the Server Parser: the next phase ("HYBRID PARSER INTEGRATION 1.0") implements the router.
 * Every limit below comes from a measurement of this lab; the source is next to it
 * (docs/parser-lab/PARSER_LAB_5_2_HYBRID_INTEGRATION_READINESS.md).
 */

// ------------------------------------------------------------------ versions

/** = BROWSER_OFFICIAL_CONTRACT_VERSION in the product (src/lib/browser-official/browserOfficial.constants.ts) */
export const CONTRACT_VERSION = 1 as const;
export type ParserEngine = "server-demoparser2" | "browser-demoparser2-wasm" | "browser-cs2parser-adapter";

// ------------------------------------------------------------------ capability (before starting)

export interface BrowserCapabilityInput {
  demoBytes: number;
  /** navigator.deviceMemory (Chromium only, rounded, capped at 8 in most builds): a hint, never decisive */
  deviceMemoryGiB: number | null;
  /** performance.memory.jsHeapSizeLimit (Chromium only) */
  jsHeapLimitBytes: number | null;
  hardwareConcurrency: number | null;
  hasWorker: boolean;
  hasModuleWorker: boolean;
  hasNestedWorker: boolean;
  hasIndexedDB: boolean;
  hasWebAssembly: boolean;
  hasFileReaderSync: boolean;
  pageVisibility: "visible" | "hidden" | "unknown";
  /** the browser is on battery saver / efficiency mode, when the UA tells (Battery API is gone in most) */
  powerSaver: boolean | null;
  userAgent: string;
}

export type NotStartedReason =
  | "DEMO_TOO_LARGE"
  | "NO_WORKER"
  | "NO_MODULE_WORKER"
  | "NO_NESTED_WORKER"
  | "NO_INDEXEDDB"
  | "NO_WEBASSEMBLY"
  | "NO_FILEREADERSYNC"
  | "LOW_MEMORY_HINT";

export interface CapabilityDecision {
  start: boolean;
  reasons: NotStartedReason[];
  /** estimated peak of the whole tab (bytes), from the measured model below; null = no estimate */
  estimatedPeakBytes: number | null;
  /** estimated wall time on a reference machine (ms), from the measured model below */
  estimatedWallMs: number | null;
}

/** Product client limit (unchanged by this lab). */
export const CLIENT_MAX_DEMO_BYTES = 128 * 1024 * 1024;

/**
 * Peak-memory model, fitted on the lab's Node runs of the same engine (RSS of host + Pyodide), test60
 * 60.6 MB -> ~2.1 GB, cache112 112 MB -> ~2.1 GB, ancient329 329 MB -> ~5.4 GB (PARSER_LAB_5_2_BENCHMARK_REPORT.md):
 * a fixed ~1.6 GB (Pyodide + official modules + pandas) plus ~11.5 bytes per demo byte. Conservative
 * (the browser shares the tab with the page). Used only to REFUSE early, never to accept a demo
 * the client limit refuses.
 */
export function estimatePeakBytes(demoBytes: number): number {
  return 1.6 * 2 ** 30 + 11.5 * demoBytes;
}

export function decideBrowserCapability(c: BrowserCapabilityInput): CapabilityDecision {
  const reasons: NotStartedReason[] = [];
  if (c.demoBytes > CLIENT_MAX_DEMO_BYTES) reasons.push("DEMO_TOO_LARGE");
  if (!c.hasWorker) reasons.push("NO_WORKER");
  if (!c.hasModuleWorker) reasons.push("NO_MODULE_WORKER");
  if (!c.hasNestedWorker) reasons.push("NO_NESTED_WORKER");
  if (!c.hasIndexedDB) reasons.push("NO_INDEXEDDB");
  if (!c.hasWebAssembly) reasons.push("NO_WEBASSEMBLY");
  if (!c.hasFileReaderSync) reasons.push("NO_FILEREADERSYNC");
  const peak = estimatePeakBytes(c.demoBytes);
  // deviceMemory is a hint only: it refuses when it says less than twice the estimated peak, never accepts by itself
  if (c.deviceMemoryGiB !== null && c.deviceMemoryGiB * 2 ** 30 < 2 * peak) reasons.push("LOW_MEMORY_HINT");
  return { start: reasons.length === 0, reasons, estimatedPeakBytes: peak, estimatedWallMs: null };
}

// ------------------------------------------------------------------ execution record (engine-independent)

export type ExecutionStatus =
  | "QUEUED"
  | "RUNNING"
  | "SUCCEEDED" // a candidate result exists (browser) or the official result (server)
  | "FAILED"
  | "CANCELLED"
  | "INTERRUPTED" // runner disappeared (stale heartbeat); never resumed silently
  | "NOT_STARTED"; // capability refused

export type FailureReason =
  | NotStartedReason
  | "OUT_OF_MEMORY"
  | "ENGINE_CRASHED"
  | "ENGINE_SILENT"
  | "PAGE_CLOSED"
  | "INTERRUPTED"
  | "TIMEOUT"
  | "PARSE_FAILED"
  | "CORRUPTED_DEMO"
  | "CONTRACT_ERROR"
  | "INTEGRITY_MISMATCH"
  | "CANCELLED_BY_USER";

export type ValidationStatus = "NOT_VALIDATED" | "SHADOW_EQUAL" | "SHADOW_DIFFERENT" | "SCHEMA_INVALID" | "AUTHORITATIVE";

export interface ResourceMetrics {
  wallMs: number | null;
  stageMs: Record<string, number>;
  peakPythonHeapBytes: number | null;
  peakJsHeapBytes: number | null;
  demoBytes: number;
}

export interface ExecutionRecord {
  run_id: string;
  user_id: string | null;
  demo_sha256: string;
  parser_engine: ParserEngine;
  parser_version: string; // e.g. "cs2parser@3.1.1+adapter@<sha>" or "demoparser2@0.42.2"
  contract_version: number;
  attempt: number;
  lease: number;
  execution_status: ExecutionStatus;
  started_at: string | null;
  completed_at: string | null;
  failure_reason: FailureReason | null;
  resource_metrics: ResourceMetrics;
  /** SHA-256 fingerprint of the official outputs (tools/fingerprint.py), never the data */
  result_digest: string | null;
  validation_status: ValidationStatus;
}

const TRANSITIONS: Record<ExecutionStatus, ExecutionStatus[]> = {
  QUEUED: ["RUNNING", "CANCELLED", "NOT_STARTED"],
  RUNNING: ["SUCCEEDED", "FAILED", "CANCELLED", "INTERRUPTED"],
  INTERRUPTED: ["RUNNING", "CANCELLED", "FAILED"], // RUNNING = new attempt, new lease
  SUCCEEDED: [],
  FAILED: [],
  CANCELLED: [],
  NOT_STARTED: [],
};
export function canTransition(from: ExecutionStatus, to: ExecutionStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

// ------------------------------------------------------------------ idempotency

/**
 * Recommended key: (user_id, demo_sha256, contract_version, parser_engine, parser_version).
 * The Lab 5.1 key (user_id, demo_sha256, contract_version) would merge a browser candidate and the
 * server result of the same demo, and results of two engine versions; both must coexist (shadow
 * comparison, rollback). An intentional reprocess adds `reprocess_nonce` (never random on retry:
 * a retry reuses the key and gets the existing run).
 */
export function idempotencyKey(k: { user_id: string | null; demo_sha256: string; contract_version: number; parser_engine: ParserEngine; parser_version: string; reprocess_nonce?: string }): string {
  if (!/^[0-9a-f]{64}$/.test(k.demo_sha256)) throw new Error("demo_sha256 must be a lowercase SHA-256");
  return [k.user_id ?? "-", k.demo_sha256, k.contract_version, k.parser_engine, k.parser_version, k.reprocess_nonce ?? ""].join("|");
}

// ------------------------------------------------------------------ results

export type ResultKind =
  | "BROWSER_CANDIDATE" // produced by a browser engine, untrusted
  | "SERVER_RESULT" // produced by the Server Parser
  | "VALIDATED" // browser candidate whose fingerprint equals the server's for the same key
  | "OFFICIAL" // the one the pipeline consumes: always the server's until a policy decision
  | "DIVERGENT" // candidate != server: recorded, never used
  | "INCOMPLETE"; // no terminal success (failed/cancelled/interrupted)

export function classifyResults(browser: { status: ExecutionStatus; digest: string | null } | null, server: { status: ExecutionStatus; digest: string | null } | null): { kind: ResultKind; authoritative: "server" | null } {
  if (server?.status === "SUCCEEDED" && server.digest) {
    if (browser?.status === "SUCCEEDED" && browser.digest) return { kind: browser.digest === server.digest ? "VALIDATED" : "DIVERGENT", authoritative: "server" };
    return { kind: "OFFICIAL", authoritative: "server" };
  }
  if (browser?.status === "SUCCEEDED" && browser.digest) return { kind: "BROWSER_CANDIDATE", authoritative: null };
  return { kind: "INCOMPLETE", authoritative: null };
}

// ------------------------------------------------------------------ fallback matrix (data for the next phase)

export interface FallbackRule {
  condition: FailureReason | "DIGEST_DIVERGENCE" | "RESULT_INVALID";
  detectable: boolean;
  detectedBy: string;
  recoverableInBrowser: boolean;
  futureAction: "SERVER_FALLBACK" | "RETRY_BROWSER_ONCE_THEN_SERVER" | "NONE" | "RECORD_ONLY";
  retry: boolean;
  dedup: string;
}

export const FALLBACK_MATRIX: FallbackRule[] = [
  { condition: "DEMO_TOO_LARGE", detectable: true, detectedBy: "size check before reading (decideBrowserCapability)", recoverableInBrowser: false, futureAction: "SERVER_FALLBACK", retry: false, dedup: "same idempotency key with parser_engine=server" },
  { condition: "LOW_MEMORY_HINT", detectable: true, detectedBy: "deviceMemory vs estimatePeakBytes (hint only)", recoverableInBrowser: false, futureAction: "SERVER_FALLBACK", retry: false, dedup: "idem" },
  { condition: "NO_WORKER", detectable: true, detectedBy: "feature detection", recoverableInBrowser: false, futureAction: "SERVER_FALLBACK", retry: false, dedup: "idem" },
  { condition: "NO_INDEXEDDB", detectable: true, detectedBy: "openRunDb throws (private mode, sandbox)", recoverableInBrowser: false, futureAction: "SERVER_FALLBACK", retry: false, dedup: "idem" },
  { condition: "NO_WEBASSEMBLY", detectable: true, detectedBy: "feature detection", recoverableInBrowser: false, futureAction: "SERVER_FALLBACK", retry: false, dedup: "idem" },
  { condition: "OUT_OF_MEMORY", detectable: true, detectedBy: "engine Worker error event / RangeError (supervisor onerror)", recoverableInBrowser: false, futureAction: "SERVER_FALLBACK", retry: false, dedup: "browser run FAILED(OUT_OF_MEMORY) stays; server run under its own key" },
  { condition: "ENGINE_CRASHED", detectable: true, detectedBy: "supervisor onerror", recoverableInBrowser: false, futureAction: "RETRY_BROWSER_ONCE_THEN_SERVER", retry: true, dedup: "attempt+1 with a new lease; then server" },
  { condition: "ENGINE_SILENT", detectable: true, detectedBy: "no engine checkpoint for engineSilenceMs (supervisor)", recoverableInBrowser: false, futureAction: "SERVER_FALLBACK", retry: false, dedup: "idem" },
  { condition: "PAGE_CLOSED", detectable: true, detectedBy: "heartbeat older than STALE_MS -> INTERRUPTED (next page load / other tab)", recoverableInBrowser: true, futureAction: "RETRY_BROWSER_ONCE_THEN_SERVER", retry: true, dedup: "lease fencing: the old runner can never commit" },
  { condition: "INTERRUPTED", detectable: true, detectedBy: "sweepStale", recoverableInBrowser: true, futureAction: "RETRY_BROWSER_ONCE_THEN_SERVER", retry: true, dedup: "idem" },
  { condition: "TIMEOUT", detectable: true, detectedBy: "wall clock budget of the router (not implemented)", recoverableInBrowser: false, futureAction: "SERVER_FALLBACK", retry: false, dedup: "idem" },
  { condition: "CORRUPTED_DEMO", detectable: true, detectedBy: "official CorruptedDemoError (both engines)", recoverableInBrowser: false, futureAction: "SERVER_FALLBACK", retry: false, dedup: "server confirms; a demo bad for both is final" },
  { condition: "PARSE_FAILED", detectable: true, detectedBy: "adapter fail-closed / official exception", recoverableInBrowser: false, futureAction: "SERVER_FALLBACK", retry: false, dedup: "idem" },
  { condition: "INTEGRITY_MISMATCH", detectable: true, detectedBy: "adapter hook counters != demo scan, cs2parser contract checks", recoverableInBrowser: false, futureAction: "SERVER_FALLBACK", retry: false, dedup: "idem" },
  { condition: "CONTRACT_ERROR", detectable: true, detectedBy: "result schema/contract_version check on receipt", recoverableInBrowser: false, futureAction: "SERVER_FALLBACK", retry: false, dedup: "idem" },
  { condition: "RESULT_INVALID", detectable: true, detectedBy: "server-side validation of the candidate", recoverableInBrowser: false, futureAction: "SERVER_FALLBACK", retry: false, dedup: "idem" },
  { condition: "DIGEST_DIVERGENCE", detectable: true, detectedBy: "shadow: fingerprint(browser) != fingerprint(server)", recoverableInBrowser: false, futureAction: "RECORD_ONLY", retry: false, dedup: "server result stays official; divergence logged with both keys" },
  { condition: "CANCELLED_BY_USER", detectable: true, detectedBy: "requestCancel / finish() loses to a recorded cancel", recoverableInBrowser: false, futureAction: "NONE", retry: false, dedup: "no server run unless the user starts again" },
];
