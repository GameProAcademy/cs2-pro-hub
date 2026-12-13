// CS2 PRO PARSER LAB — public, time-boxed acceptance page (see server/acceptance.py).
import { runEngineB } from "./engineB";

type Json = Record<string, unknown>;
const out = document.getElementById("out")!;
const w = window as unknown as { __acceptance: Json };
w.__acceptance = { status: "idle" };
const log = (line: string) => {
  out.insertAdjacentHTML(
    "beforeend",
    `<div>${new Date().toLocaleTimeString()} — ${line.replace(/</g, "&lt;")}</div>`,
  );
};

async function sha256(bytes: ArrayBuffer) {
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function run(variant: "full" | "truncated50") {
  w.__acceptance = { status: "running", variant };
  out.innerHTML = "";
  const started = performance.now();
  const r = await fetch("/api/acceptance/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ variant }),
  });
  if (!r.ok) {
    log(`start refused: ${r.status}`);
    w.__acceptance = { status: "error", reason: `start ${r.status}` };
    return;
  }
  const start = (await r.json()) as { id: string; key: string; demo: Json; expectedSha256: string };
  log(`execução ${start.id.slice(0, 8)} criada; Motor A iniciado no Railway`);
  const auth = { "X-Lab-Acceptance-Key": start.key };
  const t0 = performance.now();
  const demo = await (await fetch(String(start.demo.url))).arrayBuffer();
  if ((await sha256(demo)) !== start.demo.sha256) throw new Error("demo SHA-256 mismatch");
  const bytes = variant === "full" ? demo : demo.slice(0, Math.floor(demo.byteLength / 2));
  if ((await sha256(bytes)) !== start.expectedSha256) throw new Error("variant SHA-256 mismatch");
  log(
    `demo pública baixada e verificada no navegador (${bytes.byteLength} bytes, ${Math.round(performance.now() - t0)} ms)`,
  );
  const file = new File([bytes], "acceptance.dem");
  const local: string[] = [];
  await runEngineB(start.id, file, new AbortController(), local, auth);
  log(`Motor B (este navegador): ${local.at(-1)}`);
  for (;;) {
    const detail = (await (await fetch(`/api/runs/${start.id}`, { headers: auth })).json()) as Json;
    const run = detail.run as Json;
    if (["done", "error", "cancelled"].includes(String(run.state))) {
      const report = detail.report as Json | null;
      w.__acceptance = {
        status: "done",
        variant,
        runId: start.id,
        state: run.state,
        verdict: report?.verdict ?? null,
        differences: report?.differences ?? null,
        domains: report?.domains ?? null,
        contractChain: (report?.contractChain as Json | undefined)?.status ?? null,
        engineRuns: run.engineRuns,
        totalMs: Math.round(performance.now() - started),
        browser: {
          userAgent: navigator.userAgent,
          hardwareConcurrency: navigator.hardwareConcurrency,
        },
      };
      log(`resultado: estado ${String(run.state)}, veredito ${String(report?.verdict ?? "—")}`);
      out.insertAdjacentHTML(
        "beforeend",
        `<pre id="result">${JSON.stringify(w.__acceptance, null, 1).replace(/</g, "&lt;")}</pre>`,
      );
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}

for (const [id, variant] of [
  ["run-full", "full"],
  ["run-truncated", "truncated50"],
] as const)
  document.getElementById(id)!.addEventListener("click", () => {
    void run(variant).catch((error: Error) => {
      log(`erro: ${error.message}`);
      w.__acceptance = { status: "error", reason: error.message };
    });
  });
