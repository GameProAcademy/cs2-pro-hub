/** Messages between BrowserOfficialParserService and browserOfficial.worker.ts. */
import type { BridgeCallRecord } from "./browserOfficial.bridge";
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
  | { type: "STAGE"; runId: string; stage: OfficialWorkerStage }
  | {
      type: "RESULT";
      runId: string;
      json: string;
      calls: BridgeCallRecord[];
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
