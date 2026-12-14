/**
 * P5 — the browser Worker of the official-pipeline runner (module Worker: Pyodide 314 refuses
 * classic Workers).
 *
 * One run per Worker; the service terminates it at the end, on timeout and on cancel (the
 * only reliable way to stop CPU-bound Python). Steps, each fail-closed:
 *  1. ASSETS   fetch every Pyodide runtime file and wheel and check its pinned SHA-256;
 *  2. PYODIDE  load the runtime (pyodide.js);
 *  3. PACKAGES unpack the verified wheels (numpy, pandas, python-dateutil, pytz, six);
 *  4. WASM     check the pinned demoparser2 glue and binary, compile the module once;
 *  5. MOUNT    expose the user's File read-only under /demo (WORKERFS: lazy, synchronous
 *              reads; the file is not copied into the Python heap);
 *  6. RUN      official parse_demo_file -> prepare_evidence -> build_hot_payload.
 * The demo never leaves this Worker: no network request carries it.
 */
import { heapCapFor, patchPyodideHeapMax } from "./browserOfficial.heapCap";
import {
  buildIsolatedGlueSource,
  CLIENT_GLUE_FACTORY_GLOBAL,
  type IsolatedBindgen,
} from "@/lib/client-parser/clientParser.wasmGlue";
import {
  createOfficialBridge,
  type BridgeCallRecord,
  type BridgeProbe,
} from "./browserOfficial.bridge";
import {
  PYODIDE_PACKAGE_WHEELS,
  BRIDGE_LIMITS,
  PYODIDE_ASM_HEAP_CAP_SHA256,
  PYODIDE_RUNTIME_ASSETS,
  type PinnedAsset,
} from "./browserOfficial.constants";
import {
  installOfficialSources,
  runOfficialPipeline,
  type PyodideLike,
} from "./browserOfficial.core";
import {
  LAB_PREFETCH_MAX_WAIT_MS,
  LAB_PREFETCH_PLAN,
  splitPlan,
  withPrefetch,
  type PrefetchResult,
  type PrefetchStats,
} from "./browserOfficial.prefetch";
import type {
  OfficialLabReport,
  OfficialMemorySnapshot,
  OfficialRunRequest,
  OfficialWorkerMessage,
  OfficialWorkerStage,
} from "./browserOfficial.protocol";

type PyodideInstance = PyodideLike & {
  FS: PyodideLike["FS"] & {
    mount(type: unknown, options: unknown, path: string): void;
    filesystems: { WORKERFS: unknown };
  };
  unpackArchive(buffer: ArrayBuffer | Uint8Array, format: string): void;
  _module?: { HEAP8?: { length: number }; cs2proHeapMax?: number };
};

type WorkerScope = typeof globalThis & {
  loadPyodide?: (options: {
    indexURL: string;
    createPyodideModule?: unknown;
    lockFileContents?: string;
    stdout?: (s: string) => void;
    stderr?: (s: string) => void;
  }) => Promise<PyodideInstance>;
  FileReaderSync?: new () => { readAsArrayBuffer(blob: Blob): ArrayBuffer };
  gpBridge?: unknown;
  [CLIENT_GLUE_FACTORY_GLOBAL]?: () => IsolatedBindgen;
};

const scope = globalThis as WorkerScope;
let used = false;

class StageError extends Error {
  constructor(
    readonly stage: OfficialWorkerStage,
    readonly kind: string,
  ) {
    super(kind);
  }
}

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function fetchVerified(
  url: string,
  pin: { sha256: string; bytes?: number },
  stage: OfficialWorkerStage,
) {
  let response: Response;
  try {
    response = await fetch(url, { credentials: "same-origin", cache: "force-cache" });
  } catch {
    throw new StageError(stage, "AssetUnavailable");
  }
  if (!response.ok) throw new StageError(stage, "AssetUnavailable");
  const bytes = await response.arrayBuffer();
  if (
    (pin.bytes !== undefined && bytes.byteLength !== pin.bytes) ||
    (await sha256(bytes)) !== pin.sha256
  )
    throw new StageError(stage, "AssetIntegrityMismatch");
  return bytes;
}

