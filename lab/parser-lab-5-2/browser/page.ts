// Lab 5.2 — browser test page (laboratory only). Runs the cs2parser engine through the run
// supervisor (Worker) + engine (nested Worker), records every lifecycle signal in IndexedDB, and
// checks the result against the expected digests of the CPython reference (official parser).
import { openRunDb, RunStore, sha256Hex, type RunRecord } from "../lifecycle/runStore";
import { CHANNEL, recoverOnStart, watchRun } from "../lifecycle/pageLifecycle";

/** expected per demo SHA-256: the reference's equivalence fingerprint (tools/fingerprint.py) and, in a
 *  local build only, the full digest tree (for the list of differing paths) */
declare const EXPECTED: Record<string, { name: string; ok: boolean; fingerprint: string; digests?: Record<string, unknown> }>;
/** remote mode (bootstrap.js): worker code comes as blob URLs, assets from the pinned CDN copies */
const LAB52_REMOTE = (globalThis as unknown as { LAB52_REMOTE?: { supervisor: string; engine: string; pyodideBase: string; wheelsBase: string; dp2Base?: string } }).LAB52_REMOTE;
declare const IDENTITY: Record<string, string>;
declare const BUILD: { commit: string; builtAt: string };

const MAX_BYTES = 128 * 1024 * 1024; // product client limit (not raised)
/** measured longest engine silence (official Python after the last bridge call): cache112 49 s in the
 *  container, ~150 s physical (x3.1); 300 s = ~2x that (PARSER_LAB_5_2_WORKER_LIFECYCLE_REPORT.md) */
const ENGINE_SILENCE_MS = 300_000;
const ENV = /installed_runtime_surface\.(module_path|runtime_surface_digest)$|forensic_contract_v2\.(catalog_digest|capability_inventory_digest|unsigned_contract_digest|deterministic_digest)$|capability_catalog\.catalog_digest$/;

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const log: string[] = [];
const say = (m: string) => {
  log.push(`${new Date().toISOString().slice(11, 23)} ${m}`);
  $("log").textContent = log.slice(-400).join("\n");
};
let store: RunStore;
let current: string | null = null;
let file: File | null = null;
let fileSha = "";
const startedAt = new Map<string, number>();

/** compare.py's walk over the digest trees: leaves equal, environment paths apart */
function compare(ref: unknown, got: unknown) {
  const sem: string[] = [];
  const env: string[] = [];
  let leaves = 0;
  const walk = (a: unknown, b: unknown, p: string) => {
    if (a && b && typeof a === "object" && typeof b === "object" && !("$sha256" in (a as object)) && !("$sha256" in (b as object))) {
      for (const k of new Set([...Object.keys(a as object), ...Object.keys(b as object)])) {
        const A = (a as Record<string, unknown>)[k];
        const B = (b as Record<string, unknown>)[k];
        if (A === undefined || B === undefined) (ENV.test(`${p}.${k}`) ? env : sem).push(`${p}.${k} (only ${A === undefined ? "browser" : "cpython"})`);
        else walk(A, B, `${p}.${k}`);
      }
      return;
    }
    leaves++;
    if (JSON.stringify(a) !== JSON.stringify(b)) (ENV.test(p) ? env : sem).push(p);
  };
  walk(ref, got, "$");
  return { leaves, semantic: sem, environment: env };
}

/** SHA-256 over every non-environment digest leaf ("path=leaf" lines, sorted) — same as tools/fingerprint.py */
async function fingerprint(tree: unknown): Promise<string> {
  const lines: string[] = [];
  const walk = (n: unknown, p: string) => {
    if (n && typeof n === "object" && !("$sha256" in (n as object))) {
      for (const k of Object.keys(n as object)) walk((n as Record<string, unknown>)[k], `${p}.${k}`);
      return;
    }
    if (!ENV.test(p)) lines.push(`${p}=${JSON.stringify(n)}`);
  };
  walk(tree, "$");
  lines.sort();
  return sha256Hex(new TextEncoder().encode(lines.join("\n")));
}

async function verdict(r: RunRecord, res: Record<string, unknown> | undefined) {
  const exp = EXPECTED[r.demoHash];
  if (!res) return { verdict: "NO_RESULT" };
  const d = res.digests as { ok: boolean; error_type: string | null; digests: unknown };
  if (!exp) return { verdict: "NOT_VERIFIED (no reference for this demo)", ok: d.ok };
  const ok = d.ok === true && exp.ok === true;
  const fp = await fingerprint(d.digests);
  if (!exp.digests) return { verdict: ok && fp === exp.fingerprint ? "EQUIVALENT" : "DIFFERENT", fingerprint: fp, expectedFingerprint: exp.fingerprint };
  const c = compare(exp.digests, d.digests);
  return { verdict: ok && c.semantic.length === 0 && fp === exp.fingerprint ? "EQUIVALENT" : "DIFFERENT", fingerprint: fp, expectedFingerprint: exp.fingerprint, digestLeaves: c.leaves, semantic: c.semantic.length, environment: c.environment.length, semanticPaths: c.semantic.slice(0, 20), environmentPaths: c.environment };
}

