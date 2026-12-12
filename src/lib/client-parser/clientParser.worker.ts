/// <reference lib="webworker" />
/**
 * Browser parser Worker (dev-only POC; the service refuses production use).
 *
 * P1.1: the Worker is a thin host around clientParser.execution.ts:
 * - INIT verifies the pinned binding and WASM by SHA-256, builds the isolated glue
 *   (clientParser.wasmGlue.ts) and compiles the module once;
 * - every parser call gets a fresh WASM instance whose memory receives the demo in
 *   8 MiB blocks (no whole-file JS copy), and the instance is dropped afterwards;
 * - only the bounded envelope leaves the Worker (never full tables);
 * - COMPLETE and PARTIAL are separate events; failures carry a stage.
 */
import {
  CLIENT_PARSER_ARTIFACT_PROVENANCE,
  CLIENT_REQUIRED_RUNTIME_EXPORTS,
  inspectRuntimeSurface,
  trustedRuntimeUrl,
} from "./clientParser.runtime";
import { sha256Hex, sha256Text } from "./clientParser.hash";
import { buildClientParserManifest } from "./clientParser.manifest";
import type {
  ClientParserCommand,
  ClientParserWorkerEvent,
  ClientParserStage,
} from "./clientParser.protocol";
import { CLIENT_DEMO_MAX_BYTES, type ClientParserErrorCode } from "./clientParser.types";
import { isValidDemoParserCapability } from "./clientParser.input";
import { ClientParserError, fatalWasmErrorCode } from "./clientParser.errors";
import {
  buildIsolatedGlueSource,
  CLIENT_GLUE_FACTORY_GLOBAL,
  type IsolatedBindgen,
} from "./clientParser.wasmGlue";
import { executeClientParse, type ClientParserApi } from "./clientParser.execution";
import { ClientStepRunner } from "./clientParser.stepProtocol";
import { CLIENT_PARSE_TIMEOUT_MS } from "./clientParser.types";

type WorkerScope = typeof globalThis & {
  importScripts: (...urls: string[]) => void;
  [CLIENT_GLUE_FACTORY_GLOBAL]?: () => IsolatedBindgen;
};

const scope = globalThis as WorkerScope;
let factory: (() => IsolatedBindgen) | null = null;
let module: WebAssembly.Module | null = null;
let glueSource: string | null = null;
let verifiedWasmBytes: ArrayBuffer | null = null;
/** The step Worker of the request being parsed (at most one exists at a time). */
let activeRunner: ClientStepRunner | null = null;
const cancelEmitted = new Set<string>();
let wasmLoadMs = 0;
let runtimeSurface: ReturnType<typeof inspectRuntimeSurface> | null = null;
let artifact = CLIENT_PARSER_ARTIFACT_PROVENANCE;
const cancelled = new Set<string>();

function emit(event: ClientParserWorkerEvent) {
  scope.postMessage(event);
}

const KNOWN_STAGES: readonly string[] = [
  "INIT",
  "LOADING_WASM",
  "WASM_READY",
  "READING_FILE",
  "PARSING_HEADER",
  "DISCOVERING_EVENTS",
  "PARSING_EVENTS",
  "PARSING_TICKS",
  "BUILDING_RESULT",
  "BUILDING_MANIFEST",
];

function errorCode(error: unknown): ClientParserErrorCode {
  if (error instanceof ClientParserError) return error.code;
  const fatal = fatalWasmErrorCode(error);
  if (fatal) return fatal;
  return module ? "CLIENT_PARSE_FAILED" : "CLIENT_PARSER_UNAVAILABLE";
}

function errorStage(error: unknown): ClientParserStage | null {
  const stage = error instanceof ClientParserError ? error.stage : null;
  return stage && KNOWN_STAGES.includes(stage) ? (stage as ClientParserStage) : null;
}

async function newInstance(): Promise<IsolatedBindgen> {
  if (!factory || !module) throw new ClientParserError("CLIENT_PARSER_UNAVAILABLE");
  const bindgen = factory();
  await bindgen({ module_or_path: module });
  return bindgen;
}

