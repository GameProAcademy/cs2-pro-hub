/** Messages between BrowserOfficialParserService and browserOfficial.worker.ts. */
import type { BridgeCallRecord, BridgeProbe } from "./browserOfficial.bridge";
import type { OfficialRunIdentity, OfficialSources } from "./browserOfficial.core";

export interface OfficialWorkerAssets {
  /** Directory URL of the Pyodide runtime (pyodide.js, pyodide.asm.*, python_stdlib.zip, lock). */
  pyodideBaseUrl: string;
  /** Directory URL of the pinned wheels (numpy, pandas, python-dateutil, pytz, six). */
  wheelsBaseUrl: string;
  /** Pinned demoparser2 WASM artifact. */
  bindingUrl: string;
  wasmUrl: string;
  bindingSha256: string;
  wasmSha256: string;
}

export interface OfficialRunRequest {
  type: "RUN";
  runId: string;
  file: File;
  demoSha256: string;
  identity: OfficialRunIdentity;
  sources: OfficialSources;
  assets: OfficialWorkerAssets;
  includeParsed: boolean;
  /** Laboratory: with includeParsed, digest trees instead of the full outputs. */
  digestsOnly: boolean;
  /** Laboratory A/B only (defaults: "binary" frames, "stream" input). */
  transport?: "binary" | "json" | "audit";
  input?: "stream" | "preload";
  /** Laboratory: Python memory profile per stage (tracemalloc). */
  profile?: boolean;
  /** Laboratory A/B: demoparser2 instance policy (default "bounded"). */
  instancePolicy?: "fresh" | "reuse" | "bounded";
  /** Laboratory: force a GC after every bridge call when the engine exposes gc(). */
  labGcAfterCall?: boolean;
  /** Laboratory A/B: run Python's gc.collect() after every bridge call. */
  labPyGcAfterCall?: boolean;
  /** Parser memory budget enforced by the bridge; null = none (laboratory measurements). */
  memoryBudgetBytes: number | null;
  /**
   * Lab 4.0 only: Python source of the isolated accelerated copies (cs2pro_lab_accel.py),
   * installed in memory before the run. The official modules and their pins are unchanged.
   */
  labAccelSource?: string;
  /** Lab 4.0 only: import the official modules during PACKAGES (before RUN). */
  labPreimport?: boolean;
  /** Lab 4.0 only: prefetch Worker for the calls with constant arguments (E-PAR-1). */
  labPrefetch?: boolean;
  /** Lab 4.0 only: number of prefetch Workers (plan split by cost; default 1). */
  labPrefetchWorkers?: number;
  /** Lab 4.0 only: "all" waits for every prefetched call before RUN; "none" never waits. */
  labPrefetchWait?: "all" | "none";
}

/** Memory at one point of the run, measured inside the Worker (bytes; null if unknown). */
export interface OfficialMemorySnapshot {
  /** Pyodide (Python) linear memory: high-water mark, never shrinks. */
  pythonHeapBytes: number | null;
  /** V8 heap of this Worker, where the engine exposes it (performance.memory), else null. */
  workerJsHeapBytes: number | null;
}

export type OfficialWorkerStage =
  "ASSETS" | "PYODIDE" | "PACKAGES" | "WASM" | "MOUNT" | "RUN" | "RESULT";

export interface OfficialWorkerTimings {
  assetsMs: number;
  pyodideMs: number;
  packagesMs: number;
  wasmMs: number;
  runMs: number;
  totalMs: number;
}

/** Lab 4.0 only (never set outside the laboratory options). */
export interface OfficialLabReport {
  accelInstalled?: string[];
  /** SHA-256 (first 16 hex) of the accelerated-copies source and of the prefetch plan used. */
  accelSha256?: string;
  prefetchPlanSha256?: string;
  preimportMs?: number;
  prefetch?: {
    hits: number;
    misses: number;
    unused: number;
    savedMs: number;
    waitMs: number;
    budgetFallbacks?: number;
    workerMs: number[];
    workers: number;
    wait: "all" | "none";
    failed: boolean;
  };
}

export type OfficialWorkerMessage =
  | {
      type: "STAGE";
      runId: string;
      stage: OfficialWorkerStage;
      atMs?: number;
      memory?: OfficialMemorySnapshot;
    }
  | {
      type: "RESULT";
      runId: string;
      json: string;
      calls: BridgeCallRecord[];
      probes?: BridgeProbe[];
      timings: OfficialWorkerTimings;
      pyodideHeapBytes: number | null;
      verifiedAssets: number;
      /** Lab 4.0 only: what the laboratory options actually did in this run. */
      lab?: OfficialLabReport;
    }
  | {
      type: "ERROR";
      runId: string;
      stage: OfficialWorkerStage;
      /** Identifier-shaped error kind only; never free text from the demo or the parser. */
      kind: string;
    };

export function isOfficialWorkerMessage(value: unknown): value is OfficialWorkerMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as { type?: unknown; runId?: unknown };
  return (
    (message.type === "STAGE" || message.type === "RESULT" || message.type === "ERROR") &&
    typeof message.runId === "string"
  );
}