async function render(r: RunRecord) {
  const res = r.state === "done" ? await store.result<Record<string, unknown>>(r) : undefined;
  const now = Date.now();
  const summary = {
    run: r.runId,
    demo: EXPECTED[r.demoHash]?.name ?? r.demoName,
    demoBytes: r.demoBytes,
    state: r.state,
    attempt: r.attempt,
    lease: r.lease,
    stage: r.stage,
    progress: Math.round(r.progress * 1000) / 10,
    heartbeatAgeMs: now - r.heartbeatAt,
    checkpoints: r.progressSeq,
    error: r.error,
    wallMs: startedAt.has(r.runId) && r.state !== "running" ? r.updatedAt - startedAt.get(r.runId)! : null,
    events: r.events.map((e) => `${new Date(e.at).toISOString().slice(11, 19)} ${e.kind}${e.detail ? ` (${e.detail})` : ""}`),
    ...(res ? { equivalence: await verdict(r, res), timingsMs: res.timingsMs, adapterPassMs: res.adapterPassMs, engineMemory: res.memory, pyodideHeapMiB: Math.round(((res.pyodideHeapBytes as number) ?? 0) / 2 ** 20), transport: res.transport, engine: res.engine, browser: res.userAgent, cores: res.hardwareConcurrency, deviceMemoryGiB: res.deviceMemory } : {}),
  };
  $("status").textContent = JSON.stringify(summary, null, 1);
  $("bar").style.width = `${r.progress * 100}%`;
  $("state").textContent = `${r.state} · ${r.stage}`;
  if (r.state === "done" || r.state === "failed" || r.state === "cancelled") {
    say(`final ${r.state} ${JSON.stringify((summary as { equivalence?: unknown }).equivalence ?? r.error)}`);
    await history();
  }
}

async function history() {
  const all = (await store.list()).sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
  const rows = await Promise.all(
    all.map(async (r) => {
      const res = r.state === "done" ? await store.result<Record<string, unknown>>(r) : undefined;
      const v = r.state === "done" ? (await verdict(r, res)).verdict : "";
      const t = res?.timingsMs as Record<string, number> | undefined;
      return `<tr><td>${esc(new Date(r.createdAt).toLocaleTimeString())}</td><td>${esc(EXPECTED[r.demoHash]?.name ?? r.demoName)}</td><td>${esc(r.state)}</td><td>${r.attempt}</td><td>${t ? (t.digests / 1000).toFixed(1) : ""}</td><td>${esc(v)}</td><td>${esc(r.error ?? "")}</td></tr>`;
    }),
  );
  $("hist").innerHTML = `<tr><th>início</th><th>demo</th><th>estado</th><th>tent.</th><th>total s</th><th>equivalência</th><th>erro</th></tr>${rows.join("")}`;
}

