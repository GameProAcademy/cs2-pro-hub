/**
 * P3/P4 — the synchronous `gpBridge` the demoparser2 shim calls from Python.
 *
 * Python cannot await, so every step here is synchronous:
 * - a FRESH WASM instance per call (the linear memory of a previous call is never reused
 *   and is released with its instance; same rule as the P1.1 step Workers);
 * - the demo is copied into that instance's memory in 8 MiB blocks read synchronously
 *   from its source (FileReaderSync on a File in the Worker, a file descriptor in Node).
 *   The JS heap never holds the whole demo;
 * - the parser export runs, its result is converted to plain JSON and the instance is
 *   dropped.
 *
 * The demo never crosses to Python: the shim only names an API and its arguments, and
 * every argument is validated here (types, bounds) before it reaches the parser.
 */
import { ClientParserError } from "@/lib/client-parser/clientParser.errors";
import { toPlainParserValue } from "@/lib/client-parser/clientParser.normalize";
import {
  CLIENT_DIRECT_READ_CHUNK_BYTES,
  type IsolatedBindgen,
} from "@/lib/client-parser/clientParser.wasmGlue";
import {
  BRIDGE_BINARY_EXPORTS,
  BRIDGE_LIMITS,
  BRIDGE_METHODS,
  type BridgeBinaryMethod,
  type BridgeMethod,
} from "./browserOfficial.constants";

export type InstancePolicy = "fresh" | "reuse" | "bounded";
export const DEFAULT_INSTANCE_POLICY: InstancePolicy = "bounded";

export interface OfficialBridgeHost {
  /** A fresh, initialized glue/instance (synchronous, e.g. factory() + initSync). */
  instantiate(): IsolatedBindgen;
  /** Reads [offset, offset + length) of the demo synchronously. */
  readDemoChunk(offset: number, length: number): Uint8Array;
  demoSize: number;
  now(): number;
  /** Throws when the run was cancelled (checked before every call and every block). */
  assertActive(): void;
  /** Current size of the Python (Pyodide) linear memory, for the call log. */
  pythonHeapBytes?(): number | null;
  /**
   * "stream" (default): the parser reads the demo through a JS source in bounded windows
   * (`<export>Stream`), so the demo is never copied whole into WASM memory. "preload": the
   * whole demo is copied into each fresh instance first (the P3 path; kept for A/B audits).
   */
  input?: "stream" | "preload";
  /**
   * Memory budget of the parser in this Worker: Python linear memory + the demoparser2
   * instance of the call. Checked when a call starts (Python memory alone) and when it
   * returns (both); over budget the call fails as "memory" (MemoryError in Python, which the
   * official parser re-raises): the run stops with CLIENT_WASM_MEMORY_FAILURE instead of
   * crashing the tab. Null/undefined = no budget (laboratory measurements).
   */
  memoryBudgetBytes?: number | null;
  /**
   * Laboratory measurement hook, called after every call once the instance is unreachable
   * (e.g. a forced GC where the engine exposes one). Dead instances otherwise keep their
   * linear memory until the engine's next GC (measured: docs/browser-parser/
   * PERFORMANCE_HARDENING_TRACKER.md, P1).
   */
  afterCall?(): void;
  /**
   * Lifetime of the demoparser2 instance (one call in flight at a time in every policy; a
   * failed call never hands its instance to the next call, since a trap leaves it undefined).
   * The parser keeps no state between calls (read-only regex cache, CS2_PROF counters,
   * laboratory stage probes), so every policy yields the same frames (verified on real demos).
   * - "fresh": a new instance per call; the old one is released to the engine's GC.
   * - "reuse": one instance for the whole run. Its memory never shrinks, so the run holds the
   *   high-water mark of every call (the ticks call) for its whole duration.
   * - "bounded": reuse only while the instance stays within BRIDGE_LIMITS.reuseInstanceBytes;
   *   a larger instance is released after its call, as in "fresh".
   * The default is chosen from the Chrome A/B in PERFORMANCE_HARDENING_TRACKER.md (P1).
   */
  instancePolicy?: InstancePolicy;
}

/** Exports that also exist as `<name>Stream(source, ...)` in the experimental artifact. */
const STREAM_EXPORTS = new Set<string>([
  "parseHeader",
  "parseEventFrame",
  "parseTicksFrame",
  "parseGrenadesFrame",
  "listGameEventsNormal",
  "listUpdatedFieldsNormal",
  "parsePlayerInfoFrame",
  "parseEventFrameBin",
  "parseEventFramesBin",
  "parseTicksFrameBin",
  "parseGrenadesFrameBin",
]);

