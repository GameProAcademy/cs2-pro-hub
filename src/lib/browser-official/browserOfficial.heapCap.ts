/**
 * Hard cap on the growth of Pyodide's linear memory (the Python heap).
 *
 * The bridge enforces the memory budget only at bridge boundaries; Python code that runs after
 * the last bridge call (the official parser's frame merges, the evidence digests) could still
 * grow the heap without bound, up to wasm32's 4 GiB. Emscripten decides every growth in
 * `_emscripten_resize_heap`, which compares the request against `getHeapMax()`. The pinned
 * pyodide.asm.mjs (314.0.8) defines it once as a constant; this patch makes it read
 * `Module.cs2proHeapMax` (set by the Worker after load), so a growth past the cap fails,
 * malloc returns NULL and CPython raises MemoryError, which the envelope maps to
 * CLIENT_WASM_MEMORY_FAILURE. With the property unset the behaviour is the upstream one.
 *
 * The patch is applied in memory to the VERIFIED upstream bytes (the pinned asset stays the
 * upstream file); the patched text has its own pin (PYODIDE_ASM_HEAP_CAP_SHA256), so any
 * drift of either side fails closed.
 */
export const PYODIDE_HEAP_MAX_ORIGINAL = "var getHeapMax=()=>4294901760;";
export const PYODIDE_HEAP_MAX_PATCHED =
  "var getHeapMax=()=>Module.cs2proHeapMax>0?Math.min(Module.cs2proHeapMax,4294901760):4294901760;";
/** wasm32 page size: the cap is rounded down to whole pages. */
export const WASM_PAGE_BYTES = 65_536;

export class HeapCapPatchError extends Error {}

export function patchPyodideHeapMax(source: string): string {
  const first = source.indexOf(PYODIDE_HEAP_MAX_ORIGINAL);
  if (first < 0 || source.indexOf(PYODIDE_HEAP_MAX_ORIGINAL, first + 1) >= 0)
    throw new HeapCapPatchError("getHeapMax definition not found exactly once");
  if (!source.includes("var Module=moduleArg;"))
    throw new HeapCapPatchError("Module binding not found");
  return (
    source.slice(0, first) +
    PYODIDE_HEAP_MAX_PATCHED +
    source.slice(first + PYODIDE_HEAP_MAX_ORIGINAL.length)
  );
}

/** Cap in bytes for a budget: whole pages, never below the heap already in use. */
export function heapCapFor(budgetBytes: number, currentHeapBytes: number): number {
  const pages = Math.floor(Math.max(budgetBytes, currentHeapBytes) / WASM_PAGE_BYTES);
  return pages * WASM_PAGE_BYTES;
}
