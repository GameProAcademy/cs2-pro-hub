// Engine B (the experimental Browser Parser) for the lab pages: runs in THIS tab, sends the
// runner result and the browser-side measurements only to the lab API.
import { runBrowserOfficialParse } from "@/lib/browser-official/browserOfficial.service";
// Lab 4.0: the isolated accelerated copies, shipped as text and installed inside the Worker.
import accelSource from "../accel/cs2pro_lab_accel.py?raw";

type Json = Record<string, unknown>;

export interface EngineBOptions {
  instancePolicy?: "fresh" | "reuse" | "bounded";
  pyGcAfterCall?: boolean;
  /** Lab 4.0 experiments (all off by default). */
  labAccel?: boolean;
  labPrefetch?: boolean;
  labPrefetchWorkers?: number;
  labPreimport?: boolean;
  /** Lab 4.0 fase 10: perfil adaptativo escolhido (só registro). */
  adaptive?: { profile: string; reason: string };
}

/** Browser identity from User-Agent Client Hints (Chromium) with a User-Agent fallback. */
export async function browserInfo(): Promise<Json> {
  const nav = navigator as unknown as {
    userAgentData?: {
      platform?: string;
      getHighEntropyValues(keys: string[]): Promise<Record<string, unknown>>;
    };
    deviceMemory?: number;
  };
  let brand: string | null = null;
  let version: string | null = null;
  let platformVersion: string | null = null;
  let arch: string | null = null;
  try {
    const hi = await nav.userAgentData?.getHighEntropyValues([
      "fullVersionList",
      "platformVersion",
      "architecture",
      "bitness",
    ]);
    const list = (hi?.fullVersionList as Array<{ brand: string; version: string }>) ?? [];
    const named =
      list.find((b) => /Edge|Chrome|Opera|Brave/.test(b.brand) && !/Chromium/.test(b.brand)) ??
      list.find((b) => b.brand === "Chromium");
    brand = named?.brand ?? null;
    version = named?.version ?? null;
    platformVersion = (hi?.platformVersion as string) ?? null;
    arch = hi ? `${String(hi.architecture)}-${String(hi.bitness)}` : null;
  } catch {
    /* no client hints (Firefox, Safari) */
  }
  if (!brand) {
    const m = /(Firefox|Edg|Chrome|Version)\/([\d.]+)/.exec(navigator.userAgent);
    brand = m ? (m[1] === "Edg" ? "Microsoft Edge" : m[1] === "Version" ? "Safari" : m[1]!) : null;
    version = m?.[2] ?? null;
  }
  return {
    brand,
    version,
    platform: nav.userAgentData?.platform ?? navigator.platform,
    platformVersion,
    arch,
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemoryGiB: nav.deviceMemory ?? null,
    userAgent: navigator.userAgent,
  };
}