export interface BridgeCallRecord {
  method: BridgeMethod | BridgeBinaryMethod;
  transport: "json" | "binary";
  eventName: string | null;
  /** Number of events read in one batched call (parseEventFrames), else null. */
  batchSize: number | null;
  durationMs: number;
  preloadMs: number;
  wasmMemoryBytes: number | null;
  resultChars: number;
  /** Bytes handed to Python by a binary call. */
  resultBytes: number;
  /** Pyodide linear memory when the call starts and when its result is returned. */
  pythonHeapBeforeBytes: number | null;
  pythonHeapAfterBytes: number | null;
  /** "stream" or "preload" (how the demo reached the parser). */
  input: "stream" | "preload";
  /** True when the call ran on the instance of an earlier call ("reuse" or "bounded"). */
  instanceReused: boolean;
  /** Streaming reader: reads, bytes read, resident window bytes, largest frame. */
  stream: { reads: number; bytesRead: number; windowBytes: number; largestFrame: number } | null;
  error: string | null;
  errorKind: "panic" | "memory" | "cancelled" | "value" | "io" | "error" | null;
}

export interface BridgeProbe {
  label: string;
  atMs: number;
  pythonHeapBytes: number | null;
}

export interface OfficialBridge {
  call(method: string, argsJson: string): string;
  /**
   * GPF1 transport: a Uint8Array holding a GPF1 frame, a GPB1 bundle, "GPU1" (this frame
   * has a column kind the binary writer does not encode: use `call`) or "GPE1" + JSON
   * {error, errorKind}.
   */
  callBinary(method: string, argsJson: string): Uint8Array;
  /** Laboratory memory probe called by the runner/shim at named points. */
  probe(label: string): void;
}

const LIMITS = {
  nameChars: 128,
  propCount: 4_096,
  tickCount: 5_000_000,
  playerCount: 256,
  argsChars: 64 * 1024 * 1024,
  errorChars: 500,
} as const;

class BridgeArgumentError extends Error {}

function strings(value: unknown, max: number, field: string): string[] {
  if (!Array.isArray(value) || value.length > max) throw new BridgeArgumentError(field);
  for (const item of value)
    if (typeof item !== "string" || item.length === 0 || item.length > LIMITS.nameChars)
      throw new BridgeArgumentError(field);
  return value as string[];
}

function optionalStrings(value: unknown, max: number, field: string): string[] | null {
  return value === null || value === undefined ? null : strings(value, max, field);
}

function ticks(value: unknown): Int32Array | null {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value) || value.length > LIMITS.tickCount)
    throw new BridgeArgumentError("ticks");
  const out = new Int32Array(value.length);
  value.forEach((tick, index) => {
    if (!Number.isInteger(tick) || tick < -1 || tick > 2_147_483_647)
      throw new BridgeArgumentError("ticks");
    out[index] = tick as number;
  });
  return out;
}

function players(value: unknown): string[] | null {
  const list = optionalStrings(value, LIMITS.playerCount, "players");
  if (list)
    for (const item of list) if (!/^\d{1,20}$/.test(item)) throw new BridgeArgumentError("players");
  return list;
}

/** JSON with non-finite floats tagged as {"$f": "nan" | "inf" | "-inf"} (the shim decodes them). */
export function encodeBridgeValue(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    typeof item === "number" && !Number.isFinite(item)
      ? { $f: Number.isNaN(item) ? "nan" : item > 0 ? "inf" : "-inf" }
      : item,
  );
}

function preload(
  bindgen: IsolatedBindgen,
  host: OfficialBridgeHost,
  read: (offset: number, length: number) => Uint8Array = (o, l) => host.readDemoChunk(o, l),
) {
  const length = host.demoSize;
  const ptr = bindgen.__gameproAllocFile(length);
  if (!Number.isSafeInteger(ptr) || ptr <= 0)
    throw new ClientParserError("CLIENT_WASM_MEMORY_FAILURE");
  for (let offset = 0; offset < length; offset += CLIENT_DIRECT_READ_CHUNK_BYTES) {
    host.assertActive();
    const want = Math.min(CLIENT_DIRECT_READ_CHUNK_BYTES, length - offset);
    const chunk = read(offset, want);
    // Re-read the buffer every block: a grow would detach an older view.
    new Uint8Array(bindgen.__gameproMemory().buffer, ptr + offset, want).set(chunk);
  }
  return { __gameproPreloaded: true as const, ptr, length };
}

