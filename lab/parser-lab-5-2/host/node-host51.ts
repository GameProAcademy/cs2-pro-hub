/**
 * Node host of the browser official-pipeline runner (laboratory only). Same core, bridge,
 * shim, official modules and WASM artifact as the browser Worker; only the I/O differs:
 * a file descriptor instead of FileReaderSync, NODEFS instead of WORKERFS.
 */
import { createHash } from "node:crypto";
import {
  closeSync,
  createReadStream,
  existsSync,
  fstatSync,
  statSync,
  openSync,
  readFileSync,
  readSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import {
  buildIsolatedGlueSource,
  CLIENT_GLUE_FACTORY_GLOBAL,
  type IsolatedBindgen,
} from "@/lib/client-parser/clientParser.wasmGlue";
import {
  createOfficialBridge,
  type BridgeCallRecord,
  type BridgeProbe,
  type InstancePolicy,
} from "@/lib/browser-official/browserOfficial.bridge";
import {
  installOfficialSources,
  officialSourcesDigest,
  runOfficialPipeline,
  type OfficialRunIdentity,
  type OfficialSources,
  type PyodideLike,
} from "@/lib/browser-official/browserOfficial.core";
import {
  OFFICIAL_MODULES,
  PYODIDE_ASM_HEAP_CAP_SHA256,
  PYODIDE_PACKAGE_WHEELS,
  type OfficialModule,
} from "@/lib/browser-official/browserOfficial.constants";
import { heapCapFor, patchPyodideHeapMax } from "@/lib/browser-official/browserOfficial.heapCap";
import type { OfficialBridge } from "@/lib/browser-official/browserOfficial.bridge";
import {
  LAB_PREFETCH_PLAN,
  recordingBridge,
  splitPlan,
  withPrefetch,
  type PrefetchItem,
  type PrefetchResult,
  type PrefetchStats,
} from "@/lib/browser-official/browserOfficial.prefetch";
import { Worker } from "node:worker_threads";

const REPO = path.resolve(__dirname, "../../..");
// Lab 5.1: same host as scripts/browser-official/lab/node-host.ts (Lab 4.0, untouched) plus two
// laboratory switches: GOLDEN_OUT (record every JSON bridge answer of the REAL demoparser2) and
// BRIDGE=cs2parser (answer every call from the cs2parser adapter instead of demoparser2).
import { createCs2parserBridge } from "../adapter/cs2parserBridge";
// The experimental browser-official artifact (P3 frame exports). Never under public/.
const ARTIFACT = path.join(REPO, "scripts/browser-official/artifact/demoparser2-0.42.2");

export function readSources(): OfficialSources {
  const modules = Object.fromEntries(
    OFFICIAL_MODULES.map((name) => [
      name,
      readFileSync(path.join(REPO, "services/cs2-demo-parser", name), "utf8"),
    ]),
  ) as Record<OfficialModule, string>;
  return {
    modules,
    shim: readFileSync(
      path.join(REPO, "src/lib/browser-official/python/demoparser2/__init__.py"),
      "utf8",
    ),
    runner: readFileSync(
      path.join(REPO, "src/lib/browser-official/python/cs2pro_browser_runner.py"),
      "utf8",
    ),
  };
}

export function nodeGlueFactory(): {
  factory: () => IsolatedBindgen;
  module: WebAssembly.Module;
  wasmSha256: string;
  glueSource: string;
} {
  const binding = readFileSync(path.join(ARTIFACT, "demoparser2.js"), "utf8");
  // WASM_OVERRIDE=<path> (Lab 3.0 experiment E only): a re-optimised build of the SAME
  // artifact (wasm-opt / compiler flags). Its hash is recorded; equivalence is checked after.
  const wasm = readFileSync(
    process.env["WASM_OVERRIDE"] ?? path.join(ARTIFACT, "demoparser2_bg.wasm"),
  );
  const context = vm.createContext({
    crypto: globalThis.crypto,
    TextDecoder,
    TextEncoder,
    WebAssembly,
    console,
    Object,
    Array,
    Uint8Array,
    Int32Array,
    Error,
    Map,
  });
  context["globalThis"] = context;
  context["self"] = context;
  const glueSource = buildIsolatedGlueSource(binding);
  vm.runInContext(glueSource, context);
  const factory = context[CLIENT_GLUE_FACTORY_GLOBAL] as () => IsolatedBindgen;
  return { factory, module: new WebAssembly.Module(wasm), wasmSha256: "", glueSource };
}

export interface NodeRunResult {
  json: string | Uint8Array;
  calls: BridgeCallRecord[];
  probes: BridgeProbe[];
  durationMs: number;
  loadMs: number;
  peakRssBytes: number;
  identity: OfficialRunIdentity;
}

export async function runInNode(
  demoPath: string,
  pyodideDir: string,
  wheelsDir: string,
  includeParsed: boolean,
  digestsOnly = false,
  transport: "binary" | "json" | "audit" = "binary",
  profile = false,
): Promise<NodeRunResult> {
  const loadStart = Date.now();
  // LAB_PREFETCH=1 (Lab 4.0 E-PAR-1): start the prefetch worker FIRST, so its demoparser2
  // calls run while Pyodide and the packages load on this thread.
  const prefetch = process.env["LAB_PREFETCH"] === "1" ? await startNodePrefetch(demoPath) : null;
  const { loadPyodide } = await import(pathToFileURL(path.join(pyodideDir, "pyodide.mjs")).href);
  // HEAP_CAP=<bytes>: the same in-memory heap-cap patch as the Worker, pinned the same way.
  const heapCap = Number(process.env["HEAP_CAP"] ?? 0);
  let createPyodideModule: unknown;
  if (heapCap > 0) {
    const patched = patchPyodideHeapMax(
      readFileSync(path.join(pyodideDir, "pyodide.asm.mjs"), "utf8"),
    );
    if (createHash("sha256").update(patched).digest("hex") !== PYODIDE_ASM_HEAP_CAP_SHA256)
      throw new Error("heap-cap patch does not match its pin");
    const capped = path.join(pyodideDir, "pyodide.asm.capped.mjs");
    writeFileSync(capped, patched);
    createPyodideModule = (await import(pathToFileURL(capped).href)).default;
  }
  const py = await loadPyodide({
    indexURL: pyodideDir + "/",
    ...(createPyodideModule ? { createPyodideModule } : {}),
  });
  if (heapCap > 0) py._module.cs2proHeapMax = heapCapFor(heapCap, py._module.HEAP8.length);
  await py.loadPackage(
    PYODIDE_PACKAGE_WHEELS.map((wheel) => path.join(wheelsDir, wheel.file)),
    { checkIntegrity: false },
  );
  const loadMs = Date.now() - loadStart;
  const { factory, module } = nodeGlueFactory();
  const fd = openSync(demoPath, "r");
  const size = fstatSync(fd).size;
  // Streamed SHA-256 (8 MiB blocks): the demo is never held whole in this process.
  const hasher = createHash("sha256");
  {
    const block = new Uint8Array(8 * 1024 * 1024);
    for (let offset = 0; offset < size;) {
      const n = readSync(fd, block, 0, Math.min(block.length, size - offset), offset);
      if (n <= 0) throw new Error("short read while hashing the demo");
      hasher.update(block.subarray(0, n));
      offset += n;
    }
  }
  const demoSha256 = hasher.digest("hex");
  const records: BridgeCallRecord[] = [];
  const probes: BridgeProbe[] = [];
  let peak = process.memoryUsage().rss;
  const bridge = createOfficialBridge(
    {
      instantiate() {
        const bindgen = factory();
        (
          bindgen as unknown as { initSync: (init: { module: WebAssembly.Module }) => void }
        ).initSync({ module });
        return bindgen;
      },
      readDemoChunk(offset, length) {
        const chunk = new Uint8Array(length);
        let done = 0;
        while (done < length) done += readSync(fd, chunk, done, length - done, offset + done);
        peak = Math.max(peak, process.memoryUsage().rss);
        return chunk;
      },
      demoSize: size,
      now: () => Date.now(),
      assertActive() {},
      input: process.env["INPUT"] === "preload" ? "preload" : "stream",
      ...(["fresh", "reuse", "bounded"].includes(process.env["INSTANCES"] ?? "")
        ? { instancePolicy: process.env["INSTANCES"] as InstancePolicy }
        : {}),
      pythonHeapBytes: () => {
        peak = Math.max(peak, process.memoryUsage().rss);
        return (py as { _module?: { HEAP8?: { length: number } } })._module?.HEAP8?.length ?? null;
      },
    },
    records,
    probes,
  );
  const callPlan: PrefetchItem[] = [];
  let activeBridge: OfficialBridge = bridge;
  if (process.env["LAB_CALLPLAN"]) activeBridge = recordingBridge(activeBridge, callPlan);
  let prefetchStats: (() => PrefetchStats) | null = null;
  let prefetchWaitMs = 0;
  if (prefetch) {
    const waitStart = Date.now();
    await prefetch.settle(); // "all": every planned call; "none": only what already arrived
    prefetchWaitMs = Date.now() - waitStart;
    const wrapped = withPrefetch(activeBridge, prefetch.cache, records, () => {});
    activeBridge = wrapped.bridge;
    prefetchStats = wrapped.stats;
  }
  const golden: { method: string; args: string; out: string; ms: number }[] = [];
  if (process.env["GOLDEN_OUT"]) {
    const inner = activeBridge;
    activeBridge = {
      call(method, argsJson) {
        const t = Date.now();
        const out = inner.call(method, argsJson);
        golden.push({ method, args: argsJson, out, ms: Date.now() - t });
        return out;
      },
      callBinary: inner.callBinary.bind(inner),
      probe: inner.probe.bind(inner),
    };
  }
  let adapterStats: unknown = null;
  if (process.env["BRIDGE"] === "cs2parser") {
    const t0 = Date.now();
    const adapter = await createCs2parserBridge(demoPath, records);
    (globalThis as unknown as { __adapterMs: number }).__adapterMs = Date.now() - t0;
    activeBridge = adapter.bridge;
    adapterStats = adapter.stats;
  }
  // Lab 5.2 STAGES_OUT: per-call timings and memory (rss, JS heap, array buffers, Pyodide heap) plus
  // a 1 s sampler, so the run can be split by stage (adapter pass, each official call, Python).
  const stages: Record<string, unknown>[] = [];
  const mem = () => {
    const m = process.memoryUsage();
    const pyHeap = (py as { _module?: { HEAP8?: { length: number } } })._module?.HEAP8?.length ?? 0;
    const M = (x: number) => Math.round(x / 2 ** 20);
    return { t: Date.now(), rss: M(m.rss), heap: M(m.heapUsed), ab: M(m.arrayBuffers), ext: M(m.external), py: M(pyHeap) };
  };
  let sampler: ReturnType<typeof setInterval> | null = null;
  const samples: Record<string, number>[] = [];
  if (process.env["STAGES_OUT"]) {
    stages.push({ stage: "bridge-ready", adapterPassMs: (globalThis as unknown as { __adapterMs?: number }).__adapterMs ?? null, ...mem() });
    sampler = setInterval(() => samples.push(mem()), 1000);
    const inner = activeBridge;
    const wrap = <T>(method: string, args: string, f: () => T): T => {
      const before = mem();
      const out = f();
      const after = mem();
      const size = typeof out === "string" ? out.length : (out as Uint8Array).byteLength;
      stages.push({ stage: "call", method, args: args.length > 200 ? `${args.slice(0, 200)}…` : args, ms: after.t - before.t, outBytes: size, before, after });
      return out;
    };
    activeBridge = {
      call: (m, a) => wrap(m, a, () => inner.call(m, a)),
      callBinary: (m, a) => wrap(m, a, () => inner.callBinary(m, a)),
      probe: inner.probe.bind(inner),
    };
  }
  const writeStages = () => {
    if (!process.env["STAGES_OUT"]) return;
    if (sampler) clearInterval(sampler);
    stages.push({ stage: "end", ...mem() });
    writeFileSync(process.env["STAGES_OUT"], JSON.stringify({ stages, samples }));
  };
  (globalThis as unknown as { gpBridge: unknown }).gpBridge = activeBridge;
  py.FS.mkdirTree("/demo");
  py.FS.mount(py.FS.filesystems.NODEFS, { root: path.dirname(demoPath) }, "/demo");
  const identity: OfficialRunIdentity = {
    name: "demoparser2",
    version: "0.42.2",
    revision: `browser-official:${(await officialSourcesDigest()).slice(0, 16)}`,
    semantic_revision: `browser-official:${(await officialSourcesDigest()).slice(0, 16)}`,
    build_revision: `pyodide-314.0.8+wasm:${createHash("sha256")
      .update(
        readFileSync(process.env["WASM_OVERRIDE"] ?? path.join(ARTIFACT, "demoparser2_bg.wasm")),
      )
      .digest("hex")
      .slice(0, 12)}`,
    runtime: "pyodide-wasm-browser",
    // Laboratory: IDENTITY_FILE reuses the identity of an earlier run (the official code only
    // echoes it into the outputs), so an existing CPython reference stays comparable.
    ...(process.env["IDENTITY_FILE"]
      ? (JSON.parse(readFileSync(process.env["IDENTITY_FILE"], "utf8")) as OfficialRunIdentity)
      : {}),
  };
  // CPROFILE=1 (Lab 3.0 profiling only): cProfile around the whole runner, written to
  // CPROFILE_OUT as pstats text (functions and timings only, no data).
  const cprofile = process.env["CPROFILE"] === "1";
  // PYGC=<mode> (Lab 3.0 experiment F/B): CPython cyclic-GC policy for the run only. The GC
  // never changes results, only when unreachable cycles are freed.
  const pygc = process.env["PYGC"] ?? "";
  if (pygc === "disable") py.runPython("import gc as _g\n_g.disable()");
  else if (pygc === "freeze") py.runPython("import gc as _g\n_g.collect()\n_g.freeze()");
  else if (/^threshold:\d+$/.test(pygc))
    py.runPython(`import gc as _g\n_g.set_threshold(${pygc.split(":")[1]}, 50, 50)`);
  // LAB_PREIMPORT=1 (Lab 4.0 E-PY-5): import the official modules (and pandas) BEFORE the timed
  // run, as a Worker could do while the user is still choosing the file. Same code, same order of
  // results; only when the import cost is paid moves. Recorded next to the output.
  if (process.env["LAB_PREIMPORT"] === "1") {
    installOfficialSources(py as unknown as PyodideLike, readSources());
    const t = Date.now();
    py.runPython(
      "import pandas, numpy, demoparser2, errors, raw_evidence, parser, hot_payload, " +
        "trajectory, adapter, raw_artifact, forensic_audit, demo_integrity, capability_catalog, " +
        "cs2pro_browser_runner",
    );
    writeFileSync(
      `${process.env["OUT"] ?? "/tmp/lab-run"}.preimport.json`,
      JSON.stringify({ preimportMs: Date.now() - t }),
    );
  }
  // LAB_ACCEL=<parts> (Lab 4.0, laboratory only): install the isolated accelerated copies of
  // official hot functions (lab/parser-lab/accel/cs2pro_lab_accel.py) IN MEMORY before the
  // run. The official files and their SHA pins are untouched; "all" = every part.
  const accel = process.env["LAB_ACCEL"] ?? "";
  if (accel) {
    installOfficialSources(py as unknown as PyodideLike, readSources());
    py.FS.writeFile(
      "/cs2pro/shim/cs2pro_lab_accel.py",
      readFileSync(
        process.env["LAB_ACCEL_FILE"] ??
          path.join(REPO, "lab/parser-lab/accel/cs2pro_lab_accel.py"),
        "utf8",
      ),
    );
    const parts = accel === "all" ? "None" : JSON.stringify(accel.split(",").map((x) => x.trim()));
    const installed = py.runPython(
      `import cs2pro_lab_accel as _a, json as _j\n_j.dumps(_a.install(*(() if ${parts} is None else (${parts},))))`,
    ) as string;
    // Evidence that the override is active, next to the run output.
    writeFileSync(`${process.env["OUT"] ?? "/tmp/lab-run"}.accel.json`, installed);
  }
  if (cprofile)
    py.runPython(
      "import cProfile as _cp\n__builtins__.__dict__['_lab_prof'] = _cp.Profile()\n_lab_prof.enable()",
    );
  try {
    const out = await runOfficialPipeline(
      py as unknown as PyodideLike,
      readSources(),
      {
        demoPath: `/demo/${path.basename(demoPath)}`,
        demoSha256,
        demoSize: size,
        identity,
        includeParsed,
        digestsOnly,
        transport,
        profile,
        ...(includeParsed ? { outputPath: "/tmp/runner-output.json" } : {}),
      },
      records,
      () => Date.now(),
    );
    if (pygc === "disable") py.runPython("import gc as _g\n_g.enable()\n_g.collect()");
    const labOut = process.env["OUT"] ?? "/tmp/lab-run";
    if (process.env["LAB_CALLPLAN"])
      writeFileSync(process.env["LAB_CALLPLAN"], JSON.stringify(callPlan));
    if (process.env["GOLDEN_OUT"]) writeFileSync(process.env["GOLDEN_OUT"], JSON.stringify(golden));
    writeStages();
    if (adapterStats) writeFileSync(`${labOut}.adapter.json`, JSON.stringify((adapterStats as () => unknown)()));
    if (prefetch && prefetchStats)
      writeFileSync(
        `${labOut}.prefetch.json`,
        JSON.stringify({ ...prefetchStats(), waitMs: prefetchWaitMs, worker: prefetch.summary() }),
      );
    if (cprofile) {
      const text = py.runPython(
        "_lab_prof.disable()\nimport io as _io, pstats as _ps\n_s = _io.StringIO()\n" +
          "_st = _ps.Stats(_lab_prof, stream=_s)\n_st.sort_stats('tottime').print_stats(45)\n" +
          "_st.sort_stats('cumulative').print_stats(45)\n_s.getvalue()",
      ) as string;
      writeFileSync(process.env["CPROFILE_OUT"] ?? "/tmp/cprofile.txt", text);
    }
    // Large laboratory outputs are streamed to the Pyodide FS (a JS string has a maximum length).
    const pointer = (out.json.length < 4096 ? JSON.parse(out.json) : {}) as { written?: string };
    const json = pointer.written ? (py.FS.readFile(pointer.written) as Uint8Array) : out.json;
    return {
      ...out,
      json,
      probes,
      loadMs,
      identity,
      peakRssBytes: Math.max(peak, process.memoryUsage().rss),
    };
  } finally {
    closeSync(fd);
  }
}

/**
 * Lab 4.0 E-PAR-1: the prefetch worker (prefetch-node-worker.ts, bundled with rolldown at run
 * time). Results are collected as they arrive; `done` settles when the plan finished (or the
 * worker failed: then the run simply goes live for everything).
 */
async function startNodePrefetch(demoPath: string) {
  const { build } = (await import(
    pathToFileURL(path.join(REPO, "node_modules/rolldown/dist/index.mjs")).href
  )) as { build: (options: unknown) => Promise<unknown> };
  // The browser has no build step at run time: the bundle is built once and reused, so the
  // measured timeline matches the Worker's (LAB_PREFETCH_REBUILD=1 forces a rebuild).
  const bundle = path.join(process.env["TMPDIR"] ?? "/tmp", "cs2pro-prefetch-worker.mjs");
  if (process.env["LAB_PREFETCH_REBUILD"] === "1" || !existsSync(bundle))
    await build({
      input: path.join(REPO, "scripts/browser-official/lab/prefetch-node-worker.ts"),
      platform: "node",
      resolve: { alias: { "@": path.join(REPO, "src") } },
      output: { file: bundle, format: "esm" },
      write: true,
    });
  const { module, glueSource } = nodeGlueFactory();
  const plan: PrefetchItem[] = process.env["LAB_PREFETCH_PLAN_FILE"]
    ? (JSON.parse(readFileSync(process.env["LAB_PREFETCH_PLAN_FILE"], "utf8")) as PrefetchItem[])
    : [...LAB_PREFETCH_PLAN];
  const cache = new Map<string, PrefetchResult>();
  const summaries: unknown[] = [];
  const started = Date.now();
  const parts = splitPlan(plan, Number(process.env["LAB_PREFETCH_WORKERS"] ?? 1));
  const workers: Worker[] = [];
  const done = Promise.all(
    parts.map(
      (part) =>
        new Promise<void>((resolve) => {
          const worker = new Worker(bundle, {
            workerData: {
              demoPath,
              demoSize: statSync(demoPath).size,
              glueSource,
              module,
              plan: part,
            },
          });
          workers.push(worker);
          worker.on("message", (message: { type: string; result?: PrefetchResult }) => {
            if (message.type === "result" && message.result)
              cache.set(message.result.key, message.result);
            if (message.type === "done") {
              summaries.push({
                ...(message as object),
                wallMs: Date.now() - started,
                planned: part.length,
              });
              void worker.terminate();
              resolve();
            }
          });
          worker.on("error", () => resolve());
          worker.on("exit", () => resolve());
        }),
    ),
  ).then(() => undefined);
  // LAB_PREFETCH_WAIT=none: take what arrived, stop the rest (they run live).
  const settle = async () => {
    if (process.env["LAB_PREFETCH_WAIT"] === "none") {
      await new Promise((r) => setImmediate(r));
      await Promise.all(workers.map((w) => w.terminate()));
    } else await done;
  };
  return { cache, settle, summary: () => summaries };
}
