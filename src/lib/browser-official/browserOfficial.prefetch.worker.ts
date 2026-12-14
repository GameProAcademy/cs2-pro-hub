/**
 * LABORATORY ONLY (Lab 4.0, E-PAR-1): the prefetch Worker, started by the engine Worker when
 * the lab asks for `labPrefetch`. It verifies the same pinned demoparser2 glue and binary,
 * opens its own synchronous reader on the same File and runs LAB_PREFETCH_PLAN, posting each
 * successful result (ArrayBuffers transferred). It never sees Python and never sends anything
 * over the network except the two pinned asset fetches (same URLs as the engine Worker).
 */
import {
  buildIsolatedGlueSource,
  CLIENT_GLUE_FACTORY_GLOBAL,
  type IsolatedBindgen,
} from "@/lib/client-parser/clientParser.wasmGlue";
import { createOfficialBridge, type BridgeCallRecord } from "./browserOfficial.bridge";
import { LAB_PREFETCH_PLAN, runPrefetchPlan, type PrefetchItem } from "./browserOfficial.prefetch";

type Scope = typeof globalThis & {
  FileReaderSync?: new () => { readAsArrayBuffer(blob: Blob): ArrayBuffer };
  [CLIENT_GLUE_FACTORY_GLOBAL]?: () => IsolatedBindgen;
};
const scope = globalThis as Scope;

export interface PrefetchRequest {
  file: File;
  bindingUrl: string;
  wasmUrl: string;
  bindingSha256: string;
  wasmSha256: string;
  /** This Worker's share of the plan (default: the whole plan). */
  plan?: PrefetchItem[];
}

async function verified(url: string, sha: string): Promise<ArrayBuffer> {
  const response = await fetch(url, { credentials: "same-origin", cache: "force-cache" });
  if (!response.ok) throw new Error("asset");
  const bytes = await response.arrayBuffer();
  const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  if (digest !== sha) throw new Error("integrity");
  return bytes;
}

scope.onmessage = async (event: MessageEvent<PrefetchRequest>) => {
  const started = performance.now();
  try {
    const request = event.data;
    const [binding, wasm] = await Promise.all([
      verified(request.bindingUrl, request.bindingSha256),
      verified(request.wasmUrl, request.wasmSha256),
    ]);
    const module = await WebAssembly.compile(wasm);
    const glueUrl = URL.createObjectURL(
      new Blob([buildIsolatedGlueSource(new TextDecoder().decode(binding))], {
        type: "text/javascript;charset=utf-8",
      }),
    );
    try {
      await import(/* @vite-ignore */ glueUrl);
    } finally {
      URL.revokeObjectURL(glueUrl);
    }
    const factory = scope[CLIENT_GLUE_FACTORY_GLOBAL];
    if (typeof factory !== "function" || typeof scope.FileReaderSync !== "function")
      throw new Error("unavailable");
    const reader = new scope.FileReaderSync();
    const file = request.file;
    const records: BridgeCallRecord[] = [];
    const bridge = createOfficialBridge(
      {
        instantiate() {
          const bindgen = factory();
          (bindgen as unknown as { initSync(i: { module: WebAssembly.Module }): void }).initSync({
            module,
          });
          return bindgen;
        },
        readDemoChunk: (offset, length) =>
          new Uint8Array(reader.readAsArrayBuffer(file.slice(offset, offset + length))),
        demoSize: file.size,
        now: () => performance.now(),
        assertActive() {},
      },
      records,
    );
    runPrefetchPlan(
      bridge,
      request.plan ?? LAB_PREFETCH_PLAN,
      () => performance.now(),
      (result) => {
        const transfer =
          typeof result.value === "string"
            ? []
            : [(result.value as Uint8Array).buffer as ArrayBuffer];
        scope.postMessage({ type: "result", result }, { transfer });
      },
      records,
    );
    scope.postMessage({ type: "done", ms: performance.now() - started, failed: false });
  } catch {
    // Any failure only means "no prefetch": the engine Worker runs every call live.
    scope.postMessage({ type: "done", ms: performance.now() - started, failed: true });
  }
};