async function start() {
  if (!file) return say("escolha uma demo");
  if (file.size > MAX_BYTES) {
    say(`NÃO INICIADO: DEMO_TOO_LARGE (${file.size} bytes > limite do cliente ${MAX_BYTES}); no produto: fallback para o servidor`);
    return;
  }
  const runId = `run-${Date.now()}`;
  await store.ensure({ runId, demoHash: fileSha, demoName: file.name, demoBytes: file.size });
  startedAt.set(runId, Date.now());
  current = runId;
  const sup = new Worker(LAB52_REMOTE?.supervisor ?? new URL("./supervisor-worker.js", import.meta.url), { type: "module", name: "cs2pro-lab52-supervisor" });
  sup.onmessage = (e) => say(`supervisor: ${JSON.stringify(e.data)}`);
  sup.onerror = (e) => say(`supervisor error: ${e.message}`);
  const transport = ($("transport") as HTMLSelectElement).value;
  const engine = ($("engine") as HTMLSelectElement).value;
  sup.postMessage({
    runId,
    ownerId: `sup-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    engineUrl: LAB52_REMOTE?.engine ?? "./engine-worker.js",
    engineSilenceMs: ENGINE_SILENCE_MS,
    job: { file, demoSha256: fileSha, identity: IDENTITY, pyodideBase: LAB52_REMOTE?.pyodideBase ?? new URL("./pyodide/", location.href).href, wheelsBase: LAB52_REMOTE?.wheelsBase ?? new URL("./wheels/", location.href).href, transport, engine, dp2Base: LAB52_REMOTE?.dp2Base ?? new URL("./dp2/", location.href).href },
  });
  say(`início ${runId} (${file.name}, ${file.size} bytes, ${engine}, ${transport})`);
  watchRun(store, runId, { document, window, BroadcastChannel, setInterval, clearInterval }, (r) => void render(r));
}

async function main() {
  $("build").textContent = `commit ${BUILD.commit} · build ${BUILD.builtAt} · ${navigator.userAgent}`;
  try {
    store = new RunStore(await openRunDb());
  } catch (e) {
    say(`IndexedDB indisponível: ${String(e)}`);
    return;
  }
  const rec = await recoverOnStart(store);
  say(`recuperação: done=${rec.done.length} interrupted=${rec.interrupted.map((r) => r.runId).join(",") || "-"} running=${rec.running.map((r) => r.runId).join(",") || "-"}`);
  await history();
  ($("file") as HTMLInputElement).onchange = async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) await useFile(f);
  };
  $("go").onclick = () => void start();
  $("cancel").onclick = async () => {
    if (!current) return;
    const s = await store.requestCancel(current);
    new BroadcastChannel(CHANNEL).postMessage({ runId: current, cancel: true });
    say(`cancelamento pedido (${s})`);
  };
  $("restart").onclick = async () => {
    const r = (await store.list()).filter((x) => x.state === "interrupted").sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!r || !file || r.demoHash !== fileSha) return say("nenhuma execução interrompida desta demo (escolha a mesma demo)");
    current = r.runId;
    startedAt.set(r.runId, Date.now());
    const sup = new Worker(LAB52_REMOTE?.supervisor ?? new URL("./supervisor-worker.js", import.meta.url), { type: "module" });
    sup.onmessage = (e) => say(`supervisor: ${JSON.stringify(e.data)}`);
    sup.postMessage({ runId: r.runId, ownerId: `sup-${Date.now()}`, engineUrl: LAB52_REMOTE?.engine ?? "./engine-worker.js", engineSilenceMs: ENGINE_SILENCE_MS, job: { file, demoSha256: fileSha, identity: IDENTITY, pyodideBase: LAB52_REMOTE?.pyodideBase ?? new URL("./pyodide/", location.href).href, wheelsBase: LAB52_REMOTE?.wheelsBase ?? new URL("./wheels/", location.href).href, transport: ($("transport") as HTMLSelectElement).value } });
    say(`reinício de ${r.runId} (nova tentativa)`);
    watchRun(store, r.runId, { document, window, BroadcastChannel, setInterval, clearInterval }, (x) => void render(x));
  };
  /** automation: a PUBLIC demo fetched by URL (never a private one), then the same path as the file input */
  const useFile = async (f: File) => {
    file = f;
    say(`calculando SHA-256 de ${f.name} (${f.size} bytes)…`);
    fileSha = await sha256Hex(await f.arrayBuffer());
    say(`SHA-256 ${fileSha.slice(0, 16)}… referência: ${EXPECTED[fileSha]?.name ?? "nenhuma (resultado será NOT VERIFIED)"}`);
  };
  (window as unknown as { lab: unknown }).lab = {
    log,
    store: () => store,
    current: () => current,
    async loadPublicDemo(url: string, name: string) {
      // kept in this origin's Cache Storage after the first download (public demos only)
      let b: Blob;
      try {
        const cache = await caches.open("cs2pro-lab52-public-demos");
        let r = await cache.match(url);
        if (!r) {
          await cache.add(url);
          r = await cache.match(url);
        }
        b = await r!.blob();
      } catch {
        b = await (await fetch(url)).blob();
      }
      await useFile(new File([b], name));
      return fileSha;
    },
    start: async (transport?: string, engine?: string) => {
      if (transport) ($("transport") as HTMLSelectElement).value = transport;
      if (engine) ($("engine") as HTMLSelectElement).value = engine;
      await start();
      return current;
    },
    status: () => $("status").textContent,
    /** the client limit: a synthetic file just above 128 MiB must be refused before any work */
    async tryOversize() {
      file = new File([new Uint8Array(MAX_BYTES + 1)], "synthetic-over-128MiB.dem");
      fileSha = "synthetic";
      const before = (await store.list()).length;
      await start();
      return { refused: (await store.list()).length === before, log: log.slice(-1) };
    },
  };
}
void main();
