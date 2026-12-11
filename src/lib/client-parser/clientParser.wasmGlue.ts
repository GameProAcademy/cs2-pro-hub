/**
 * P1.1 — isolated wasm-bindgen glue for "one fresh WASM instance per parser call" and
 * "read the demo straight into WASM memory in 8 MiB blocks".
 *
 * Why: wasm32 linear memory only grows, so one shared instance keeps the high-water mark
 * of every call; and the stock glue needs the whole demo as a JS Uint8Array, which it then
 * copies into WASM memory (two copies of the file). See P1_REPORT §5.
 *
 * How: the pinned binding text is first verified by SHA-256 (by the caller), then two
 * exact, fail-closed edits are applied:
 *   1. the whole binding is wrapped in a factory function, so evaluating it again yields
 *      an independent glue closure (and therefore an independent instance);
 *   2. `passArray8ToWasm0` accepts a "preloaded" marker whose bytes the caller already
 *      wrote into WASM memory with `__gameproAllocFile`. Ownership then passes to Rust
 *      exactly as for a normal call (the exported functions take `Vec<u8>`).
 *
 * This is NOT streaming: the parser still needs the complete demo as one contiguous
 * buffer. It only removes the extra JS copy. If the pinned binding ever changes, the
 * markers below no longer match and initialization fails with CLIENT_WASM_ARTIFACT_INVALID.
 */
import { ClientParserError } from "./clientParser.errors";

export const CLIENT_GLUE_FACTORY_GLOBAL = "__gameproDemoparser2Factory" as const;
export const CLIENT_DIRECT_READ_CHUNK_BYTES = 8 * 1024 * 1024;

export const CLIENT_GLUE_MARKERS = {
  header: "let wasm_bindgen;\n",
  passArray8:
    "    function passArray8ToWasm0(arg, malloc) {\n        const ptr = malloc(arg.length * 1, 1) >>> 0;\n",
  exports: "    wasm_bindgen = Object.assign(__wbg_init, { initSync }, __exports);\n",
} as const;

function replaceOnce(source: string, marker: string, replacement: string): string {
  const first = source.indexOf(marker);
  if (first < 0 || source.indexOf(marker, first + marker.length) >= 0)
    throw new ClientParserError("CLIENT_WASM_ARTIFACT_INVALID");
  return source.slice(0, first) + replacement + source.slice(first + marker.length);
}

/** Pure text transform; the caller must have verified the binding hash first. */
export function buildIsolatedGlueSource(bindingText: string): string {
  let source = replaceOnce(bindingText, CLIENT_GLUE_MARKERS.header, "");
  source = replaceOnce(
    source,
    CLIENT_GLUE_MARKERS.passArray8,
    "    function passArray8ToWasm0(arg, malloc) {\n" +
      "        if (arg !== null && typeof arg === 'object' && arg.__gameproPreloaded === true) {\n" +
      "            WASM_VECTOR_LEN = arg.length;\n" +
      "            return arg.ptr;\n" +
      "        }\n" +
      "        const ptr = malloc(arg.length * 1, 1) >>> 0;\n",
  );
  source = replaceOnce(
    source,
    CLIENT_GLUE_MARKERS.exports,
    "    wasm_bindgen = Object.assign(__wbg_init, { initSync }, __exports, {\n" +
      "        __gameproAllocFile: (length) => wasm.__wbindgen_malloc(length, 1) >>> 0,\n" +
      "        __gameproMemory: () => wasm.memory,\n" +
      "    });\n",
  );
  return (
    `globalThis.${CLIENT_GLUE_FACTORY_GLOBAL} = function () {\n` +
    "let wasm_bindgen;\n" +
    source +
    "\nreturn wasm_bindgen;\n};\n"
  );
}

export interface IsolatedBindgen {
  (init: { module_or_path: WebAssembly.Module }): Promise<unknown>;
  __gameproAllocFile: (length: number) => number;
  __gameproMemory: () => WebAssembly.Memory;
  [api: string]: unknown;
}

export interface PreloadedDemo {
  readonly __gameproPreloaded: true;
  readonly ptr: number;
  readonly length: number;
}

/**
 * Copies a Blob into a fresh allocation inside the instance's linear memory, 8 MiB at
 * a time. The JS side never holds more than one block. Returns the marker to pass as the
 * `file` argument of exactly one parser call (Rust takes ownership and frees it).
 */
export async function preloadBlobIntoWasm(
  bindgen: IsolatedBindgen,
  blob: Blob,
  assertActive: () => void = () => {},
): Promise<PreloadedDemo> {
  const length = blob.size;
  const ptr = bindgen.__gameproAllocFile(length);
  if (!Number.isSafeInteger(ptr) || ptr <= 0)
    throw new ClientParserError("CLIENT_WASM_MEMORY_FAILURE");
  for (let offset = 0; offset < length; offset += CLIENT_DIRECT_READ_CHUNK_BYTES) {
    assertActive();
    const end = Math.min(offset + CLIENT_DIRECT_READ_CHUNK_BYTES, length);
    const chunk = new Uint8Array(await blob.slice(offset, end).arrayBuffer());
    if (chunk.byteLength !== end - offset) throw new ClientParserError("CLIENT_DEMO_INVALID");
    // Re-read the buffer every block: a grow elsewhere would detach an older view.
    new Uint8Array(bindgen.__gameproMemory().buffer, ptr + offset, chunk.byteLength).set(chunk);
  }
  return { __gameproPreloaded: true, ptr, length };
}
