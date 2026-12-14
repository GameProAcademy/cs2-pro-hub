/**
 * Lab 5.2 — browser ENGINE Worker (laboratory only; never imported by the product).
 *
 * Same steps as the official browser Worker (src/lib/browser-official/browserOfficial.worker.ts):
 * pinned Pyodide runtime + wheels (SHA-256 checked, used from the verified bytes), official Python
 * modules verified against their pins, WORKERFS mount of the user's File — but the bridge the shim
 * calls is the cs2parser adapter (one pass over the demo bytes) instead of demoparser2 WASM.
 *
 * It never touches IndexedDB: it only posts checkpoints, the result and errors to its supervisor
 * (lifecycle/supervisor.ts), which owns the run record. postMessage works from inside a blocked
 * synchronous call, so the adapter pass and every bridge call are real checkpoints. The demo never
 * leaves this Worker; the result posted is the digest tree of the official outputs (no data).
 */
import { BROWSER_OFFICIAL_BINDING_SHA256, BROWSER_OFFICIAL_WASM_SHA256, PYODIDE_PACKAGE_WHEELS, PYODIDE_RUNTIME_ASSETS, type PinnedAsset } from "@/lib/browser-official/browserOfficial.constants";
import { createOfficialBridge } from "@/lib/browser-official/browserOfficial.bridge";
import { buildIsolatedGlueSource, CLIENT_GLUE_FACTORY_GLOBAL } from "@/lib/client-parser/clientParser.wasmGlue";
import { runOfficialPipeline, type OfficialRunIdentity, type PyodideLike } from "@/lib/browser-official/browserOfficial.core";
import { OFFICIAL_SOURCES } from "@/lib/browser-official/browserOfficial.sources";
import { createCs2parserBridge } from "../adapter/cs2parserBridge";

type Py = PyodideLike & {
  FS: PyodideLike["FS"] & { mount(t: unknown, o: unknown, p: string): void; filesystems: { WORKERFS: unknown } };
  unpackArchive(b: ArrayBuffer, f: string): void;
  _module?: { HEAP8?: { length: number } };
};
const scope = globalThis as unknown as {
  postMessage(m: unknown): void;
  onmessage: ((e: MessageEvent) => void) | null;
  fetch: typeof fetch;
  gpBridge?: unknown;
};

export interface EngineJob {
  file: File;
  demoSha256: string;
  identity: OfficialRunIdentity;
  /** base URLs of the pinned runtime files and wheels (the lab page's own files) */
  pyodideBase: string;
  wheelsBase: string;
  transport: "binary" | "json";
  /** "cs2parser" = Lab 5.2 adapter; "dp2" = the official browser path (demoparser2 0.42.2 WASM,
   *  Lab 4.0 baseline), same page and machine, for a like-for-like comparison */
  engine?: "cs2parser" | "dp2";
  /** dp2 only: base URL of the pinned demoparser2 browser artifact (glue + wasm) */
  dp2Base?: string;
}

const progress = (p: number, stage: string) => scope.postMessage({ type: "progress", progress: p, stage });
const mem = () => {
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory;
  return m ? { jsHeapUsed: m.usedJSHeapSize, jsHeapTotal: m.totalJSHeapSize } : null;
};

async function sha256(b: ArrayBuffer): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function fetchVerified(url: string, pin: PinnedAsset): Promise<ArrayBuffer> {
  const r = await fetch(url, { cache: "force-cache" });
  if (!r.ok) throw new Error(`asset unavailable: ${pin.file}`);
  const b = await r.arrayBuffer();
  if ((pin.bytes !== undefined && b.byteLength !== pin.bytes) || (await sha256(b)) !== pin.sha256) throw new Error(`asset integrity mismatch: ${pin.file}`);
  return b;
}

