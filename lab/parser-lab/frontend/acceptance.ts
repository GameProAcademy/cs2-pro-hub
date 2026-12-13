// CS2 PRO PARSER LAB — public, time-boxed acceptance page (see server/acceptance.py).
// Only the pinned public demoparser test demo is used. The browser downloads it from GitHub,
// verifies its SHA-256, uploads it to the lab through the normal upload route (the server keeps
// it only if the SHA-256 is the pinned one) and runs engine B on the same bytes.
import { runBrowserOfficialParse } from "@/lib/browser-official/browserOfficial.service";
import { CLIENT_DEMO_MAX_BYTES } from "@/lib/client-parser/clientParser.types";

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
const show = (value: Json) => {
  w.__acceptance = value;
  out.insertAdjacentHTML(
    "beforeend",
    `<pre id="result">${JSON.stringify(value, null, 1).replace(/</g, "&lt;")}</pre>`,
  );
};

async function sha256(bytes: ArrayBuffer) {
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function start(variant: "full" | "truncated50") {
  const r = await fetch("/api/acceptance/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ variant, source: "browser" }),
  });
  if (!r.ok)
    throw new Error(`start ${r.status} ${(await r.json().catch(() => ({}))).detail ?? ""}`);
  return (await r.json()) as {
    id: string;
    key: string;
    demo: Json;
    expectedSha256: string;
    bytes: number;
  };
}

async function publicDemo(demo: Json) {
  const t0 = performance.now();
  const bytes = await (await fetch(String(demo.url))).arrayBuffer();
  if ((await sha256(bytes)) !== demo.sha256) throw new Error("demo SHA-256 mismatch");
  log(
    `demo pública baixada do GitHub e verificada (${bytes.byteLength} bytes, ${Math.round(performance.now() - t0)} ms)`,
  );
  return bytes;
}

async function run(variant: "full" | "truncated50") {
  w.__acceptance = { status: "running", variant };
  out.innerHTML = "";
  const started = performance.now();
  const s = await start(variant);
  log(`execução ${s.id.slice(0, 8)} criada (motores A e B)`);
  const auth = { "X-Lab-Acceptance-Key": s.key };
  const demo = await publicDemo(s.demo);
  const bytes = variant === "full" ? demo : demo.slice(0, Math.floor(demo.byteLength / 2));
  if ((await sha256(bytes)) !== s.expectedSha256) throw new Error("variant SHA-256 mismatch");
  const file = new File([bytes], "acceptance.dem");
  const local: string[] = [];
  const t0 = performance.now();
  const upload = fetch(`/api/runs/${s.id}/demo`, {
    method: "PUT",
    headers: { ...auth, "Content-Type": "application/octet-stream" },
    body: file,
  }).then(async (r) => {
    const body = (await r.json().catch(() => ({}))) as Json;
    const ms = Math.round(performance.now() - t0);
    log(`upload para o Railway: HTTP ${r.status} em ${ms} ms`);
    return {
      status: r.status,
      ms,
      serverSha256: body.sha256 ?? null,
      serverUploadMs: body.uploadMs ?? null,
    };
  });
  const [uploaded] = await Promise.all([
    upload,
    runEngineB(s.id, file, new AbortController(), local, auth),
  ]);
  log(`Motor B (este navegador): ${local.at(-1)}`);
  for (;;) {
    const detail = (await (await fetch(`/api/runs/${s.id}`, { headers: auth })).json()) as Json;
    const run = detail.run as Json;
    if (["done", "error", "cancelled"].includes(String(run.state))) {
      const report = detail.report as Json | null;
      const md = await fetch(`/api/runs/${s.id}/report.md`, { headers: auth });
      const json = await fetch(`/api/runs/${s.id}/report.json`, { headers: auth });
      log(`resultado: estado ${String(run.state)}, veredito ${String(report?.verdict ?? "—")}`);
      show({
        status: "done",
        variant,
        runId: s.id,
        state: run.state,
        upload: uploaded,
        verdict: report?.verdict ?? null,
        sameFailure: report?.sameFailure ?? null,
        errorTypes: report?.errorTypes ?? null,
        differences: report?.differences ?? null,
        leafCellsCompared: report?.leafCellsCompared ?? null,
        domains: report?.domains ?? null,
        contractChain: (report?.contractChain as Json | undefined)?.status ?? null,
        chainDigests: (report?.contractChain as Json | undefined)?.digests ?? null,
        reports: {
          markdown: md.status,
          markdownBytes: (await md.text()).length,
          json: json.status,
        },
        engineRuns: run.engineRuns,
        events: (detail.events as Json[]).map((e) => e.message),
        totalMs: Math.round(performance.now() - started),
        browser: {
          userAgent: navigator.userAgent,
          hardwareConcurrency: navigator.hardwareConcurrency,
          deviceMemoryGiB: (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? null,
        },
      });
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}

// Negative: a file that is NOT the pinned demo (same size, one byte changed) must be refused.
async function notPinned() {
  w.__acceptance = { status: "running", check: "not-pinned" };
  out.innerHTML = "";
  const s = await start("full");
  const demo = new Uint8Array(await publicDemo(s.demo));
  demo[demo.length - 1] = demo[demo.length - 1]! ^ 0xff;
  const r = await fetch(`/api/runs/${s.id}/demo`, {
    method: "PUT",
    headers: { "X-Lab-Acceptance-Key": s.key, "Content-Type": "application/octet-stream" },
    body: new Blob([demo]),
  });
  const body = (await r.json().catch(() => ({}))) as Json;
  log(`upload de arquivo não fixado: HTTP ${r.status} ${String(body.detail ?? "")}`);
  // close the run: engine B is not executed for a refused demo
  await fetch(`/api/runs/${s.id}/engine-b/finish`, {
    method: "POST",
    headers: { "X-Lab-Acceptance-Key": s.key, "Content-Type": "application/json" },
    body: JSON.stringify({ state: "cancelled", errorType: "NotRun" }),
  });
  show({
    status: "done",
    check: "not-pinned",
    runId: s.id,
    httpStatus: r.status,
    detail: body.detail ?? null,
  });
}

// The official 128 MiB limit: the browser gate (engine B) and the server admission.
async function limit() {
  w.__acceptance = { status: "running", check: "limit" };
  out.innerHTML = "";
  const oversized = new File([new Uint8Array(CLIENT_DEMO_MAX_BYTES + 1)], "oversized.dem");
  let browserCode = "ACCEPTED";
  try {
    await runBrowserOfficialParse(oversized, {
      env: { ...(import.meta.env as Record<string, unknown>), VITE_BROWSER_OFFICIAL_PARSER: "lab" },
    });
  } catch (error) {
    browserCode = (error as { code?: string }).code ?? String(error);
  }
  const status = (await (await fetch("/api/acceptance/status")).json()) as Json;
  log(`navegador, ${CLIENT_DEMO_MAX_BYTES + 1} bytes: ${browserCode}`);
  show({
    status: "done",
    check: "limit",
    browserLimitBytes: CLIENT_DEMO_MAX_BYTES,
    browserResultFor128MiBPlus1: browserCode,
    server: status.limits ?? null,
  });
}

const bind = (id: string, task: () => Promise<void>) =>
  document.getElementById(id)!.addEventListener("click", () => {
    void task().catch((error: Error) => {
      log(`erro: ${error.message}`);
      w.__acceptance = { status: "error", reason: error.message };
    });
  });
bind("run-full", () => run("full"));
bind("run-truncated", () => run("truncated50"));
bind("run-not-pinned", notPinned);
bind("run-limit", limit);