async function initialize(command: Extract<ClientParserCommand, { type: "INIT" }>) {
  const started = performance.now();
  emit({
    type: "PROGRESS",
    requestId: command.requestId,
    stage: "LOADING_WASM",
    progress: 0,
    elapsedMs: 0,
  });
  const baseUrl = scope.location.href;
  const scriptUrl = trustedRuntimeUrl(command.scriptUrl, baseUrl);
  const wasmUrl = trustedRuntimeUrl(command.wasmUrl, baseUrl);
  if (!scriptUrl || !wasmUrl)
    throw new ClientParserError("CLIENT_PARSER_UNAVAILABLE", "LOADING_WASM");
  if (!/^[0-9a-f]{64}$/.test(command.expectedBindingSha256 ?? ""))
    throw new ClientParserError("CLIENT_WASM_INTEGRITY_MISMATCH", "LOADING_WASM");
  if (!/^[0-9a-f]{64}$/.test(command.expectedWasmSha256 ?? ""))
    throw new ClientParserError("CLIENT_WASM_INTEGRITY_MISMATCH", "LOADING_WASM");
  const [bindingResponse, wasmResponse] = await Promise.all([fetch(scriptUrl), fetch(wasmUrl)]);
  if (!bindingResponse.ok || !wasmResponse.ok)
    throw new ClientParserError("CLIENT_WASM_LOAD_FAILED", "LOADING_WASM");
  const [bindingText, wasmBytes] = await Promise.all([
    bindingResponse.text(),
    wasmResponse.arrayBuffer(),
  ]);
  const bindingSha256 = sha256Text(bindingText);
  const wasmBinarySha256 = sha256Hex(new Uint8Array(wasmBytes));
  if (
    bindingSha256 !== command.expectedBindingSha256 ||
    wasmBinarySha256 !== command.expectedWasmSha256
  )
    throw new ClientParserError("CLIENT_WASM_INTEGRITY_MISMATCH", "LOADING_WASM");
  // Only after the hash check: the glue text is now the pinned one.
  const isolated = buildIsolatedGlueSource(bindingText);
  glueSource = isolated;
  verifiedWasmBytes = wasmBytes;
  const glueUrl = URL.createObjectURL(
    new Blob([isolated], { type: "text/javascript;charset=utf-8" }),
  );
  try {
    scope.importScripts(glueUrl);
  } finally {
    URL.revokeObjectURL(glueUrl);
  }
  const candidate = scope[CLIENT_GLUE_FACTORY_GLOBAL];
  if (typeof candidate !== "function")
    throw new ClientParserError("CLIENT_WASM_LOAD_FAILED", "LOADING_WASM");
  try {
    module = await WebAssembly.compile(wasmBytes);
  } catch {
    throw new ClientParserError("CLIENT_WASM_INIT_FAILED", "LOADING_WASM");
  }
  factory = candidate;
  let probe: IsolatedBindgen | null = null;
  try {
    probe = await newInstance();
  } catch (error) {
    factory = null;
    module = null;
    const fatal = fatalWasmErrorCode(error);
    throw new ClientParserError(fatal ?? "CLIENT_WASM_INIT_FAILED", "LOADING_WASM");
  }
  runtimeSurface = inspectRuntimeSurface(probe as unknown as Record<string, unknown>);
  probe = null;
  if (
    !CLIENT_REQUIRED_RUNTIME_EXPORTS.every((name) => runtimeSurface?.observedExports.includes(name))
  )
    throw new ClientParserError("CLIENT_WASM_EXPORTS_MISSING", "LOADING_WASM");
  artifact = {
    ...CLIENT_PARSER_ARTIFACT_PROVENANCE,
    bindingUrl: scriptUrl,
    wasmUrl,
    wasmBindingSha256: bindingSha256,
    wasmBinarySha256,
    artifactSize: wasmBytes.byteLength,
    status: "VERIFIED",
  };
  wasmLoadMs = performance.now() - started;
  emit({ type: "READY", requestId: command.requestId, wasmLoadMs });
}

