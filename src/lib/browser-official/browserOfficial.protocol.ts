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
