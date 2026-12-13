/**
 * P5/P8 — BrowserOfficialParserService: runs the official server pipeline on a local .dem in
 * the user's browser and returns an UNTRUSTED envelope with the official HOT payload.
 *
 * Experimental and OFF by default (browserOfficial.flag.ts). Refuses production builds.
 * Fallback: whenever this service refuses or fails, the caller keeps the official server
 * path (upload -> PGMQ -> Railway parser); nothing here changes that path.
 *
 * Guards, in order (each one fail-closed, plain-language message via clientParseUserMessage):
 *   flag -> size (CLIENT_DEMO_MAX_BYTES, unchanged 128 MiB) -> CS2 magic -> one heavy parse
 *   per origin (shared slot with the P2 parser) -> SHA-256 (hash Worker) -> runner Worker
 *   (timeout, cancellation = terminate) -> runner JSON -> envelope validation.
 */
import { ClientParserError } from "@/lib/client-parser/clientParser.errors";
import { acquireClientParseSlot } from "@/lib/client-parser/clientParser.admission";
import { hashLargeDemInWorker } from "@/lib/client-parser/largeDemHash";
import {
  CLIENT_DEMO_MAX_BYTES,
  type ClientParserErrorCode,
} from "@/lib/client-parser/clientParser.types";
import {
  BROWSER_OFFICIAL_BINDING_SHA256,
  BROWSER_OFFICIAL_CONTRACT_VERSION,
  BROWSER_OFFICIAL_MEMORY_BUDGET_BYTES,
  BROWSER_OFFICIAL_WASM_PATH,
  BROWSER_OFFICIAL_WASM_SHA256,
  PYODIDE_VERSION,
} from "./browserOfficial.constants";
import {
  officialSourcesDigest,
  runnerDigest,
  type OfficialRunIdentity,
} from "./browserOfficial.core";
import {
  buildBrowserOfficialEnvelope,
  BrowserOfficialResultError,
  type BrowserOfficialEnvelope,
} from "./browserOfficial.envelope";
import { browserOfficialActivation, type BrowserOfficialEnv } from "./browserOfficial.flag";
import {
  isOfficialWorkerMessage,
  type OfficialLabReport,
  type OfficialMemorySnapshot,
  type OfficialRunRequest,
  type OfficialWorkerAssets,
  type OfficialWorkerStage,
  type OfficialWorkerTimings,
} from "./browserOfficial.protocol";
import type { BridgeCallRecord, BridgeProbe } from "./browserOfficial.bridge";

/** Terminal ceiling of one run (Pyodide load + ~58 full WASM passes); not a performance claim. */
export const BROWSER_OFFICIAL_TIMEOUT_MS = 30 * 60 * 1000;
const CS2_MAGIC = [0x50, 0x42, 0x44, 0x45, 0x4d, 0x53, 0x32, 0x00]; // "PBDEMS2\0"

export interface BrowserOfficialRunResult {
  envelope: BrowserOfficialEnvelope;
  /** The full runner JSON (parse output + prepared evidence) only when requested (lab). */
  runnerJson: string | null;
  calls: BridgeCallRecord[];
  probes: BridgeProbe[];
  /** Memory measured inside the Worker when each stage started. */
  stageMemory: { stage: OfficialWorkerStage; atMs: number; memory: OfficialMemorySnapshot }[];
  timings: OfficialWorkerTimings & { hashMs: number };
  pyodideHeapBytes: number | null;
  /** Lab 4.0 only. */
  lab?: OfficialLabReport;
}

export interface BrowserOfficialRunOptions {
  signal?: AbortSignal;
  onStage?: (stage: OfficialWorkerStage | "ADMISSION" | "HASH") => void;
  includeParsed?: boolean;
  /** Laboratory: digest trees of the parse output instead of the full output. */
  digestsOnly?: boolean;
  /** Laboratory A/B and profiling (defaults: binary frames, streaming input, no profile). */
  transport?: "binary" | "json" | "audit";
  input?: "stream" | "preload";
  profile?: boolean;
  /** Laboratory A/B: demoparser2 instance policy (default "bounded"). */
  instancePolicy?: "fresh" | "reuse" | "bounded";
  /** Laboratory: force a GC after every bridge call (only where the engine exposes gc()). */
  labGcAfterCall?: boolean;
  /** Laboratory A/B: run Python's gc.collect() after every bridge call. */
  labPyGcAfterCall?: boolean;
  /** Lab 4.0 only: isolated accelerated copies (Python source), prefetch Worker, pre-import. */
  labAccelSource?: string;
  labPrefetch?: boolean;
  labPrefetchWorkers?: number;
  labPrefetchWait?: "all" | "none";
  labPreimport?: boolean;
  /** Laboratory: override (null = no budget) of BROWSER_OFFICIAL_MEMORY_BUDGET_BYTES. */
  memoryBudgetBytes?: number | null;
  timeoutMs?: number;
  /** Laboratory: where the runtime is served from. The SHA-256 pins cannot be overridden. */
  assets?: Partial<
    Pick<OfficialWorkerAssets, "pyodideBaseUrl" | "wheelsBaseUrl" | "bindingUrl" | "wasmUrl">
  >;
  env?: BrowserOfficialEnv;
}

