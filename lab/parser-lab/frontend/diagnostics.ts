// CS2 PRO PARSER LAB 3.0 — browser diagnostics (phase 6, "why is Chrome slower than Edge").
// Small, fixed workloads that separate the possible causes of a slow Engine B:
//   CPU (plain JS integer loop) · WASM (the same loop compiled to WebAssembly) · allocation/GC
//   (millions of short-lived objects) · memory (WebAssembly.Memory growth, page touching) ·
//   copies (TypedArray.set of 64 MiB) · scheduling (setTimeout(0) latency, concurrent Workers).
// Every workload runs in a fresh dedicated Worker (the parser's context), except the
// main-thread loop and the timer test. No demo, no player data: only timings.

const WASM_LOOP_B64 =
  "AGFzbQEAAAABCwJgAX8Bf2ABfwF8AwMCAAEHDQIDbGNnAAADc3VtAAEKWQIuAQJ/AkADQCACIABPDQEgAUGNzOUAbEHf5rvjA2ohASACQQFqIQIMAAsACyABCygCAXwBfwJAA0AgAiAATw0BIAEgArifoCEBIAJBAWohAgwACwALIAEL";

// One source, used both in the Worker and (for the main-thread probe) here.
const WORKER_SRC = `
const now = () => performance.now();
function jsLoop(n) { let x = 0; for (let i = 0; i < n; i++) x = (x * 1664525 + 1013904223) | 0; return x; }
const tests = {
  js(n) { const t = now(); jsLoop(n); return now() - t; },
  wasm(n, b64) {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const inst = new WebAssembly.Instance(new WebAssembly.Module(bytes));
    // V8 compiles WASM with Liftoff first and tiers up to TurboFan in the background (no on-stack
    // replacement): a long warm-up call, then a pause, so the timed call runs optimised code.
    inst.exports.lcg(n / 4);
    const t = now(); inst.exports.lcg(n); return now() - t;
  },
  alloc(n) {
    const t = now(); let keep = 0;
    for (let round = 0; round < 10; round++) {
      const list = new Array(n);
      for (let i = 0; i < n; i++) list[i] = { a: i, b: i * 2, c: "k" + (i & 1023) };
      keep += list[n - 1].a;
    }
    return now() - t + keep * 0;
  },
  grow(mib) {
    const t = now();
    const mem = new WebAssembly.Memory({ initial: 1, maximum: (mib * 1024 * 1024) / 65536 + 16 });
    for (let size = 64; size <= mib; size += 64) {
      mem.grow((64 * 1024 * 1024) / 65536);
      new Uint8Array(mem.buffer, (size - 64) * 1024 * 1024, 64 * 1024 * 1024).fill(size & 255);
    }
    return now() - t;
  },
  copy(mib) {
    const a = new Uint8Array(mib * 1024 * 1024).fill(7); const b = new Uint8Array(a.length);
    const t = now(); for (let i = 0; i < 10; i++) b.set(a); return now() - t;
  },
};
onmessage = (e) => { const { test, arg, b64 } = e.data; postMessage(tests[test](arg, b64)); };
`;

export interface DiagnosticsResult {
  schema: "cs2pro.parser-lab-diagnostics/1";
  label: string;
  startedAt: string;
  visibilityAtStart: string;
  visibilityAtEnd: string;
  focusAtStart: boolean;
  focusAtEnd: boolean;
  hardwareConcurrency: number;
  rounds: number;
  /** median and all samples (ms) per workload */
  results: Record<string, { median: number; samples: number[]; unit: string }>;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};

function workerUrl() {
  return URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
}

async function inWorker(test: string, arg: number): Promise<number> {
  const url = workerUrl();
  const worker = new Worker(url);
  try {
    return await new Promise<number>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<number>) => resolve(e.data);
      worker.onerror = (e) => reject(new Error(e.message));
      worker.postMessage({ test, arg, b64: WASM_LOOP_B64 });
    });
  } finally {
    worker.terminate();
    URL.revokeObjectURL(url);
  }
}

/** N Workers run the same JS loop at the same time; returns the slowest Worker's time. */
async function concurrent(n: number, iterations: number): Promise<number> {
  const times = await Promise.all(Array.from({ length: n }, () => inWorker("js", iterations)));
  return Math.max(...times);
}

function mainThreadLoop(n: number) {
  const t = performance.now();
  let x = 0;
  for (let i = 0; i < n; i++) x = (x * 1664525 + 1013904223) | 0;
  return performance.now() - t + x * 0;
}

async function timerLatency(count: number) {
  let total = 0;
  for (let i = 0; i < count; i++) {
    const t = performance.now();
    await new Promise((r) => setTimeout(r, 0));
    total += performance.now() - t;
  }
  return total / count;
}

export async function runDiagnostics(
  label: string,
  rounds = 3,
  onProgress: (text: string) => void = () => {},
): Promise<DiagnosticsResult> {
  const plan: Array<[string, string, () => Promise<number> | number]> = [
    ["mainThreadJs", "ms / 2e8 it", () => mainThreadLoop(2e8)],
    ["workerJs", "ms / 2e8 it", () => inWorker("js", 2e8)],
    ["workerWasm", "ms / 2e8 it", () => inWorker("wasm", 2e8)],
    ["workerAlloc", "ms / 10×1e6 obj", () => inWorker("alloc", 1e6)],
    ["workerWasmGrow512", "ms / 512 MiB", () => inWorker("grow", 512)],
    ["workerCopy64", "ms / 10×64 MiB", () => inWorker("copy", 64)],
    ["timerLatency", "ms / setTimeout(0)", () => timerLatency(100)],
    ["concurrent1", "ms (slowest of 1)", () => concurrent(1, 1e8)],
    ["concurrent2", "ms (slowest of 2)", () => concurrent(2, 1e8)],
    ["concurrent4", "ms (slowest of 4)", () => concurrent(4, 1e8)],
  ];
  const out: DiagnosticsResult = {
    schema: "cs2pro.parser-lab-diagnostics/1",
    label,
    startedAt: new Date().toISOString(),
    visibilityAtStart: document.visibilityState,
    visibilityAtEnd: "",
    focusAtStart: document.hasFocus(),
    focusAtEnd: false,
    hardwareConcurrency: navigator.hardwareConcurrency ?? 0,
    rounds,
    results: {},
  };
  const samples: Record<string, number[]> = {};
  for (let r = 1; r <= rounds; r++)
    for (const [name, , fn] of plan) {
      onProgress(`rodada ${r}/${rounds} · ${name}`);
      (samples[name] ??= []).push(Math.round((await fn()) * 10) / 10);
    }
  for (const [name, unit] of plan)
    out.results[name] = { median: median(samples[name]!), samples: samples[name]!, unit };
  out.visibilityAtEnd = document.visibilityState;
  out.focusAtEnd = document.hasFocus();
  return out;
}
