import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PYODIDE_ASM_HEAP_CAP_SHA256, PYODIDE_RUNTIME_ASSETS } from "../browserOfficial.constants";
import {
  HeapCapPatchError,
  heapCapFor,
  patchPyodideHeapMax,
  PYODIDE_HEAP_MAX_ORIGINAL,
  PYODIDE_HEAP_MAX_PATCHED,
  WASM_PAGE_BYTES,
} from "../browserOfficial.heapCap";

const LAB_PYODIDE = process.env["PYODIDE_DIR"] ?? "/tmp/bp/node/node_modules/pyodide";

describe("Pyodide heap cap patch", () => {
  const module = (body: string) =>
    `async function _createPyodideModule(moduleArg={}){var moduleRtn;var Module=moduleArg;${body}}`;

  it("replaces the single getHeapMax definition and nothing else", () => {
    const source = module(`a();${PYODIDE_HEAP_MAX_ORIGINAL}b();`);
    const patched = patchPyodideHeapMax(source);
    expect(patched).toBe(module(`a();${PYODIDE_HEAP_MAX_PATCHED}b();`));
  });

  it("refuses a module where the definition is missing, repeated or Module is unbound", () => {
    expect(() => patchPyodideHeapMax(module("a();"))).toThrow(HeapCapPatchError);
    expect(() =>
      patchPyodideHeapMax(module(PYODIDE_HEAP_MAX_ORIGINAL + PYODIDE_HEAP_MAX_ORIGINAL)),
    ).toThrow(HeapCapPatchError);
    expect(() => patchPyodideHeapMax(PYODIDE_HEAP_MAX_ORIGINAL)).toThrow(HeapCapPatchError);
  });

  it("the patched getHeapMax honours the cap and falls back to the upstream limit", () => {
    const run = (cap: number | undefined) => {
      const getHeapMax = new Function(
        "Module",
        PYODIDE_HEAP_MAX_PATCHED + "return getHeapMax();",
      ) as (m: { cs2proHeapMax?: number }) => number;
      return getHeapMax(cap === undefined ? {} : { cs2proHeapMax: cap });
    };
    expect(run(undefined)).toBe(4294901760);
    expect(run(0)).toBe(4294901760);
    expect(run(1024 * WASM_PAGE_BYTES)).toBe(1024 * WASM_PAGE_BYTES);
    expect(run(8 * 1024 ** 3)).toBe(4294901760);
  });

  it("rounds the cap down to whole pages and never below the heap in use", () => {
    expect(heapCapFor(WASM_PAGE_BYTES * 10 + 5, 0)).toBe(WASM_PAGE_BYTES * 10);
    expect(heapCapFor(WASM_PAGE_BYTES, WASM_PAGE_BYTES * 40)).toBe(WASM_PAGE_BYTES * 40);
  });

  it.skipIf(!existsSync(`${LAB_PYODIDE}/pyodide.asm.mjs`))(
    "patching the pinned upstream pyodide.asm.mjs yields the pinned patched text",
    () => {
      const bytes = readFileSync(`${LAB_PYODIDE}/pyodide.asm.mjs`);
      const pin = PYODIDE_RUNTIME_ASSETS.find((a) => a.file === "pyodide.asm.mjs")!;
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(pin.sha256);
      const patched = patchPyodideHeapMax(new TextDecoder().decode(bytes));
      expect(createHash("sha256").update(new TextEncoder().encode(patched)).digest("hex")).toBe(
        PYODIDE_ASM_HEAP_CAP_SHA256,
      );
    },
  );
});
