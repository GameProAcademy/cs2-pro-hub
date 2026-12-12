/**
 * P1.1 Frente A/D — the committed 0.42.2 artifact, its manifest, and the isolated glue
 * (fresh instance per call, demo bytes written straight into WASM memory).
 * Runs the real pinned WASM on synthetic, invalid bytes only: no DEM, no parity claim.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  buildIsolatedGlueSource,
  CLIENT_DIRECT_READ_CHUNK_BYTES,
  CLIENT_GLUE_FACTORY_GLOBAL,
  CLIENT_GLUE_MARKERS,
  preloadBlobIntoWasm,
  type IsolatedBindgen,
} from "../clientParser.wasmGlue";
import {
  CLIENT_PARSER_ARTIFACT_PROVENANCE,
  CLIENT_REQUIRED_RUNTIME_EXPORTS,
  CLIENT_WASM_BINARY_BYTES,
  CLIENT_WASM_BINARY_SHA256,
  CLIENT_WASM_BINARY_URL,
  CLIENT_WASM_BINDING_SHA256,
  CLIENT_WASM_BINDING_URL,
  inspectRuntimeSurface,
} from "../clientParser.runtime";
import { CLIENT_PARSER_BUILD_IDENTITY, CLIENT_PARSER_VERSION } from "../clientParser.types";

const publicFile = (path: string) => new URL(`../../../../public${path}`, import.meta.url);
const bindingText = readFileSync(publicFile(CLIENT_WASM_BINDING_URL), "utf8");
const wasmBytes = readFileSync(publicFile(CLIENT_WASM_BINARY_URL));
const manifest = JSON.parse(
  readFileSync(publicFile("/client-parser/demoparser2/0.42.2/artifact-manifest.json"), "utf8"),
);
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function loadFactory(): () => IsolatedBindgen {
  const context = vm.createContext({
    crypto: globalThis.crypto,
    TextDecoder,
    TextEncoder,
    WebAssembly,
    console,
    // Same-realm intrinsics, as in a Worker: the glue checks Object.prototype.
    Object,
    Array,
    Uint8Array,
    Error,
  });
  context["globalThis"] = context;
  context["self"] = context;
  vm.runInContext(buildIsolatedGlueSource(bindingText), context);
  return context[CLIENT_GLUE_FACTORY_GLOBAL] as () => IsolatedBindgen;
}

describe("P1.1 committed WASM artifact", () => {
  it("serves the 0.42.2 bytes the runtime and the manifest pin", () => {
    expect(sha256(bindingText)).toBe(CLIENT_WASM_BINDING_SHA256);
    expect(sha256(wasmBytes)).toBe(CLIENT_WASM_BINARY_SHA256);
    expect(wasmBytes.byteLength).toBe(CLIENT_WASM_BINARY_BYTES);
    expect(manifest.binding).toMatchObject({ sha256: CLIENT_WASM_BINDING_SHA256 });
    expect(manifest.wasm).toMatchObject({
      sha256: CLIENT_WASM_BINARY_SHA256,
      bytes: CLIENT_WASM_BINARY_BYTES,
    });
    expect(manifest).toMatchObject({
      sourceTag: "v0.42.2",
      sourceCommit: CLIENT_PARSER_ARTIFACT_PROVENANCE.sourceCommit,
      toolchain: { rustc: "1.91.1", "wasm-pack": "0.13.1", "wasm-bindgen": "0.2.100" },
    });
    expect(CLIENT_PARSER_VERSION).toBe("0.42.2");
    expect(CLIENT_PARSER_BUILD_IDENTITY).toContain(manifest.sourceCommit);
  });

  it("is not the stale 0.42.0 prebuilt (P1-F1)", () => {
    const stale = readFileSync(publicFile("/client-parser/demoparser2/0.42.0/demoparser2_bg.wasm"));
    expect(sha256(stale)).toBe("43c57d499e0acf126bc318b6b552082bf3dfe476b1208efadd922ef2326e8c4f");
    expect(CLIENT_WASM_BINARY_SHA256).not.toBe(sha256(stale));
    expect(CLIENT_WASM_BINARY_URL).not.toContain("0.42.0");
  });

  it("exports every call the browser pipeline makes", () => {
    for (const name of CLIENT_REQUIRED_RUNTIME_EXPORTS)
      expect(bindingText).toContain(`__exports.${name} = function`);
    // The evidence-envelope runtime has no `parsePlayerInfo` (identity stays SERVER).
    // P3 adds `parsePlayerInfoFrame` for the official-pipeline runner only; the envelope
    // never calls it (CLIENT_REQUIRED_RUNTIME_EXPORTS, playerInventoryFromRuntime).
    expect(bindingText).not.toContain("__exports.parsePlayerInfo = function");
    expect(bindingText).toContain("__exports.parsePlayerInfoFrame = function");
    expect(CLIENT_REQUIRED_RUNTIME_EXPORTS as readonly string[]).not.toContain("parsePlayerInfoFrame");
  });

  it("declares exactly the exports of the committed binding (P3 frames included)", () => {
    const exported = [...bindingText.matchAll(/__exports\.([A-Za-z0-9_]+) = function/g)]
      .map((match) => match[1])
      .sort();
    expect(manifest.declaredExports).toEqual(exported);
    for (const name of [
      "parseEventFrame",
      "parseTicksFrame",
      "parseGrenadesFrame",
      "parsePlayerInfoFrame",
      "listUpdatedFieldsNormal",
      "listGameEventsNormal",
    ])
      expect(exported).toContain(name);
    expect(manifest.patches.p3Wrapper.parserCoreTouched).toBe(false);
  });
});

describe("P1.1 isolated glue", () => {
  it("finds every marker exactly once in the pinned binding", () => {
    for (const marker of Object.values(CLIENT_GLUE_MARKERS))
      expect(bindingText.split(marker)).toHaveLength(2);
  });

  it("fails closed when the binding changes", () => {
    expect(() =>
      buildIsolatedGlueSource(bindingText.replace("passArray8ToWasm0(arg, malloc) {", "x() {")),
    ).toThrow("CLIENT_WASM_ARTIFACT_INVALID");
    expect(() => buildIsolatedGlueSource(bindingText + CLIENT_GLUE_MARKERS.exports)).toThrow(
      "CLIENT_WASM_ARTIFACT_INVALID",
    );
  });

  it("creates independent instances with separate linear memories", async () => {
    const factory = loadFactory();
    const module = new WebAssembly.Module(wasmBytes);
    const first = factory();
    const second = factory();
    await first({ module_or_path: module });
    await second({ module_or_path: module });
    expect(first.__gameproMemory()).not.toBe(second.__gameproMemory());
    expect(inspectRuntimeSurface(first as unknown as Record<string, unknown>).minimumReady).toBe(
      true,
    );
  });

  it("writes a Blob into WASM memory in 8 MiB blocks and hands it to the real parser", async () => {
    const factory = loadFactory();
    const module = new WebAssembly.Module(wasmBytes);
    const bindgen = factory();
    await bindgen({ module_or_path: module });
    const size = CLIENT_DIRECT_READ_CHUNK_BYTES * 2 + 17;
    const bytes = new Uint8Array(size);
    for (let i = 0; i < size; i += 1) bytes[i] = (i * 31) & 0xff;
    const preloaded = await preloadBlobIntoWasm(bindgen, new Blob([bytes]));
    expect(preloaded.length).toBe(size);
    const view = new Uint8Array(bindgen.__gameproMemory().buffer, preloaded.ptr, size);
    expect(Buffer.from(view).equals(Buffer.from(bytes))).toBe(true);
    // Not a demo: the real parser must reject it with an error, never a fabricated header.
    const parseHeader = bindgen["parseHeader"] as (file: unknown) => unknown;
    expect(() => parseHeader(preloaded)).toThrow();
  });

  it("stops preloading when cancelled", async () => {
    const factory = loadFactory();
    const bindgen = factory();
    await bindgen({ module_or_path: new WebAssembly.Module(wasmBytes) });
    let checks = 0;
    await expect(
      preloadBlobIntoWasm(
        bindgen,
        new Blob([new Uint8Array(CLIENT_DIRECT_READ_CHUNK_BYTES * 2)]),
        () => {
          checks += 1;
          if (checks > 1) throw new Error("CLIENT_CANCELLED");
        },
      ),
    ).rejects.toThrow("CLIENT_CANCELLED");
  });

  it("P2: reuses one buffer through a BYOB reader and never slices the Blob", async () => {
    const bindgen = loadFactory()();
    await bindgen({ module_or_path: new WebAssembly.Module(wasmBytes) });
    const size = CLIENT_DIRECT_READ_CHUNK_BYTES + 4099;
    const bytes = new Uint8Array(size);
    for (let i = 0; i < size; i += 1) bytes[i] = (i * 7 + 3) & 0xff;
    const requestedBuffers: number[] = [];
    let offset = 0;
    const blob = {
      size,
      slice: () => {
        throw new Error("slice must not be used when BYOB is available");
      },
      stream: () =>
        new ReadableStream({
          type: "bytes",
          pull(controller) {
            const request = controller.byobRequest;
            if (!request?.view) throw new Error("expected a BYOB request");
            if (offset >= size) {
              controller.close();
              request.respond(0);
              return;
            }
            const view = request.view as Uint8Array;
            // Record the size now: the respond() below transfers (detaches) this buffer.
            requestedBuffers.push(view.buffer.byteLength);
            // Deliver less than asked sometimes, as real streams may.
            const n = Math.min(view.byteLength, size - offset, 3 * 1024 * 1024);
            view.set(bytes.subarray(offset, offset + n));
            offset += n;
            request.respond(n);
          },
        }),
    } as unknown as Blob;
    const preloaded = await preloadBlobIntoWasm(bindgen, blob);
    const view = new Uint8Array(bindgen.__gameproMemory().buffer, preloaded.ptr, size);
    expect(Buffer.from(view).equals(Buffer.from(bytes))).toBe(true);
    // Every read lands in the one 8 MiB buffer, transferred back and forth.
    expect(requestedBuffers.length).toBeGreaterThan(2);
    for (const size of requestedBuffers) expect(size).toBe(CLIENT_DIRECT_READ_CHUNK_BYTES);
  });

  it("P2: falls back to Blob.slice when no BYOB reader exists, and fails closed on a short stream", async () => {
    const bindgen = loadFactory()();
    await bindgen({ module_or_path: new WebAssembly.Module(wasmBytes) });
    const bytes = new Uint8Array(1000).map((_, i) => i & 0xff);
    const real = new Blob([bytes]);
    const noByob = {
      size: real.size,
      slice: (a: number, b: number) => real.slice(a, b),
      stream: () => ({
        getReader: () => {
          throw new TypeError("byob unsupported");
        },
        cancel: () => Promise.resolve(),
      }),
    } as unknown as Blob;
    const preloaded = await preloadBlobIntoWasm(bindgen, noByob);
    const view = new Uint8Array(bindgen.__gameproMemory().buffer, preloaded.ptr, 1000);
    expect(Buffer.from(view).equals(Buffer.from(bytes))).toBe(true);
    const short = {
      size: 2000,
      slice: () => real,
      stream: () =>
        new ReadableStream({
          type: "bytes",
          start(controller) {
            controller.enqueue(new Uint8Array(10));
            controller.close();
          },
        }),
    } as unknown as Blob;
    await expect(preloadBlobIntoWasm(bindgen, short)).rejects.toMatchObject({
      code: "CLIENT_DEMO_INVALID",
    });
  });
});