async function run(job: EngineJob) {
  const T: Record<string, number> = {};
  const t0 = performance.now();
  const mark = (k: string) => (T[k] = Math.round(performance.now() - t0));
  progress(0, "assets");
  const base = job.pyodideBase.replace(/\/?$/, "/");
  const wheelsBase = job.wheelsBase.replace(/\/?$/, "/");
  const runtime = new Map<string, ArrayBuffer>();
  await Promise.all(PYODIDE_RUNTIME_ASSETS.map(async (a) => runtime.set(a.file, await fetchVerified(base + a.file, a))));
  const wheels = await Promise.all(PYODIDE_PACKAGE_WHEELS.map((w) => fetchVerified(wheelsBase + w.file, w)));
  mark("assets");
  progress(0.02, "pyodide");
  // Pyodide's own requests for the wasm binary and the stdlib are answered from the verified bytes.
  const verified = new Map<string, { bytes: ArrayBuffer; type: string }>([
    [base + "pyodide.asm.wasm", { bytes: runtime.get("pyodide.asm.wasm")!, type: "application/wasm" }],
    [base + "python_stdlib.zip", { bytes: runtime.get("python_stdlib.zip")!, type: "application/zip" }],
  ]);
  const net = scope.fetch.bind(scope);
  scope.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const hit = verified.get(url);
    return hit ? Promise.resolve(new Response(hit.bytes.slice(0), { headers: { "content-type": hit.type } })) : net(input, init);
  }) as typeof fetch;
  const blobUrl = (f: string) => URL.createObjectURL(new Blob([runtime.get(f)!], { type: "text/javascript;charset=utf-8" }));
  const urls = [blobUrl("pyodide.mjs"), blobUrl("pyodide.asm.mjs")];
  let py: Py;
  try {
    const mod = (await import(/* @vite-ignore */ urls[0]!)) as { loadPyodide: (o: unknown) => Promise<Py> };
    const asm = (await import(/* @vite-ignore */ urls[1]!)) as { default: unknown };
    py = await mod.loadPyodide({
      indexURL: base,
      createPyodideModule: asm.default,
      lockFileContents: new TextDecoder().decode(runtime.get("pyodide-lock.json")!),
      stdout: () => {},
      stderr: () => {},
    });
  } finally {
    scope.fetch = net;
    urls.forEach((u) => URL.revokeObjectURL(u));
  }
  runtime.clear();
  mark("pyodide");
  progress(0.04, "packages");
  for (const w of wheels) py.unpackArchive(w, "wheel");
  py.runPython("import numpy, pandas");
  mark("packages");

  const records: unknown[] = [];
  let inner: { call(m: string, a: string): string; callBinary(m: string, a: string): Uint8Array };
  let passStats: { passMs?: number; integrity?: unknown; unsupported?: string[]; failedClosed?: string } = {};
  if (job.engine === "dp2") {
    // official browser path (browserOfficial.worker.ts): pinned glue + wasm, 8 MiB windows of the File
    progress(0.05, "dp2:wasm");
    const pinOf = (file: string, sha256: string) => ({ file, sha256 }) as PinnedAsset;
    const [glue, wasm] = await Promise.all([fetchVerified(job.dp2Base! + "demoparser2.js", pinOf("demoparser2.js", BROWSER_OFFICIAL_BINDING_SHA256)), fetchVerified(job.dp2Base! + "demoparser2_bg.wasm", pinOf("demoparser2_bg.wasm", BROWSER_OFFICIAL_WASM_SHA256))]);
    const module = await WebAssembly.compile(wasm);
    const glueUrl = URL.createObjectURL(new Blob([buildIsolatedGlueSource(new TextDecoder().decode(glue))], { type: "text/javascript;charset=utf-8" }));
    await import(/* @vite-ignore */ glueUrl);
    URL.revokeObjectURL(glueUrl);
    const factory = (scope as unknown as Record<string, () => unknown>)[CLIENT_GLUE_FACTORY_GLOBAL]!;
    const reader = new (scope as unknown as { FileReaderSync: new () => { readAsArrayBuffer(b: Blob): ArrayBuffer } }).FileReaderSync();
    const file = job.file;
    inner = createOfficialBridge(
      {
        instantiate() {
          const b = factory() as { initSync(i: { module: WebAssembly.Module }): void };
          b.initSync({ module });
          return b as never;
        },
        readDemoChunk: (o: number, l: number) => new Uint8Array(reader.readAsArrayBuffer(file.slice(o, o + l))),
        demoSize: file.size,
        now: () => performance.now(),
        assertActive() {},
        pythonHeapBytes: () => py._module?.HEAP8?.length ?? null,
        input: "stream",
      } as never,
      records as never,
      [] as never,
    ) as never;
    mark("adapter");
  } else {
    // The adapter reads the demo bytes once (the 128 MiB client limit applies before this Worker).
    progress(0.05, "adapter:read");
    const bytes = new Uint8Array(await job.file.arrayBuffer());
    mark("read");
    const adapter = await createCs2parserBridge(bytes, records, (f, s) => progress(0.05 + 0.25 * f, s));
    mark("adapter");
    passStats = adapter.stats() as typeof passStats;
    inner = adapter.bridge;
  }
  // Every bridge call is a checkpoint (the official Python itself cannot post).
  let calls = 0;
  scope.gpBridge = {
    call: (m: string, a: string) => {
      progress(0.3 + Math.min(0.6, calls++ * 0.01), `call:${m}`);
      return inner.call(m, a);
    },
    callBinary: (m: string, a: string) => {
      progress(0.3 + Math.min(0.6, calls++ * 0.01), `call:${m}`);
      return inner.callBinary(m, a);
    },
    probe: () => {},
  };
  py.FS.mkdirTree("/demo");
  py.FS.mount(py.FS.filesystems.WORKERFS, { files: [new File([job.file], "demo.dem")] }, "/demo");
  progress(0.3, "official:run");
  const out = await runOfficialPipeline(
    py,
    OFFICIAL_SOURCES,
    { demoPath: "/demo/demo.dem", demoSha256: job.demoSha256, demoSize: job.file.size, identity: job.identity, includeParsed: true, digestsOnly: true, transport: job.transport },
    records as never,
    () => performance.now(),
  );
  mark("official");
  progress(0.95, "digests");
  // The equivalence evidence: digest trees of parsed + prepared_evidence (runner) and of hot.
  (py as unknown as { globals: { set(k: string, v: unknown): void } }).globals.set("_lab_out", out.json);
  const digests = py.runPython(
    "import json as _j, cs2pro_browser_runner as _r\n_o = _j.loads(_lab_out)\n" +
      "_j.dumps({'ok': _o.get('ok'), 'error_type': _o.get('error_type'), 'digests': {'parsed': (_o.get('digests') or {}).get('parsed'), " +
      "'prepared_evidence': (_o.get('digests') or {}).get('prepared_evidence'), 'hot': _r.digest_tree(_o.get('hot'), 4)}})",
  ) as string;
  mark("digests");
  scope.postMessage({
    type: "result",
    result: {
      digests: JSON.parse(digests),
      timingsMs: T,
      adapterPassMs: passStats.passMs ?? null,
      integrity: passStats.integrity ?? null,
      unsupported: passStats.unsupported ?? [],
      failedClosed: passStats.failedClosed ?? null,
      bridgeCalls: calls,
      pyodideHeapBytes: py._module?.HEAP8?.length ?? null,
      memory: mem(),
      transport: job.transport,
      engine: job.engine ?? "cs2parser",
      userAgent: navigator.userAgent,
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemory: (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? null,
    },
  });
}

scope.onmessage = (e: MessageEvent) => {
  run(e.data as EngineJob).catch((err: unknown) => scope.postMessage({ type: "error", error: `${(err as Error)?.name ?? "Error"}: ${String((err as Error)?.message ?? err)}` }));
};
