/// <reference lib="webworker" />
/**
 * P1.1 G8 — disposable step Worker: exactly ONE parser call, then the coordinator
 * terminates it. The WASM instance, its linear memory (which can only grow) and every
 * JS object of the call live in this Worker's context, so terminating it reclaims them
 * without waiting for the coordinator's garbage collector.
 *
 * Input: the isolated glue source (built by the coordinator from the SHA-verified
 * binding), the compiled WebAssembly.Module (or the verified bytes as a fallback), the
 * File (a handle, not its bytes) and the call. The demo is written into WASM memory in
 * 8 MiB blocks; no whole-file JS copy is made. Output: one STEP_RESULT or STEP_ERROR.
 * Errors cross the boundary only as a fixed kind plus an identifier-shaped name.
 */
import { fatalWasmErrorCode, parserErrorKind } from "./clientParser.errors";
import {
  CLIENT_GLUE_FACTORY_GLOBAL,
  preloadBlobIntoWasm,
  type IsolatedBindgen,
} from "./clientParser.wasmGlue";
import type { ClientStepRequest, ClientStepResponse } from "./clientParser.stepProtocol";
import {
  COMPACT_GRENADE_EXPORT,
  summarizeColumnTable,
  summarizeCompactColumnTable,
} from "./clientParser.columns";
import { CLIENT_GRENADE_SAMPLE_LIMIT } from "./clientParser.types";

type StepScope = typeof globalThis & {
  importScripts: (...urls: string[]) => void;
  [CLIENT_GLUE_FACTORY_GLOBAL]?: () => IsolatedBindgen;
};
const scope = globalThis as StepScope;
let used = false;

function post(message: ClientStepResponse) {
  scope.postMessage(message);
}

function memoryBytes(bindgen: IsolatedBindgen) {
  return bindgen.__gameproMemory().buffer.byteLength;
}

/** The artifact's own page probe (A9.1 build), read after the call; null if absent. */
function parserPages(bindgen: IsolatedBindgen): number[] | null {
  const probe = bindgen["a91MemoryProbe"];
  if (typeof probe !== "function") return null;
  try {
    return Array.from((probe as () => ArrayLike<number>)());
  } catch {
    return null;
  }
}

async function run(request: ClientStepRequest) {
  const startedAt = Date.now();
  const glueUrl = URL.createObjectURL(
    new Blob([request.glueSource], { type: "text/javascript;charset=utf-8" }),
  );
  try {
    scope.importScripts(glueUrl);
  } finally {
    URL.revokeObjectURL(glueUrl);
  }
  const factory = scope[CLIENT_GLUE_FACTORY_GLOBAL];
  if (typeof factory !== "function") throw new Error("GlueUnavailable");
  const module =
    request.module instanceof WebAssembly.Module
      ? request.module
      : await WebAssembly.compile(request.wasmBytes as ArrayBuffer);
  const bindgen = factory();
  await bindgen({ module_or_path: module });
  const instantiatedAt = Date.now();
  const wasmBytesAfterInstantiate = memoryBytes(bindgen);
  const preloaded = await preloadBlobIntoWasm(bindgen, request.file);
  const preloadedAt = Date.now();
  const wasmBytesAfterPreload = memoryBytes(bindgen);
  // P2: the grenade column table crosses from WASM in its compact transport (same
  // ParserInputs, same columns; typed arrays and string dictionaries instead of one JS
  // value per cell). The summary below is byte-identical to the per-cell one.
  const compact =
    request.summarize === "COLUMN_TABLE" &&
    request.api === "parseGrenadesColumns" &&
    typeof bindgen[COMPACT_GRENADE_EXPORT] === "function";
  const fn = bindgen[compact ? COMPACT_GRENADE_EXPORT : request.api];
  if (typeof fn !== "function") throw new Error("ExportMissing");
  const started = performance.now();
  const raw = (fn as (...input: unknown[]) => unknown)(preloaded, ...request.args);
  const durationMs = performance.now() - started;
  const callEndedAt = Date.now();
  const wasmMemoryBytes = memoryBytes(bindgen);
  const pages = parserPages(bindgen);
  // Column tables are summarized here: only names, counts, bounded samples and a digest
  // cross to the coordinator, never the multi-million-row table (G8).
  const value =
    request.summarize !== "COLUMN_TABLE"
      ? raw
      : compact
        ? summarizeCompactColumnTable(raw, CLIENT_GRENADE_SAMPLE_LIMIT)
        : (summarizeColumnTable(raw, CLIENT_GRENADE_SAMPLE_LIMIT) ?? raw);
  post({
    type: "STEP_RESULT",
    stepId: request.stepId,
    value,
    durationMs,
    wasmMemoryBytes,
    phases: {
      startedAt,
      instantiatedAt,
      wasmBytesAfterInstantiate,
      preloadedAt,
      wasmBytesAfterPreload,
      callEndedAt,
      wasmBytesAfterCall: wasmMemoryBytes,
      summarizedAt: Date.now(),
      parserPages: pages,
      transport: compact ? "COMPACT" : "VALUES",
    },
  });
}

scope.onmessage = (event: MessageEvent<ClientStepRequest>) => {
  const request = event.data;
  if (!request || request.type !== "STEP" || typeof request.stepId !== "string") return;
  // One call per Worker: a second request is refused instead of reusing grown memory.
  if (used) {
    post({ type: "STEP_ERROR", stepId: request.stepId, kind: "PROTOCOL", parserErrorKind: null });
    return;
  }
  used = true;
  run(request).catch((error: unknown) => {
    const fatal = fatalWasmErrorCode(error);
    post({
      type: "STEP_ERROR",
      stepId: request.stepId,
      kind:
        fatal === "CLIENT_WASM_MEMORY_FAILURE"
          ? "MEMORY"
          : fatal === "CLIENT_WASM_RUNTIME_TRAP"
            ? "TRAP"
            : "PARSER",
      parserErrorKind: parserErrorKind(error),
    });
  });
};
