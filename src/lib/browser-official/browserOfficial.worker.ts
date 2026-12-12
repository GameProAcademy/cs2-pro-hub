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
import {
  buildIsolatedGlueSource,
  CLIENT_GLUE_FACTORY_GLOBAL,
  type IsolatedBindgen,
} from "@/lib/client-parser/clientParser.wasmGlue";
import { createOfficialBridge, type BridgeCallRecord } from "./browserOfficial.bridge";
import {
  PYODIDE_PACKAGE_WHEELS,
  PYODIDE_RUNTIME_ASSETS,
  type PinnedAsset,
} from "./browserOfficial.constants";
import { runOfficialPipeline, type PyodideLike } from "./browserOfficial.core";
import type {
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
  _module?: { HEAP8?: { length: number } };
};

type WorkerScope = typeof globalThis & {
  loadPyodide?: (options: {
    indexURL: string;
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

async function run(request: OfficialRunRequest) {
  const t0 = performance.now();
  const stage = (s: OfficialWorkerStage) => post({ type: "STAGE", runId: request.runId, stage: s });
  if (typeof scope.FileReaderSync !== "function")
    throw new StageError("MOUNT", "FileReaderSyncUnavailable");

  stage("ASSETS");
  const base = request.assets.pyodideBaseUrl.replace(/\/?$/, "/");
  const wheelsBase = request.assets.wheelsBaseUrl.replace(/\/?$/, "/");
  // Verified up front; Pyodide then reads the same same-origin URLs (HTTP cache). The
  // wheels are installed from the verified bytes themselves.
  await Promise.all(
    PYODIDE_RUNTIME_ASSETS.map((asset: PinnedAsset) =>
      fetchVerified(base + asset.file, asset, "ASSETS"),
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
  let loadPyodide: NonNullable<WorkerScope["loadPyodide"]>;
  try {
    const mod = (await import(/* @vite-ignore */ base + "pyodide.mjs")) as {
      loadPyodide?: WorkerScope["loadPyodide"];
    };
    if (typeof mod.loadPyodide !== "function") throw new Error("PyodideUnavailable");
    loadPyodide = mod.loadPyodide;
  } catch {
    throw new StageError("PYODIDE", "PyodideScriptFailed");
  }
  let py: PyodideInstance;
  try {
    py = await loadPyodide({ indexURL: base, stdout: () => {}, stderr: () => {} });
  } catch {
    throw new StageError("PYODIDE", "PyodideLoadFailed");
  }
  const t2 = performance.now();

  stage("PACKAGES");
  try {
    for (const { bytes } of wheels) py.unpackArchive(bytes, "wheel");
    py.runPython("import numpy, pandas");
  } catch {
    throw new StageError("PACKAGES", "PackageInstallFailed");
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
  scope.gpBridge = createOfficialBridge(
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
    },
    records,
  );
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