async function parse(command: Extract<ClientParserCommand, { type: "PARSE" }>) {
  const started = performance.now();
  if (!factory || !module || !runtimeSurface)
    throw new ClientParserError("CLIENT_PARSER_UNAVAILABLE", "READING_FILE");
  const { file, authorization } = command;
  if (!isValidDemoParserCapability(command.capability))
    throw new ClientParserError("CLIENT_PARSER_UNAVAILABLE", "READING_FILE");
  if (
    !file.name.toLowerCase().endsWith(".dem") ||
    file.size < 1 ||
    authorization.filename !== file.name
  )
    throw new ClientParserError("CLIENT_DEMO_INVALID", "READING_FILE");
  if (file.size > CLIENT_DEMO_MAX_BYTES)
    throw new ClientParserError("CLIENT_DEMO_TOO_LARGE", "READING_FILE");
  if (
    authorization.authorizedDemo !== true ||
    authorization.provenance !== "LOCAL_USER_SELECTION" ||
    authorization.source !== "LOCAL_FILE" ||
    authorization.sizeBytes !== file.size ||
    !/^[0-9a-f]{64}$/.test(authorization.sha256) ||
    !authorization.authorizationRef ||
    !authorization.receivedAt ||
    !Number.isFinite(command.hashDurationMs) ||
    command.hashDurationMs < 0
  )
    throw new ClientParserError("CLIENT_DEMO_INVALID", "READING_FILE");
  const assertActive = () => {
    if (cancelled.has(command.requestId)) throw new ClientParserError("CLIENT_CANCELLED");
  };
  // P1.1 G8: every parser call runs in its own disposable step Worker (one at a time),
  // terminated afterwards on every path, so its WASM memory is reclaimed deterministically.
  const runner = new ClientStepRunner({
    createWorker: () =>
      new Worker(new URL("./clientParser.step.worker.ts", import.meta.url), {
        name: "gamepro-client-parser-step",
      }) as unknown as import("./clientParser.stepProtocol").StepWorkerLike,
    timeoutMs: CLIENT_PARSE_TIMEOUT_MS,
  });
  activeRunner = runner;
  let result;
  try {
    result = await executeClientParse(
      {
        async call(api: ClientParserApi, args: unknown[]) {
          if (!glueSource) throw new ClientParserError("CLIENT_PARSER_UNAVAILABLE");
          assertActive();
          const outcome = await runner.run({
            glueSource,
            module,
            wasmBytes: verifiedWasmBytes,
            file,
            api,
            args,
            // G8: the full grenade table is summarized inside the step Worker.
            ...(api === "parseGrenadesColumns" ? { summarize: "COLUMN_TABLE" as const } : {}),
          });
          return {
            value: outcome.value,
            durationMs: outcome.durationMs,
            wasmMemoryBytes: outcome.wasmMemoryBytes,
          };
        },
        progress(stage, value) {
          emit({
            type: "PROGRESS",
            requestId: command.requestId,
            stage,
            progress: value,
            elapsedMs: performance.now() - started,
          });
        },
        assertActive,
        now: () => performance.now(),
      },
      {
        file: { name: file.name, size: file.size, lastModified: file.lastModified },
        authorization,
        hashDurationMs: command.hashDurationMs,
        wasmLoadMs,
        runtimeSurface,
        artifact,
      },
    );
  } finally {
    runner.abort();
    if (activeRunner === runner) activeRunner = null;
  }
  result.performance.stepWorkers = { ...runner.stats };
  emit({
    type: "PROGRESS",
    requestId: command.requestId,
    stage: "BUILDING_MANIFEST",
    progress: 0.96,
    elapsedMs: performance.now() - started,
  });
  const manifest = buildClientParserManifest(result);
  const envelope = { result, manifest };
  emit(
    result.processingStatus === "COMPLETE"
      ? { type: "COMPLETE", requestId: command.requestId, envelope }
      : { type: "PARTIAL", requestId: command.requestId, envelope },
  );
}

scope.addEventListener("message", (event: MessageEvent<ClientParserCommand>) => {
  const command = event.data;
  if (!command || typeof command !== "object" || typeof command.requestId !== "string") return;
  if (command.type === "CANCEL") {
    // Checked between parser calls; a running WASM call is stopped by Worker.terminate().
    cancelled.add(command.requestId);
    // The coordinator is never blocked by WASM, so cancellation terminates the running step now.
    activeRunner?.abort();
    cancelEmitted.add(command.requestId);
    emit({ type: "CANCELLED", requestId: command.requestId });
    return;
  }
  const task =
    command.type === "INIT"
      ? initialize(command)
      : command.type === "PARSE"
        ? parse(command)
        : Promise.reject(new ClientParserError("CLIENT_WORKER_FAILED"));
  void task
    .catch((error: unknown) => {
      const code = errorCode(error);
      if (code === "CLIENT_CANCELLED") {
        // Exactly one CANCELLED per request.
        if (!cancelEmitted.has(command.requestId))
          emit({ type: "CANCELLED", requestId: command.requestId });
      } else emit({ type: "ERROR", requestId: command.requestId, code, stage: errorStage(error) });
    })
    .finally(() => {
      cancelled.delete(command.requestId);
      cancelEmitted.delete(command.requestId);
    });
});