function post(message: OfficialWorkerMessage) {
  scope.postMessage(message);
}

let pyRef: PyodideInstance | null = null;

function memory(): OfficialMemorySnapshot {
  const jsHeap = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory;
  return {
    pythonHeapBytes: pyRef?._module?.HEAP8?.length ?? null,
    workerJsHeapBytes: typeof jsHeap?.usedJSHeapSize === "number" ? jsHeap.usedJSHeapSize : null,
  };
}

async function run(request: OfficialRunRequest) {
  const t0 = performance.now();
  const stage = (s: OfficialWorkerStage) =>
    post({
      type: "STAGE",
      runId: request.runId,
      stage: s,
      atMs: performance.now() - t0,
      memory: memory(),
    });
  if (typeof scope.FileReaderSync !== "function")
    throw new StageError("MOUNT", "FileReaderSyncUnavailable");
  const lab: OfficialLabReport = {};
  // Lab 4.0 E-PAR-1: the prefetch Worker(s) start FIRST, so their demoparser2 calls run while
  // this Worker fetches and loads Pyodide. Any failure there only means "no prefetch".
  const prefetched = new Map<string, PrefetchResult>();
  const prefetchWorkers: Worker[] = [];
  const prefetchInfo = { workerMs: [] as number[], failed: false };
  let prefetchDone: Promise<unknown> = Promise.resolve();
  if (request.labPrefetch) {
    lab.prefetchPlanSha256 = (
      await sha256(
        new TextEncoder().encode(JSON.stringify(LAB_PREFETCH_PLAN)).buffer as ArrayBuffer,
      )
    ).slice(0, 16);
    const settled: Promise<void>[] = [];
    for (const part of splitPlan(LAB_PREFETCH_PLAN, request.labPrefetchWorkers ?? 1)) {
      try {
        const worker = new Worker(
          new URL("./browserOfficial.prefetch.worker.ts", import.meta.url),
          { type: "module", name: "cs2pro-lab-prefetch" },
        );
        prefetchWorkers.push(worker);
        settled.push(
          new Promise<void>((resolve) => {
            worker.onmessage = (event: MessageEvent) => {
              const data = event.data as {
                type: string;
                result?: PrefetchResult;
                ms?: number;
                failed?: boolean;
              };
              if (data.type === "result" && data.result)
                prefetched.set(data.result.key, data.result);
              if (data.type === "done") {
                prefetchInfo.workerMs.push(Math.round(data.ms ?? -1));
                if (data.failed) prefetchInfo.failed = true;
                resolve();
              }
            };
            worker.onerror = () => {
              prefetchInfo.failed = true;
              resolve();
            };
          }),
        );
        worker.postMessage({
          file: request.file,
          plan: part,
          bindingUrl: request.assets.bindingUrl,
          wasmUrl: request.assets.wasmUrl,
          bindingSha256: request.assets.bindingSha256,
          wasmSha256: request.assets.wasmSha256,
        });
      } catch {
        prefetchInfo.failed = true;
      }
    }
    prefetchDone = Promise.all(settled);
  }

  stage("ASSETS");
  const base = request.assets.pyodideBaseUrl.replace(/\/?$/, "/");
  const wheelsBase = request.assets.wheelsBaseUrl.replace(/\/?$/, "/");
  // Every runtime file is fetched once, checked against its pin, and then USED FROM THOSE
  // VERIFIED BYTES (no second, unchecked fetch): the two ES modules are imported from blob
  // URLs, and Pyodide's own requests for the WASM binary and the stdlib are answered from
  // memory by a fetch hook limited to exactly those pinned URLs. The wheels are installed
  // from their verified bytes too.
  const runtime = new Map<string, ArrayBuffer>();
  await Promise.all(
    PYODIDE_RUNTIME_ASSETS.map(async (asset: PinnedAsset) =>
      runtime.set(asset.file, await fetchVerified(base + asset.file, asset, "ASSETS")),
    ),
  );
  const wheels = await Promise.all(
    PYODIDE_PACKAGE_WHEELS.map(async (wheel) => ({
      wheel,
      bytes: await fetchVerified(wheelsBase + wheel.file, wheel, "ASSETS"),
    })),
  );
  const t1 = performance.now();

  stage("PYODIDE");
  // Heap cap (browserOfficial.heapCap.ts): patch the verified module text, then pin the result.
  try {
    const patched = new TextEncoder().encode(
      patchPyodideHeapMax(new TextDecoder().decode(runtime.get("pyodide.asm.mjs")!)),
    ).buffer as ArrayBuffer;
    if ((await sha256(patched)) !== PYODIDE_ASM_HEAP_CAP_SHA256) throw new Error("pin");
    runtime.set("pyodide.asm.mjs", patched);
  } catch {
    throw new StageError("PYODIDE", "AssetIntegrityMismatch");
  }
  const verifiedByUrl = new Map<string, { bytes: ArrayBuffer; type: string }>([
    [
      base + "pyodide.asm.wasm",
      { bytes: runtime.get("pyodide.asm.wasm")!, type: "application/wasm" },
    ],
    [
      base + "python_stdlib.zip",
      { bytes: runtime.get("python_stdlib.zip")!, type: "application/zip" },
    ],
  ]);
  const networkFetch = scope.fetch.bind(scope);
  scope.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const hit = verifiedByUrl.get(url);
    return hit
      ? Promise.resolve(new Response(hit.bytes.slice(0), { headers: { "content-type": hit.type } }))
      : networkFetch(input, init);
  };
  const moduleUrl = (file: string) =>
    URL.createObjectURL(new Blob([runtime.get(file)!], { type: "text/javascript;charset=utf-8" }));
  let loadPyodide: NonNullable<WorkerScope["loadPyodide"]>;
  let createPyodideModule: unknown;
  const urls = [moduleUrl("pyodide.mjs"), moduleUrl("pyodide.asm.mjs")];
  try {
    const mod = (await import(/* @vite-ignore */ urls[0]!)) as {
      loadPyodide?: WorkerScope["loadPyodide"];
    };
    const asm = (await import(/* @vite-ignore */ urls[1]!)) as { default?: unknown };
    if (typeof mod.loadPyodide !== "function" || typeof asm.default !== "function")
      throw new Error("PyodideUnavailable");
    loadPyodide = mod.loadPyodide;
    createPyodideModule = asm.default;
  } catch {
    throw new StageError("PYODIDE", "PyodideScriptFailed");
  } finally {
    urls.forEach((url) => URL.revokeObjectURL(url));
  }
  let py: PyodideInstance;
  try {
    py = await loadPyodide({
      indexURL: base,
      createPyodideModule,
      lockFileContents: new TextDecoder().decode(runtime.get("pyodide-lock.json")!),
      stdout: () => {},
      stderr: () => {},
    });
  } catch {
    throw new StageError("PYODIDE", "PyodideLoadFailed");
  } finally {
    scope.fetch = networkFetch;
  }
  pyRef = py;
  // Python may not grow past the run's memory budget minus the room of a demoparser2 instance
  // the bridge may keep alive between calls ("bounded"/"reuse"; none under "fresh"), so the
  // Python heap plus a kept instance stay within the budget. No budget: upstream 4 GiB limit.
  const heapModule = py._module;
  const keptRoom = request.instancePolicy === "fresh" ? 0 : BRIDGE_LIMITS.reuseInstanceBytes;
  if (typeof request.memoryBudgetBytes === "number" && heapModule)
    heapModule.cs2proHeapMax = heapCapFor(
      request.memoryBudgetBytes - keptRoom,
      heapModule.HEAP8?.length ?? 0,
    );
  const t2 = performance.now();

  stage("PACKAGES");
  try {
    for (const { bytes } of wheels) py.unpackArchive(bytes, "wheel");
    py.runPython("import numpy, pandas");
  } catch {
    throw new StageError("PACKAGES", "PackageInstallFailed");
  }
  // Lab 4.0 only: accelerated copies (in memory; official files and pins unchanged) and/or the
  // official modules imported now instead of inside RUN.
  if (request.labAccelSource || request.labPreimport) {
    try {
      installOfficialSources(py, request.sources);
      if (request.labPreimport) {
        const t = performance.now();
        py.runPython(
          "import errors, raw_evidence, parser, hot_payload, trajectory, adapter, raw_artifact, " +
            "forensic_audit, demo_integrity, capability_catalog, cs2pro_browser_runner",
        );
        lab.preimportMs = Math.round(performance.now() - t);
      }
      if (request.labAccelSource) {
        py.FS.writeFile("/cs2pro/shim/cs2pro_lab_accel.py", request.labAccelSource);
        lab.accelInstalled = JSON.parse(
          py.runPython(
            "import cs2pro_lab_accel as _a, json as _j\n_j.dumps(_a.install())",
          ) as string,
        ) as string[];
        // Identity of the experimental code (review I2): runs of different copies never pool.
        lab.accelSha256 = (
          await sha256(new TextEncoder().encode(request.labAccelSource).buffer as ArrayBuffer)
        ).slice(0, 16);
      }
    } catch {
      throw new StageError("PACKAGES", "LabAccelFailed");
    }
  }
  const t3 = performance.now();

  stage("WASM");
  const [bindingBytes, wasmBytes] = await Promise.all([
    fetchVerified(request.assets.bindingUrl, { sha256: request.assets.bindingSha256 }, "WASM"),
    fetchVerified(request.assets.wasmUrl, { sha256: request.assets.wasmSha256 }, "WASM"),
  ]);
  let module: WebAssembly.Module;
  let factory: () => IsolatedBindgen;
  try {
    module = await WebAssembly.compile(wasmBytes);
    const glueUrl = URL.createObjectURL(
      new Blob([buildIsolatedGlueSource(new TextDecoder().decode(bindingBytes))], {
        type: "text/javascript;charset=utf-8",
      }),
    );
    try {
      await import(/* @vite-ignore */ glueUrl);
    } finally {
      URL.revokeObjectURL(glueUrl);
    }
    const made = scope[CLIENT_GLUE_FACTORY_GLOBAL];
    if (typeof made !== "function") throw new Error("GlueUnavailable");
    factory = made;
  } catch {
    throw new StageError("WASM", "WasmUnavailable");
  }
  const t4 = performance.now();

  stage("MOUNT");
  const file = new File([request.file], "demo.dem");
  const reader = new scope.FileReaderSync();
  const records: BridgeCallRecord[] = [];
  const probes: BridgeProbe[] = [];
  const officialBridge = createOfficialBridge(
    {
      instantiate() {
        const bindgen = factory();
        (bindgen as unknown as { initSync(init: { module: WebAssembly.Module }): void }).initSync({
          module,
        });
        return bindgen;
      },
      readDemoChunk: (offset, length) =>
        new Uint8Array(reader.readAsArrayBuffer(file.slice(offset, offset + length))),
      demoSize: file.size,
      now: () => performance.now(),
      assertActive() {},
      pythonHeapBytes: () => py._module?.HEAP8?.length ?? null,
      input: request.input === "preload" ? "preload" : "stream",
      memoryBudgetBytes: request.memoryBudgetBytes,
      ...(request.instancePolicy ? { instancePolicy: request.instancePolicy } : {}),
      ...(request.labGcAfterCall || request.labPyGcAfterCall
        ? {
            afterCall: () => {
              // Laboratory only. Python's collector runs re-entrantly, inside the bridge call
              // the Python shim made; the JS engine's gc() exists only where it is exposed.
              if (request.labPyGcAfterCall) py.runPython("import gc as _g; _g.collect()");
              if (request.labGcAfterCall) (globalThis as { gc?: () => void }).gc?.();
            },
          }
        : {}),
    },
    records,
    probes,
  );
  scope.gpBridge = officialBridge;
  let prefetchStats: (() => PrefetchStats) | null = null;
  let prefetchWaitMs = 0;
  if (prefetchWorkers.length) {
    const waitStart = performance.now();
    // "all": wait for every planned call; "none": take what already arrived (one macrotask so
    // queued messages are delivered) and run the rest live.
    // "all" is bounded (review S1): a prefetch Worker that dies without a message must never
    // hold the run; after the bound everything not yet arrived simply runs live.
    if (request.labPrefetchWait === "none") await new Promise((r) => setTimeout(r, 0));
    else
      await Promise.race([
        prefetchDone,
        new Promise((r) => setTimeout(r, LAB_PREFETCH_MAX_WAIT_MS)),
      ]);
    prefetchWaitMs = performance.now() - waitStart;
    // Frees their demoparser2 instances (and CPU) before the Python peak.
    for (const worker of prefetchWorkers) worker.terminate();
    // Same memory budget as the live bridge (review I1): a hit never succeeds where the live
    // call would have been refused. Cancellation is by terminating this Worker (no hook).
    const wrapped = withPrefetch(officialBridge, prefetched, records, () => {}, {
      budgetBytes: request.memoryBudgetBytes,
      heap: () => py._module?.HEAP8?.length ?? null,
    });
    scope.gpBridge = wrapped.bridge;
    prefetchStats = wrapped.stats;
  }
  try {
    py.FS.mkdirTree("/demo");
    py.FS.mount(py.FS.filesystems.WORKERFS, { files: [file] }, "/demo");
  } catch {
    throw new StageError("MOUNT", "MountFailed");
  }

  stage("RUN");
  let json: string;
  try {
    const out = await runOfficialPipeline(
      py,
      request.sources,
      {
        demoPath: "/demo/demo.dem",
        demoSha256: request.demoSha256,
        demoSize: file.size,
        identity: request.identity,
        includeParsed: request.includeParsed,
        digestsOnly: request.digestsOnly === true,
        transport: request.transport ?? "binary",
        profile: request.profile === true,
      },
      records,
      () => performance.now(),
    );
    json = out.json;
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    throw new StageError("RUN", /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name) ? name : "RunFailed");
  }
  const t5 = performance.now();
  post({
    type: "RESULT",
    runId: request.runId,
    json,
    calls: records,
    probes,
    timings: {
      assetsMs: t1 - t0,
      pyodideMs: t2 - t1,
      packagesMs: t3 - t2,
      wasmMs: t4 - t3,
      runMs: t5 - t4,
      totalMs: t5 - t0,
    },
    pyodideHeapBytes: py._module?.HEAP8?.length ?? null,
    verifiedAssets: PYODIDE_RUNTIME_ASSETS.length + PYODIDE_PACKAGE_WHEELS.length + 2,
    ...(request.labAccelSource || request.labPreimport || request.labPrefetch
      ? {
          lab: {
            ...lab,
            ...(prefetchStats
              ? {
                  prefetch: {
                    ...prefetchStats(),
                    waitMs: Math.round(prefetchWaitMs),
                    workerMs: prefetchInfo.workerMs,
                    workers: prefetchWorkers.length,
                    wait: request.labPrefetchWait ?? "all",
                    failed: prefetchInfo.failed,
                  },
                }
              : {}),
          },
        }
      : {}),
  });
}

scope.onmessage = (event: MessageEvent<OfficialRunRequest>) => {
  const request = event.data;
  if (!request || request.type !== "RUN" || typeof request.runId !== "string") return;
  if (used) {
    post({ type: "ERROR", runId: request.runId, stage: "RUN", kind: "WorkerReused" });
    return;
  }
  used = true;
  run(request).catch((error: unknown) => {
    const stage = error instanceof StageError ? error.stage : "RUN";
    const kind = error instanceof StageError ? error.kind : "RunFailed";
    post({ type: "ERROR", runId: request.runId, stage, kind });
  });
};