/** Validates the arguments and returns them in export order (without the demo). */
function callArguments(method: BridgeMethod, args: Record<string, unknown>): unknown[] {
  switch (method) {
    case "parseHeader":
    case "listGameEventsNormal":
    case "listUpdatedFieldsNormal":
    case "parsePlayerInfoFrame":
      return [];
    case "parseEventFrame": {
      const name = args["event_name"];
      if (typeof name !== "string" || name.length === 0 || name.length > LIMITS.nameChars)
        throw new BridgeArgumentError("event_name");
      return [
        name,
        strings(args["player"] ?? [], LIMITS.propCount, "player"),
        strings(args["other"] ?? [], LIMITS.propCount, "other"),
      ];
    }
    case "parseTicksFrame":
      return [
        strings(args["props"], LIMITS.propCount, "props"),
        ticks(args["ticks"]),
        players(args["players"]),
      ];
    case "parseGrenadesFrame": {
      if (typeof args["grenades"] !== "boolean") throw new BridgeArgumentError("grenades");
      return [optionalStrings(args["extra"], LIMITS.propCount, "extra"), args["grenades"]];
    }
  }
}

function batchArguments(args: Record<string, unknown>): unknown[] {
  const names = strings(args["event_names"], BRIDGE_LIMITS.batchEvents, "event_names");
  if (names.length === 0) throw new BridgeArgumentError("event_names");
  return [
    names,
    strings(args["player"] ?? [], LIMITS.propCount, "player"),
    strings(args["other"] ?? [], LIMITS.propCount, "other"),
  ];
}

/** The host could not read the demo (not a property of the demo; ends the run). */
class HostReadError extends Error {
  constructor() {
    super("the demo could not be read by the host");
    this.name = "HostReadError";
  }
}

function errorKindOf(error: unknown, message: string): BridgeCallRecord["errorKind"] {
  const tagged = /^\[\[(value|panic)\]\]/.exec(message);
  if (tagged) return tagged[1] as "value" | "panic";
  if (error instanceof HostReadError) return "io";
  if (error instanceof ClientParserError)
    return error.code === "CLIENT_CANCELLED"
      ? "cancelled"
      : error.code === "CLIENT_WASM_MEMORY_FAILURE"
        ? "memory"
        : "error";
  if (
    error instanceof RangeError ||
    /out of memory|Maximum memory size|allocation failed/i.test(message)
  )
    return "memory";
  if (error instanceof WebAssembly.RuntimeError || /unreachable|RuntimeError/.test(message))
    return "panic";
  return "error";
}

function messageOf(error: unknown): string {
  return error instanceof BridgeArgumentError
    ? `invalid bridge argument: ${error.message}`
    : error instanceof Error
      ? `${error.name === "Error" ? "" : `${error.name}: `}${error.message}`
      : String(error);
}

const ENCODER = new TextEncoder();