export function defaultOfficialAssets(baseUrl: string): OfficialWorkerAssets {
  const origin = new URL(baseUrl);
  const at = (path: string) => new URL(path, origin).toString();
  return {
    pyodideBaseUrl: at(`/client-parser/pyodide/${PYODIDE_VERSION}/`),
    wheelsBaseUrl: at(`/client-parser/pyodide/${PYODIDE_VERSION}/`),
    bindingUrl: at(`${BROWSER_OFFICIAL_WASM_PATH}demoparser2.js`),
    wasmUrl: at(`${BROWSER_OFFICIAL_WASM_PATH}demoparser2_bg.wasm`),
    bindingSha256: BROWSER_OFFICIAL_BINDING_SHA256,
    wasmSha256: BROWSER_OFFICIAL_WASM_SHA256,
  };
}

async function hasCs2Magic(file: File): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, CS2_MAGIC.length).arrayBuffer());
  return head.length === CS2_MAGIC.length && CS2_MAGIC.every((byte, i) => head[i] === byte);
}

function codeOf(error: unknown): ClientParserErrorCode {
  if (error instanceof ClientParserError) return error.code;
  if (error instanceof BrowserOfficialResultError && /^CLIENT_[A-Z_]+$/.test(error.code))
    return error.code as ClientParserErrorCode;
  if (error instanceof BrowserOfficialResultError) return "CLIENT_RESULT_INVALID";
  if (error instanceof DOMException && error.name === "AbortError") return "CLIENT_CANCELLED";
  return "CLIENT_PARSE_FAILED";
}