export async function runEngineB(
  runId: string,
  file: File,
  controller: AbortController,
  local: string[],
  auth: Record<string, string>,
  options: EngineBOptions = {},
) {
  const api = async (path: string, init: RequestInit = {}) => {
    const r = await fetch(path, {
      ...init,
      headers: { ...auth, ...(init.headers as Record<string, string> | undefined) },
    });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return (await r.json()) as Record<string, unknown>;
  };
  const browser = await browserInfo();
  // the browser identity goes with the start too: a run that is later abandoned (no finish)
  // still lands in its environment's benchmark group
  await api(`/api/runs/${runId}/engine-b/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ browser }),
  });
  const t0 = performance.now();
  // Lab 3.0, phase 6: Chrome runs a tab that is not the active one ~4x slower (background
  // priority / EcoQoS). How long the page was hidden during this run is recorded with it, so a
  // slow run can be told apart from a slow machine.
  let hiddenMs = 0;
  let hiddenSince = document.visibilityState === "hidden" ? performance.now() : null;
  const onVisibility = () => {
    if (document.visibilityState === "hidden") hiddenSince ??= performance.now();
    else if (hiddenSince !== null) {
      hiddenMs += performance.now() - hiddenSince;
      hiddenSince = null;
    }
  };
  document.addEventListener("visibilitychange", onVisibility);
  // share of the parse wall time (the result upload is not part of wallMs)
  const visibility = (wallMs: number) => {
    const total = hiddenMs + (hiddenSince !== null ? performance.now() - hiddenSince : 0);
    document.removeEventListener("visibilitychange", onVisibility);
    const hidden = Math.min(total, wallMs);
    return {
      hiddenMs: Math.round(hidden),
      hiddenShare: wallMs > 0 ? Math.round((hidden / wallMs) * 100) / 100 : null,
    };
  };
  const stages: Array<[string, number]> = [];
  const finish = (body: Json) =>
    api(`/api/runs/${runId}/engine-b/finish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  // Main-thread JS heap (Chromium's performance.memory): sampled every second. It does NOT
  // include the Worker, Pyodide's heap or WASM memories.
  const perfMemory = () =>
    (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ??
    null;
  const mainHeap = { before: perfMemory(), peak: perfMemory() ?? 0 };
  let lastStage = "started";
  let lastBeat = Date.now();
  const sampler = window.setInterval(() => {
    mainHeap.peak = Math.max(mainHeap.peak, perfMemory() ?? 0);
    // Lab 3.0: heartbeat every 30 s (by the clock: a hidden tab's timers may fire only once a
    // minute), so the server can tell a long RUN from a closed page.
    if (Date.now() - lastBeat >= 30_000) {
      lastBeat = Date.now();
      void api(`/api/runs/${runId}/engine-b/stage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: lastStage }),
      }).catch(() => undefined);
    }
  }, 1000);
  try {
    const result = await runBrowserOfficialParse(file, {
      includeParsed: true,
      digestsOnly: true,
      signal: controller.signal,
      onStage: (stage) => {
        stages.push([stage, Math.round(performance.now() - t0)]);
        lastStage = stage;
        local.push(stage);
        void api(`/api/runs/${runId}/engine-b/stage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stage }),
        }).catch(() => undefined);
      },
      env: { ...(import.meta.env as Record<string, unknown>), VITE_BROWSER_OFFICIAL_PARSER: "lab" },
      ...(options.instancePolicy ? { instancePolicy: options.instancePolicy } : {}),
      ...(options.pyGcAfterCall ? { labPyGcAfterCall: true } : {}),
      ...(options.labAccel ? { labAccelSource: accelSource } : {}),
      ...(options.labPrefetch ? { labPrefetch: true } : {}),
      ...(options.labPrefetchWorkers ? { labPrefetchWorkers: options.labPrefetchWorkers } : {}),
      ...(options.labPreimport ? { labPreimport: true } : {}),
    });
    const wallMs = Math.round(performance.now() - t0);
    local.push("enviando resultado");
    const gz = new Blob([result.runnerJson ?? "{}"])
      .stream()
      .pipeThrough(new CompressionStream("gzip"));
    const upload = await fetch(`/api/runs/${runId}/engine-b/result`, {
      method: "PUT",
      headers: { ...auth, "Content-Type": "application/gzip" },
      body: await new Response(gz).blob(),
    });
    if (!upload.ok) throw new Error(`result upload ${upload.status}`);
    const maxWasm = Math.max(0, ...result.calls.map((c) => c.wasmMemoryBytes ?? 0));
    const heap = result.pyodideHeapBytes ?? 0;
    window.clearInterval(sampler);
    await finish({
      state: "done",
      wallMs,
      // Lower bound of the Worker's memory: Python heap + the largest demoparser2 instance.
      peakMemoryBytes: heap + maxWasm,
      stages,
      timings: result.timings,
      pyodideHeapBytes: heap,
      memory: {
        maxWasmInstanceBytes: maxWasm,
        pythonHeapPeakBytes: heap,
        mainThreadJsHeapBeforeBytes: mainHeap.before,
        mainThreadJsHeapPeakBytes: mainHeap.peak || null,
        mainThreadJsHeapAfterBytes: perfMemory(),
        workerJsHeapPeakBytes:
          Math.max(0, ...(result.stageMemory ?? []).map((m) => m.memory.workerJsHeapBytes ?? 0)) ||
          null,
        stageMemory: result.stageMemory ?? null,
        visibility: visibility(wallMs),
        note:
          "navegador do operador. peakMemoryBytes = heap Python + maior instância WASM (limite " +
          "inferior da memória do Worker; não é a memória total do navegador). O heap JS medido é " +
          "só o da página (performance.memory), sem o Worker.",
      },
      instancePolicy: options.instancePolicy ?? "bounded",
      pyGcAfterCall: options.pyGcAfterCall ?? false,
      labAccel: options.labAccel === true,
      labPrefetch: options.labPrefetch === true,
      labPreimport: options.labPreimport === true,
      labPrefetchWorkers: options.labPrefetch ? (options.labPrefetchWorkers ?? 1) : null,
      labProfile: options.adaptive?.profile ?? null,
      // identity of the experimental code actually run (review I2)
      labAccelSha256: result.lab?.accelSha256 ?? null,
      labPlanSha256: result.lab?.prefetchPlanSha256 ?? null,
      lab4: {
        accel: options.labAccel ?? false,
        prefetch: options.labPrefetch ?? false,
        preimport: options.labPreimport ?? false,
        prefetchWorkers: options.labPrefetchWorkers ?? 1,
        adaptive: options.adaptive ?? null,
        report: result.lab ?? null,
      },
      calls: result.calls.length,
      identity: (result.envelope as unknown as { parser?: unknown }).parser ?? null,
      runnerDigest:
        (result.envelope as unknown as { parser?: { runnerDigest?: string } }).parser
          ?.runnerDigest ?? null,
      browser,
    });
    local.push("concluído");
  } catch (error) {
    window.clearInterval(sampler);
    const failedVisibility = visibility(Math.round(performance.now() - t0));
    const e = error as { code?: string; stage?: string | null; name?: string };
    const code = e.code ?? e.name ?? "Error";
    // The SHA-256 of the demo, hashed only after a failure (the Worker is gone by then), so a
    // failed engine-B-only run still lands in its demo's benchmark group.
    const demoSha256 = await crypto.subtle
      .digest("SHA-256", await file.arrayBuffer())
      .then((d) => [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join(""))
      .catch(() => null);
    await finish({
      demoSha256,
      state: code === "CLIENT_CANCELLED" ? "cancelled" : "error",
      errorType: code,
      memory: { visibility: failedVisibility },
      wallMs: Math.round(performance.now() - t0),
      stages,
      browser,
      instancePolicy: options.instancePolicy ?? "bounded",
      pyGcAfterCall: options.pyGcAfterCall ?? false,
    }).catch(() => undefined);
    local.push(`erro ${code}`);
  }
}