export function createOfficialBridge(
  host: OfficialBridgeHost,
  records: BridgeCallRecord[],
  probes?: BridgeProbe[],
): OfficialBridge {
  const budget = host.memoryBudgetBytes ?? null;
  const overBudget = (bytes: number) => budget !== null && bytes > budget;
  const heap = () => {
    try {
      return host.pythonHeapBytes?.() ?? null;
    } catch {
      return null;
    }
  };
  const newRecord = (method: BridgeCallRecord["method"], transport: "json" | "binary") => {
    const record: BridgeCallRecord = {
      method,
      transport,
      eventName: null,
      batchSize: null,
      durationMs: 0,
      preloadMs: 0,
      wasmMemoryBytes: null,
      resultChars: 0,
      resultBytes: 0,
      pythonHeapBeforeBytes: heap(),
      pythonHeapAfterBytes: null,
      input: "preload",
      instanceReused: false,
      stream: null,
      error: null,
      errorKind: null,
    };
    records.push(record);
    return record;
  };
  const parseArgs = (argsJson: string) => {
    host.assertActive();
    if (typeof argsJson !== "string" || argsJson.length > LIMITS.argsChars)
      throw new BridgeArgumentError("args");
    const args = JSON.parse(argsJson) as Record<string, unknown>;
    if (!args || typeof args !== "object" || Array.isArray(args))
      throw new BridgeArgumentError("args");
    return args;
  };
  /**
   * One fresh instance and one export call; the instance is dropped afterwards. The demo
   * reaches the parser through a bounded streaming source (default) or is preloaded whole.
   */
  // A host read failure (file moved or changed, short read, I/O error) is sticky: this and
  // every later call fail as "io" (HostReadFailure in Python, a BaseException the official
  // parser does not catch), so a partly unreadable demo can never become "no data".
  let hostReadFailed = false;
  const readChunk = (offset: number, length: number): Uint8Array => {
    if (hostReadFailed) throw new HostReadError();
    let chunk: Uint8Array;
    try {
      chunk = host.readDemoChunk(offset, length);
    } catch {
      hostReadFailed = true;
      throw new HostReadError();
    }
    if (chunk.byteLength !== length) {
      hostReadFailed = true;
      throw new HostReadError();
    }
    return chunk;
  };
  // Memory of the demoparser2 instance of the call in progress (for the in-call budget).
  let activeMemory: (() => number) | null = null;
  const source = {
    size: host.demoSize,
    read(offset: number, length: number): Uint8Array {
      host.assertActive(); // a cancelled run stops inside the parse, at the next window
      // In-call budget: checked at every window read, i.e. while the parse runs.
      if (overBudget((heap() ?? 0) + (activeMemory?.() ?? 0)))
        throw new ClientParserError("CLIENT_WASM_MEMORY_FAILURE");
      return readChunk(offset, length);
    },
  };
  const policy: InstancePolicy = host.instancePolicy ?? DEFAULT_INSTANCE_POLICY;
  const reuse = policy !== "fresh";
  let kept: IsolatedBindgen | null = null;
  const invoke = (exportName: string, callArgs: unknown[], record: BridgeCallRecord) => {
    if (hostReadFailed) throw new HostReadError();
    if (overBudget(record.pythonHeapBeforeBytes ?? 0))
      throw new ClientParserError("CLIENT_WASM_MEMORY_FAILURE");
    record.instanceReused = reuse && kept !== null;
    let bindgen: IsolatedBindgen | null = (reuse && kept) || host.instantiate();
    kept = null; // a call that throws never hands its instance to the next call
    try {
      return invokeOn(bindgen, exportName, callArgs, record);
    } finally {
      bindgen = null;
    }
  };
  const invokeOn = (
    bindgen: IsolatedBindgen,
    exportName: string,
    callArgs: unknown[],
    record: BridgeCallRecord,
  ) => {
    const instance = bindgen;
    activeMemory = () => instance.__gameproMemory().buffer.byteLength;
    const exports = bindgen as unknown as Record<string, unknown>;
    const streamName = `${exportName}Stream`;
    const streaming = (host.input ?? "stream") === "stream" && STREAM_EXPORTS.has(exportName);
    const fn = exports[streaming ? streamName : exportName];
    if (typeof fn !== "function")
      throw new Error(`export missing from the WASM build: ${streaming ? streamName : exportName}`);
    let raw: unknown;
    if (streaming) {
      record.input = "stream";
      try {
        raw = (fn as (...input: unknown[]) => unknown)(source, ...callArgs);
      } finally {
        activeMemory = null;
        // Reader statistics of the instance (set when the parse returned, also on a parse
        // error; absent after a trap). Never allowed to replace the call's own error.
        try {
          const stats = (exports["streamStats"] as (() => ArrayLike<number>) | undefined)?.();
          if (stats && stats.length === 4 && Number(stats[0]) > 0)
            record.stream = {
              reads: Number(stats[0]),
              bytesRead: Number(stats[1]),
              windowBytes: Number(stats[2]),
              largestFrame: Number(stats[3]),
            };
        } catch {
          /* trapped instance: no statistics */
        }
      }
    } else {
      const preloadStart = host.now();
      const file = preload(bindgen, host, readChunk);
      record.preloadMs = host.now() - preloadStart;
      raw = (fn as (...input: unknown[]) => unknown)(file, ...callArgs);
    }
    record.wasmMemoryBytes = bindgen.__gameproMemory().buffer.byteLength;
    activeMemory = null;
    host.afterCall?.();
    if (overBudget((heap() ?? 0) + record.wasmMemoryBytes))
      throw new ClientParserError("CLIENT_WASM_MEMORY_FAILURE");
    // Kept for the next call only after every check of this call passed; a later failure of
    // the caller (result limits, conversion) drops it again in fail().
    if (
      policy === "reuse" ||
      (policy === "bounded" && record.wasmMemoryBytes <= BRIDGE_LIMITS.reuseInstanceBytes)
    )
      kept = bindgen;
    return raw;
  };
  const fail = (record: BridgeCallRecord, error: unknown) => {
    kept = null; // a failed call never hands its instance to the next call
    const message = messageOf(error);
    const tagged = /^\[\[(value|panic)\]\]/.exec(message);
    record.error = (tagged ? message.slice(tagged[0].length) : message).slice(0, LIMITS.errorChars);
    record.errorKind = errorKindOf(error, message);
    return { value: null, error: record.error, errorKind: record.errorKind };
  };
  return {
    call(method: string, argsJson: string): string {
      if (!(BRIDGE_METHODS as readonly string[]).includes(method))
        return JSON.stringify({
          value: null,
          error: `unsupported bridge method: ${String(method).slice(0, 64)}`,
          errorKind: "error",
        });
      const known = method as BridgeMethod;
      const record = newRecord(known, "json");
      const started = host.now();
      try {
        const args = parseArgs(argsJson);
        if (known === "parseEventFrame" && typeof args["event_name"] === "string")
          record.eventName = args["event_name"].slice(0, LIMITS.nameChars);
        const raw = invoke(known, callArguments(known, args), record);
        const text = encodeBridgeValue({ value: toPlainParserValue(raw), error: null });
        record.resultChars = text.length;
        if (text.length > BRIDGE_LIMITS.resultBytes)
          throw new ClientParserError("CLIENT_WASM_MEMORY_FAILURE");
        return text;
      } catch (error) {
        // The kind tells the shim which Python exception the native build would raise:
        // "panic" -> PanicException (a BaseException, like pyo3's), "memory" -> MemoryError
        // and "cancelled" -> KeyboardInterrupt (the official parser re-raises both, so the
        // run ends instead of recording "this stream has no data"), "error" -> Exception.
        return JSON.stringify(fail(record, error));
      } finally {
        record.durationMs = host.now() - started;
        record.pythonHeapAfterBytes = heap();
      }
    },
    callBinary(method: string, argsJson: string): Uint8Array {
      const errorBlob = (payload: unknown) => {
        const body = ENCODER.encode(JSON.stringify(payload));
        const out = new Uint8Array(4 + body.byteLength);
        out.set(ENCODER.encode("GPE1"), 0);
        out.set(body, 4);
        return out;
      };
      if (!Object.prototype.hasOwnProperty.call(BRIDGE_BINARY_EXPORTS, method))
        return errorBlob({
          error: `unsupported bridge method: ${String(method).slice(0, 64)}`,
          errorKind: "error",
        });
      const known = method as BridgeBinaryMethod;
      const record = newRecord(known, "binary");
      const started = host.now();
      try {
        const args = parseArgs(argsJson);
        let callArgs: unknown[];
        if (known === "parseEventFrames") {
          callArgs = batchArguments(args);
          record.batchSize = (callArgs[0] as string[]).length;
        } else {
          if (known === "parseEventFrame" && typeof args["event_name"] === "string")
            record.eventName = args["event_name"].slice(0, LIMITS.nameChars);
          callArgs = callArguments(known, args);
        }
        const raw = invoke(BRIDGE_BINARY_EXPORTS[known], callArgs, record);
        if (!(raw instanceof Uint8Array)) throw new Error("binary export returned no bytes");
        record.resultBytes = raw.byteLength;
        if (raw.byteLength > BRIDGE_LIMITS.resultBytes)
          throw new ClientParserError("CLIENT_WASM_MEMORY_FAILURE");
        return raw;
      } catch (error) {
        return errorBlob(fail(record, error));
      } finally {
        record.durationMs = host.now() - started;
        record.pythonHeapAfterBytes = heap();
      }
    },
    probe(label: string): void {
      if (!probes || probes.length >= 10_000) return;
      probes.push({ label: String(label).slice(0, 96), atMs: host.now(), pythonHeapBytes: heap() });
    },
  };
}