export async function runBrowserOfficialParse(
  file: File,
  options: BrowserOfficialRunOptions = {},
): Promise<BrowserOfficialRunResult> {
  // A production build is refused here, unconditionally, before any caller-supplied env
  // (options.env exists only so tests can exercise the other branches of the flag).
  if (import.meta.env.PROD) throw new ClientParserError("CLIENT_PARSER_UNAVAILABLE");
  const env = options.env ?? (import.meta.env as unknown as BrowserOfficialEnv);
  if (browserOfficialActivation(env).mode !== "lab")
    throw new ClientParserError("CLIENT_PARSER_UNAVAILABLE");
  options.onStage?.("ADMISSION");
  if (!Number.isSafeInteger(file.size) || file.size <= 0)
    throw new ClientParserError("CLIENT_DEMO_INVALID");
  if (file.size > CLIENT_DEMO_MAX_BYTES) throw new ClientParserError("CLIENT_DEMO_TOO_LARGE");
  if (!(await hasCs2Magic(file))) throw new ClientParserError("CLIENT_DEMO_INVALID");
  if (options.signal?.aborted) throw new ClientParserError("CLIENT_CANCELLED");
  const slot = acquireClientParseSlot();
  let worker: Worker | null = null;
  try {
    if (!(await slot.lock)) throw new ClientParserError("CLIENT_PARSER_BUSY");
    options.onStage?.("HASH");
    const hashStart = performance.now();
    let sha256: string;
    try {
      sha256 = (await hashLargeDemInWorker(file, options.signal ? { signal: options.signal } : {}))
        .sha256;
    } catch (error) {
      throw error instanceof DOMException
        ? new ClientParserError("CLIENT_CANCELLED")
        : new ClientParserError("CLIENT_HASH_FAILED");
    }
    const hashMs = performance.now() - hashStart;
    const assets: OfficialWorkerAssets = {
      ...defaultOfficialAssets(globalThis.location?.href ?? "http://localhost/"),
      ...options.assets,
      bindingSha256: BROWSER_OFFICIAL_BINDING_SHA256,
      wasmSha256: BROWSER_OFFICIAL_WASM_SHA256,
    };
    const sourcesDigest = await officialSourcesDigest();
    const runner = await runnerDigest(assets.wasmSha256, assets.bindingSha256, {
      transport: options.transport ?? "binary",
      input: options.input ?? "stream",
    });
    const identity: OfficialRunIdentity = {
      name: "demoparser2",
      version: "0.42.2",
      revision: `browser-official:${sourcesDigest.slice(0, 16)}`,
      semantic_revision: `browser-official:${sourcesDigest.slice(0, 16)}`,
      build_revision: `pyodide-${PYODIDE_VERSION}+runner:${runner.slice(0, 16)}`,
      runtime: "pyodide-wasm-browser",
    };
    const { OFFICIAL_SOURCES } = await import("./browserOfficial.sources");
    // The awaits above are outside any abort listener: re-check before starting the Worker.
    if (options.signal?.aborted) throw new ClientParserError("CLIENT_CANCELLED");
    const runId = crypto.randomUUID();
    const stageMemory: BrowserOfficialRunResult["stageMemory"] = [];
    const message = await new Promise<
      Extract<import("./browserOfficial.protocol").OfficialWorkerMessage, { type: "RESULT" }>
    >((resolve, reject) => {
      // Module Worker: Pyodide 314 refuses classic Workers.
      const current = new Worker(new URL("./browserOfficial.worker.ts", import.meta.url), {
        type: "module",
        name: "gamepro-browser-official-parser",
      });
      worker = current;
      const settle = () => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", abort);
      };
      const timer = setTimeout(() => {
        settle();
        reject(new ClientParserError("CLIENT_PARSE_TIMEOUT"));
      }, options.timeoutMs ?? BROWSER_OFFICIAL_TIMEOUT_MS);
      const abort = () => {
        settle();
        reject(new ClientParserError("CLIENT_CANCELLED"));
      };
      options.signal?.addEventListener("abort", abort, { once: true });
      current.onerror = () => {
        settle();
        reject(new ClientParserError("CLIENT_WORKER_FAILED"));
      };
      current.onmessageerror = () => {
        settle();
        reject(new ClientParserError("CLIENT_WORKER_FAILED"));
      };
      current.onmessage = (event: MessageEvent<unknown>) => {
        const data = event.data;
        if (!isOfficialWorkerMessage(data) || data.runId !== runId) return; // stale or foreign
        if (data.type === "STAGE") {
          if (data.memory && stageMemory.length < 32)
            stageMemory.push({ stage: data.stage, atMs: data.atMs ?? 0, memory: data.memory });
          options.onStage?.(data.stage);
          return;
        }
        settle();
        if (data.type === "ERROR")
          reject(
            new ClientParserError(
              data.kind === "AssetIntegrityMismatch"
                ? "CLIENT_WASM_INTEGRITY_MISMATCH"
                : data.stage === "ASSETS" || data.stage === "PYODIDE" || data.stage === "PACKAGES"
                  ? "CLIENT_WASM_ARTIFACT_UNAVAILABLE"
                  : data.stage === "WASM"
                    ? "CLIENT_WASM_LOAD_FAILED"
                    : "CLIENT_PARSE_FAILED",
              // Diagnostic: a fixed stage name + an identifier-shaped kind, never free text.
              `${data.stage}:${data.kind}`,
            ),
          );
        else resolve(data);
      };
      const request: OfficialRunRequest = {
        type: "RUN",
        runId,
        file,
        demoSha256: sha256,
        identity,
        sources: OFFICIAL_SOURCES,
        assets,
        includeParsed: options.includeParsed === true,
        digestsOnly: options.digestsOnly === true,
        memoryBudgetBytes:
          options.memoryBudgetBytes === undefined
            ? BROWSER_OFFICIAL_MEMORY_BUDGET_BYTES
            : options.memoryBudgetBytes,
        ...(options.transport ? { transport: options.transport } : {}),
        ...(options.input ? { input: options.input } : {}),
        ...(options.profile ? { profile: true } : {}),
        ...(options.labGcAfterCall ? { labGcAfterCall: true } : {}),
        ...(options.labPyGcAfterCall ? { labPyGcAfterCall: true } : {}),
        ...(options.labAccelSource ? { labAccelSource: options.labAccelSource } : {}),
        ...(options.labPreimport ? { labPreimport: true } : {}),
        ...(options.labPrefetch ? { labPrefetch: true } : {}),
        ...(options.labPrefetchWorkers ? { labPrefetchWorkers: options.labPrefetchWorkers } : {}),
        ...(options.labPrefetchWait ? { labPrefetchWait: options.labPrefetchWait } : {}),
        ...(options.instancePolicy ? { instancePolicy: options.instancePolicy } : {}),
      };
      current.postMessage(request);
    });
    const envelope = await buildBrowserOfficialEnvelope(
      message.json,
      { sha256, sizeBytes: file.size },
      {
        ...identity,
        officialSourcesDigest: sourcesDigest,
        runnerDigest: runner,
        wasmSha256: assets.wasmSha256,
        bindingSha256: assets.bindingSha256,
        pyodideVersion: PYODIDE_VERSION,
        contractVersion: BROWSER_OFFICIAL_CONTRACT_VERSION,
      },
    );
    return {
      envelope,
      runnerJson: options.includeParsed ? message.json : null,
      calls: message.calls,
      probes: message.probes ?? [],
      stageMemory,
      timings: { ...message.timings, hashMs },
      pyodideHeapBytes: message.pyodideHeapBytes,
      ...(message.lab ? { lab: message.lab } : {}),
    };
  } catch (error) {
    throw error instanceof ClientParserError ? error : new ClientParserError(codeOf(error));
  } finally {
    (worker as Worker | null)?.terminate();
    slot.release();
  }
}
