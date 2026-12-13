// Engine B (the experimental Browser Parser) for the lab pages: runs in THIS tab, sends the
// runner result and the browser-side measurements only to the lab API.
import { runBrowserOfficialParse } from "@/lib/browser-official/browserOfficial.service";

type Json = Record<string, unknown>;

export async function runEngineB(
  runId: string,
  file: File,
  controller: AbortController,
  local: string[],
  auth: Record<string, string>,
) {
  const api = async (path: string, init: RequestInit = {}) => {
    const r = await fetch(path, {
      ...init,
      headers: { ...auth, ...(init.headers as Record<string, string> | undefined) },
    });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return (await r.json()) as Record<string, unknown>;
  };
  await api(`/api/runs/${runId}/engine-b/start`, { method: "POST" });
  const t0 = performance.now();
  const stages: Array<[string, number]> = [];
  const finish = (body: Json) =>
    api(`/api/runs/${runId}/engine-b/finish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const browser = {
    userAgent: navigator.userAgent,
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemoryGiB: (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? null,
  };
  try {
    const result = await runBrowserOfficialParse(file, {
      includeParsed: true,
      digestsOnly: true,
      signal: controller.signal,
      onStage: (stage) => {
        stages.push([stage, Math.round(performance.now() - t0)]);
        local.push(stage);
        void api(`/api/runs/${runId}/engine-b/stage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stage }),
        }).catch(() => undefined);
      },
      env: { ...(import.meta.env as Record<string, unknown>), VITE_BROWSER_OFFICIAL_PARSER: "lab" },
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
    const jsMemory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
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
        mainThreadJsHeapBytes: jsMemory?.usedJSHeapSize ?? null,
        note: "navegador do operador; estimativa = heap Python + maior instância WASM",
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
    const e = error as { code?: string; stage?: string | null; name?: string };
    const code = e.code ?? e.name ?? "Error";
    await finish({
      state: code === "CLIENT_CANCELLED" ? "cancelled" : "error",
      errorType: code,
      wallMs: Math.round(performance.now() - t0),
      stages,
      browser,
    }).catch(() => undefined);
    local.push(`erro ${code}`);
  }
}
