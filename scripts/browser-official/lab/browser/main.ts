// Laboratory page of the browser official-pipeline runner (never part of the product build).
import { runBrowserOfficialParse } from "@/lib/browser-official/browserOfficial.service";

type Lab = {
  status: "idle" | "running" | "done" | "error";
  stages: Array<[string, number]>;
  code?: string;
  summary?: unknown;
  runnerJson?: string | null;
};
const w = window as unknown as {
  __lab: Lab;
  __labCancel?: () => void;
  __labChunk?: (i: number, n: number) => string;
};
w.__lab = { status: "idle", stages: [] };
const status = document.getElementById("status")!;
const input = document.getElementById("demo") as HTMLInputElement;
input.addEventListener("change", async () => {
  const file = input.files?.[0];
  if (!file) return;
  const params = new URLSearchParams(location.search);
  const controller = new AbortController();
  w.__labCancel = () => controller.abort();
  const t0 = performance.now();
  const lab: Lab = { status: "running", stages: [] };
  w.__lab = lab;
  status.textContent = "running";
  try {
    const result = await runBrowserOfficialParse(file, {
      includeParsed: params.get("parsed") === "1",
      digestsOnly: params.get("digests") === "1",
      // Laboratory A/B: ?transport=json|audit, ?input=preload, ?profile=1, ?budget=none
      ...(params.get("transport")
        ? { transport: params.get("transport") as "binary" | "json" | "audit" }
        : {}),
      ...(params.get("input") === "preload" ? { input: "preload" as const } : {}),
      ...(params.get("profile") === "1" ? { profile: true } : {}),
      ...(params.get("gc") === "1" ? { labGcAfterCall: true } : {}),
      ...(params.get("pygc") === "1" ? { labPyGcAfterCall: true } : {}),
      ...(["fresh", "reuse", "bounded"].includes(params.get("instances") ?? "")
        ? { instancePolicy: params.get("instances") as "fresh" | "reuse" | "bounded" }
        : {}),
      ...(params.get("budget") === "none"
        ? { memoryBudgetBytes: null }
        : /^\d+$/.test(params.get("budget") ?? "")
          ? { memoryBudgetBytes: Number(params.get("budget")) }
          : {}),
      signal: controller.signal,
      onStage: (stage) => lab.stages.push([stage, Math.round(performance.now() - t0)]),
      env: { ...(import.meta.env as Record<string, unknown>) },
    });
    lab.summary = {
      envelope: { ...result.envelope, hot: undefined },
      hotSections: Object.keys(result.envelope.hot).sort(),
      timings: result.timings,
      pyodideHeapBytes: result.pyodideHeapBytes,
      calls: result.calls,
      probes: result.probes,
      stageMemory: result.stageMemory,
    };
    lab.runnerJson = result.runnerJson;
    lab.status = "done";
  } catch (error) {
    const e = error as { code?: string; stage?: string | null };
    lab.code =
      (e.code ?? (error instanceof Error ? error.name : "Error")) + (e.stage ? ` @${e.stage}` : "");
    lab.status = "error";
  }
  status.textContent = lab.status + (lab.code ? `: ${lab.code}` : "");
});
w.__labChunk = (index: number, size: number) =>
  (w.__lab.runnerJson ?? "").slice(index * size, (index + 1) * size);
