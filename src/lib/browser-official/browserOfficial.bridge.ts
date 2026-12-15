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
import { BRIDGE_METHODS, type BridgeMethod } from "./browserOfficial.constants";

export interface OfficialBridgeHost {
  /** A fresh, initialized glue/instance (synchronous, e.g. factory() + initSync). */
  instantiate(): IsolatedBindgen;
  /** Reads [offset, offset + length) of the demo synchronously. */
  readDemoChunk(offset: number, length: number): Uint8Array;
  demoSize: number;
  now(): number;
  /** Throws when the run was cancelled (checked before every call and every block). */
  assertActive(): void;
}

export interface BridgeCallRecord {
  method: BridgeMethod;
  eventName: string | null;
  durationMs: number;
  preloadMs: number;
  wasmMemoryBytes: number | null;
  resultChars: number;
  error: string | null;
  errorKind: "panic" | "memory" | "cancelled" | "value" | "error" | null;
}

export interface OfficialBridge {
  call(method: string, argsJson: string): string;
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

function preload(bindgen: IsolatedBindgen, host: OfficialBridgeHost) {
  const length = host.demoSize;
  const ptr = bindgen.__gameproAllocFile(length);
  if (!Number.isSafeInteger(ptr) || ptr <= 0)
    throw new ClientParserError("CLIENT_WASM_MEMORY_FAILURE");
  for (let offset = 0; offset < length; offset += CLIENT_DIRECT_READ_CHUNK_BYTES) {
    host.assertActive();
    const want = Math.min(CLIENT_DIRECT_READ_CHUNK_BYTES, length - offset);
    const chunk = host.readDemoChunk(offset, want);
    if (chunk.byteLength !== want) throw new ClientParserError("CLIENT_DEMO_INVALID");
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

export function createOfficialBridge(
  host: OfficialBridgeHost,
  records: BridgeCallRecord[],
): OfficialBridge {
  return {
    call(method: string, argsJson: string): string {
      if (!(BRIDGE_METHODS as readonly string[]).includes(method))
        return JSON.stringify({
          value: null,
          error: `unsupported bridge method: ${String(method).slice(0, 64)}`,
          errorKind: "error",
        });
      const known = method as BridgeMethod;
      const record: BridgeCallRecord = {
        method: known,
        eventName: null,
        durationMs: 0,
        preloadMs: 0,
        wasmMemoryBytes: null,
        resultChars: 0,
        error: null,
        errorKind: null,
      };
      records.push(record);
      const started = host.now();
      try {
        host.assertActive();
        if (typeof argsJson !== "string" || argsJson.length > LIMITS.argsChars)
          throw new BridgeArgumentError("args");
        const args = JSON.parse(argsJson) as Record<string, unknown>;
        if (!args || typeof args !== "object" || Array.isArray(args))
          throw new BridgeArgumentError("args");
        if (known === "parseEventFrame" && typeof args["event_name"] === "string")
          record.eventName = args["event_name"].slice(0, LIMITS.nameChars);
        const callArgs = callArguments(known, args);
        let bindgen: IsolatedBindgen | null = host.instantiate();
        const fn = bindgen[known];
        if (typeof fn !== "function")
          throw new Error(`export missing from the WASM build: ${known}`);
        const preloadStart = host.now();
        const file = preload(bindgen, host);
        record.preloadMs = host.now() - preloadStart;
        const raw = (fn as (...input: unknown[]) => unknown)(file, ...callArgs);
        record.wasmMemoryBytes = bindgen.__gameproMemory().buffer.byteLength;
        bindgen = null; // the instance and its linear memory become unreachable here
        const text = encodeBridgeValue({ value: toPlainParserValue(raw), error: null });
        record.resultChars = text.length;
        return text;
      } catch (error) {
        // The kind tells the shim which Python exception the native build would raise:
        // "panic" -> PanicException (a BaseException, like pyo3's), "memory" -> MemoryError
        // and "cancelled" -> KeyboardInterrupt (the official parser re-raises both, so the
        // run ends instead of recording "this stream has no data"), "error" -> Exception.
        const message =
          error instanceof BridgeArgumentError
            ? `invalid bridge argument: ${error.message}`
            : error instanceof Error
              ? `${error.name === "Error" ? "" : `${error.name}: `}${error.message}`
              : String(error);
        const tagged = /^\[\[(value|panic)\]\]/.exec(message);
        record.error = (tagged ? message.slice(tagged[0].length) : message).slice(
          0,
          LIMITS.errorChars,
        );
        const kind = tagged
          ? (tagged[1] as "value" | "panic")
          : error instanceof ClientParserError
            ? error.code === "CLIENT_CANCELLED"
              ? "cancelled"
              : error.code === "CLIENT_WASM_MEMORY_FAILURE"
                ? "memory"
                : "error"
            : error instanceof RangeError ||
                /out of memory|Maximum memory size|allocation failed/i.test(message)
              ? "memory"
              : error instanceof WebAssembly.RuntimeError ||
                  /unreachable|RuntimeError/.test(message)
                ? "panic"
                : "error";
        record.errorKind = kind;
        return JSON.stringify({ value: null, error: record.error, errorKind: kind });
      } finally {
        record.durationMs = host.now() - started;
      }
    },
  };
}
