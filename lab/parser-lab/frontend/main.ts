// CS2 PRO PARSER LAB — temporary frontend (experimental; never part of the product build).
// Motor A runs on the lab server (Railway); Motor B runs HERE, in this tab's Web Worker, with
// the experimental Browser Parser of PR #630. Results go only to the lab API.
import { adviseCapacity, type CapacityAdvice } from "./capacity";
import { runDiagnostics } from "./diagnostics";
import { planAdaptive } from "./adaptive";
import { browserInfo, type EngineBOptions, runEngineB } from "./engineB";
import { CLIENT_DEMO_MAX_BYTES } from "@/lib/client-parser/clientParser.types";

type Json = Record<string, unknown>;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (v: unknown) => String(v ?? "—").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const mib = (b: unknown) => (typeof b === "number" ? `${(b / 1048576).toFixed(0)} MiB` : "—");
const sec = (ms: unknown) => (typeof ms === "number" ? `${(ms / 1000).toFixed(1)} s` : "—");
const verdict = (v: unknown) => (v ? `<span class="verdict ${esc(v)}">${esc(v)}</span>` : "—");

let token = "";
try {
  token = localStorage.getItem("parser-lab-token") ?? "";
} catch {
  /* storage unavailable: ask every time */
}

async function api(path: string, init: RequestInit = {}): Promise<Json> {
  const response = await fetch(path, {
    ...init,
    headers: { "X-Lab-Token": token, ...(init.headers as Record<string, string> | undefined) },
  });
  if (response.status === 401) {
    showAuth("Token inválido ou ausente.");
    throw new Error("LAB_TOKEN_REQUIRED");
  }
  const body = (await response.json().catch(() => ({}))) as Json;
  if (!response.ok) throw new Error(String(body.detail ?? body.error ?? response.status));
  return body;
}

function showAuth(message = "") {
  $("auth").hidden = false;
  $("app").hidden = true;
  $("auth-error").textContent = message;
}

async function enter() {
  try {
    await api("/api/version");
  } catch {
    return;
  }
  $("auth").hidden = true;
  $("app").hidden = false;
  void dashboard();
}

$("save-token").addEventListener("click", () => {
  token = $<HTMLInputElement>("token").value.trim();
  try {
    localStorage.setItem("parser-lab-token", token);
  } catch {
    /* keep in memory only */
  }
  void enter();
});

for (const button of document.querySelectorAll<HTMLButtonElement>("nav button")) {
  button.addEventListener("click", () => {
    document.querySelectorAll("nav button").forEach((b) => b.classList.remove("active"));
    button.classList.add("active");
    document.querySelectorAll<HTMLElement>(".tab").forEach((t) => (t.hidden = true));
    $("detail").hidden = true;
    $(`tab-${button.dataset.tab}`).hidden = false;
    if (button.dataset.tab === "dashboard") void dashboard();
    if (button.dataset.tab === "history") void history();
    if (button.dataset.tab === "isolation") void isolation();
    if (button.dataset.tab === "benchmarks") void benchmarksTab();
    if (button.dataset.tab === "diagnostics") void diagnosticsHistory();
  });
}

// ------------------------------------------------------------------ dashboard
async function dashboard() {
  const [status, version] = await Promise.all([api("/api/status"), api("/api/version")]);
  const stats = status.stats as Json;
  const engines = stats.engines as Record<string, Json>;
  const avail = status.engines as Record<string, Json | boolean>;
  const v = version as Json;
  const card = (k: "A" | "B", label: string, scope: string) => {
    const e = engines[k] ?? {};
    return `<div class="card"><h3>${label}</h3>
      <div>Disponível: ${(avail[k] as Json)?.available ? '<span class="ok">sim</span>' : '<span class="bad">não</span>'}</div>
      <div class="muted">${scope}</div>
      <div>Execuções: ${esc(e.runs)} · concluídas ${esc(e.done)} · erros ${esc(e.errors)} · canceladas ${esc(e.cancelled)}</div>
      <div>Tempo médio: ${sec(e.avgWallMs)}</div>
      <div>Memória média / máxima: ${mib(e.avgPeakMemoryBytes)} / ${mib(e.maxPeakMemoryBytes)}</div></div>`;
  };
  const engineA = v.engineA as Json;
  const disk = status.disk as Json;
  $("tab-dashboard").innerHTML = `
    <h2>Painel</h2>
    <div class="cards">
      ${card("A", "Motor A — OFFICIAL ENGINE CLONE", "servidor do laboratório (Railway)")}
      ${card("B", "Motor B — BROWSER ENGINE", "navegador do operador (não é o Railway)")}
      <div class="card"><h3>Laboratório</h3>
        <div>Execuções: ${esc(stats.runs)} · demos distintas: ${esc(stats.distinctDemos)}</div>
        <div>Comparações: ${esc(JSON.stringify(stats.verdicts))}</div>
        <div>Comparador (cadeia oficial): ${avail.comparatorChain ? '<span class="ok">ok</span>' : '<span class="bad">ausente</span>'}</div>
        <div>Disco livre: ${mib(disk.freeBytes)} de ${mib(disk.totalBytes)}</div>
        <div class="muted">build ${esc(String((v.build as Json).commit).slice(0, 12))} · clone de <code>${esc(String(engineA.sourceCommit).slice(0, 12))}</code></div>
      </div>
    </div>
    <h3>Últimas execuções</h3>${runsTable(status.runs as Json[])}
    <h3>Eventos recentes</h3>
    <table><tr><th>quando</th><th>nível</th><th>execução</th><th>mensagem</th></tr>
    ${(status.events as Json[]).map((e) => `<tr><td>${new Date(Number(e.at) * 1000).toLocaleString()}</td><td>${esc(e.level)}</td><td>${esc(String(e.run_id ?? "").slice(0, 8))}</td><td>${esc(e.message)}</td></tr>`).join("")}
    </table>`;
  bindRunLinks($("tab-dashboard"));
}

function runsTable(runs: Json[]) {
  if (!runs.length) return "<p class='muted'>Nenhuma execução ainda.</p>";
  return `<table><tr><th>execução</th><th>criada</th><th>motores</th><th>estado</th><th>A</th><th>B</th><th>veredito</th></tr>
    ${runs
      .map((r) => {
        const er = r.engineRuns as Record<string, Json>;
        const eng = (k: string) =>
          er[k] && er[k].state !== "skipped"
            ? `${esc(er[k].state)} · ${sec(er[k].wall_ms)} · ${mib(er[k].peak_memory_bytes)}`
            : "—";
        return `<tr><td><a href="#" data-run="${esc(r.id)}">${esc(String(r.id).slice(0, 8))}</a></td>
          <td>${new Date(Number(r.createdAt) * 1000).toLocaleString()}</td><td>${esc((r.engines as string[]).join("+"))}</td>
          <td>${esc(r.state)}</td><td>${eng("A")}</td><td>${eng("B")}</td><td>${verdict(r.verdict)}</td></tr>`;
      })
      .join("")}</table>`;
}

function bindRunLinks(root: HTMLElement) {
  root.querySelectorAll<HTMLAnchorElement>("a[data-run]").forEach((a) =>
    a.addEventListener("click", (event) => {
      event.preventDefault();
      void showRun(a.dataset.run!);
    }),
  );
}

async function history() {
  const body = await api("/api/runs?limit=200");
  $("tab-history").innerHTML = `<h2>Histórico</h2>${runsTable(body.runs as Json[])}`;
  bindRunLinks($("tab-history"));
}

async function isolation() {
  $("tab-isolation").innerHTML = "<h2>Isolamento</h2><p>Executando verificações…</p>";
  const body = await api("/api/isolation");
  $("tab-isolation").innerHTML = `<h2>Isolamento</h2>
    <p>Estado geral: ${body.status === "PASS" ? '<span class="ok">PASS</span>' : '<span class="bad">FAIL</span>'}</p>
    <table><tr><th>verificação</th><th>estado</th><th>detalhe</th></tr>
    ${(body.checks as Json[]).map((c) => `<tr><td>${esc(c.check)}</td><td>${esc(c.status)}</td><td>${esc(c.detail ?? JSON.stringify(c.forbiddenVariablesPresent ?? ""))}</td></tr>`).join("")}
    </table>`;
}

// ------------------------------------------------------------------ run detail
async function showRun(runId: string) {
  const body = await api(`/api/runs/${runId}`);
  const run = body.run as Json;
  const report = body.report as Json | null;
  const er = run.engineRuns as Record<string, Json>;
  const engineRow = (k: string, label: string) => {
    const e = er[k] ?? {};
    return `<tr><td>${label}</td><td>${esc(e.state)}</td><td>${esc(e.stage)}</td><td>${sec(e.wall_ms)}</td>
      <td>${mib(e.peak_memory_bytes)}</td><td>${esc(e.cpu_seconds)}</td><td>${esc(e.resource_scope)}</td><td>${esc(e.error_type)}</td></tr>`;
  };
  let html = `<h2>Execução ${esc(String(run.id).slice(0, 8))}</h2>
    <p>Demo SHA-256 <code>${esc(run.demo_sha256)}</code> · ${mib(run.demo_bytes)} · estado ${esc(run.state)}</p>
    <table><tr><th>motor</th><th>estado</th><th>etapa</th><th>tempo</th><th>pico de memória</th><th>CPU (s)</th><th>onde foi medido</th><th>erro</th></tr>
    ${engineRow("A", "A — oficial copiado")}${engineRow("B", "B — navegador")}</table>
    ${engineDetails(er)}`;
  if (report) {
    const s = report.summaries as Record<string, Json | null>;
    html += `<h3>Comparação ${verdict(report.verdict)}</h3>
      <p>Células comparadas: ${esc(report.leafCellsCompared)} · diferenças ${esc(JSON.stringify(report.differences))}
      · <a href="#" id="dl-json">relatório JSON</a> · <a href="#" id="dl-md">relatório legível</a></p>
      ${domainTable(report.domains as Record<string, Json>)}
      ${s?.A && s?.B ? sideBySide(s.A, s.B) : ""}
      ${chainTable(report.contractChain as Json)}
      <h4>Caminhos com diferença</h4><pre>${esc(JSON.stringify(report.differencePaths, null, 1))}</pre>`;
  }
  html += `<h3>Log</h3><table>${(body.events as Json[]).map((e) => `<tr><td>${new Date(Number(e.at) * 1000).toLocaleTimeString()}</td><td>${esc(e.level)}</td><td>${esc(e.message)}</td></tr>`).join("")}</table>
    <button id="delete-run">Excluir execução e arquivos</button>`;
  document.querySelectorAll<HTMLElement>(".tab").forEach((t) => (t.hidden = true));
  $("detail").hidden = false;
  $("detail").innerHTML = html;
  const download = async (kind: "json" | "md") => {
    const response = await fetch(`/api/runs/${runId}/report.${kind}`, {
      headers: { "X-Lab-Token": token },
    });
    const blob = await response.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `parser-lab-${runId.slice(0, 8)}.${kind}`;
    a.click();
  };
  $("dl-json")?.addEventListener("click", (e) => (e.preventDefault(), void download("json")));
  $("dl-md")?.addEventListener("click", (e) => (e.preventDefault(), void download("md")));
  $("delete-run").addEventListener("click", async () => {
    await api(`/api/runs/${runId}`, { method: "DELETE" });
    $("detail").innerHTML = "<p>Execução excluída.</p>";
  });
}

function engineDetails(er: Record<string, Json>) {
  const a = er.A ?? {};
  const b = er.B ?? {};
  const am = (a.meta ?? {}) as Json;
  const au = (am.usage ?? {}) as Json;
  const bm = (b.meta ?? {}) as Json;
  const bmem = (bm.memory ?? {}) as Json;
  const br = (bm.browser ?? {}) as Json;
  const ident = (e: Json) => {
    const i = e.identity as Json | string | null | undefined;
    return typeof i === "object" && i ? String(i.revision ?? "—") : String(i ?? "—");
  };
  const row = (label: string, value: string) => `<tr><td>${label}</td><td>${value}</td></tr>`;
  const parts: string[] = [];
  if (a.state && a.state !== "skipped")
    parts.push(`<div class="card"><h3>Motor A — servidor</h3><table>
      ${row("versão", `<code>${esc(ident(a))}</code>`)}
      ${row("pico RSS do grupo (amostrado /proc)", mib(am.sampledPeakRssBytes))}
      ${row("pico do processo filho oficial (getrusage)", mib(au.children_maxrss_bytes))}
      ${row("pico do processo do motor (getrusage)", mib(au.self_maxrss_bytes))}
      ${row("CPU filho / motor (s)", `${esc(au.children_cpu_seconds)} / ${esc(au.self_cpu_seconds)}`)}
      ${row("etapas (ms)", `<code>${esc(JSON.stringify(am.stages_ms ?? null))}</code>`)}
      </table><p class="muted">As medidas não são somadas: o pico do grupo já inclui o filho.</p></div>`);
  if (b.state && b.state !== "skipped")
    parts.push(`<div class="card"><h3>Motor B — navegador</h3><table>
      ${row("versão", `<code>${esc(ident(b))}</code>`)}
      ${row("navegador", `${esc(br.brand)} ${esc(br.version)}`)}
      ${row("sistema", `${esc(br.platform)} ${esc(br.platformVersion)} · ${esc(br.arch)} · ${esc(br.hardwareConcurrency)} núcleos · ${esc(br.deviceMemoryGiB)} GiB (aprox.)`)}
      ${row("configuração", `instância ${esc(bm.instancePolicy)} · gc Python ${esc(bm.pyGcAfterCall)}`)}
      ${row("heap Python (Pyodide, pico)", mib(bm.pyodideHeapBytes))}
      ${row("maior instância WASM do demoparser2", mib(bmem.maxWasmInstanceBytes))}
      ${row("heap JS do Worker (pico nas etapas)", mib(bmem.workerJsHeapPeakBytes))}
      ${row("heap JS da página antes / pico / depois", `${mib(bmem.mainThreadJsHeapBeforeBytes)} / ${mib(bmem.mainThreadJsHeapPeakBytes)} / ${mib(bmem.mainThreadJsHeapAfterBytes)}`)}
      </table><p class="muted">Memória total do navegador (processos) não é visível para a página; ela é medida fora dela (Gerenciador de Tarefas) e registrada nos documentos.</p></div>`);
  return parts.length ? `<div class="cards">${parts.join("")}</div>` : "";
}

function domainTable(domains: Record<string, Json>) {
  return `<table><tr><th>domínio</th><th>A = B?</th></tr>${Object.entries(domains ?? {})
    .map(
      ([k, v]) =>
        `<tr><td>${esc(k)}</td><td>${v.equal ? '<span class="ok">igual</span>' : '<span class="bad">diferente</span>'}</td></tr>`,
    )
    .join("")}</table>`;
}

function sideBySide(a: Json, b: Json) {
  const row = (label: string, va: unknown, vb: unknown) => {
    const same = JSON.stringify(va) === JSON.stringify(vb);
    return `<tr><td>${label}</td><td>${esc(typeof va === "object" ? JSON.stringify(va) : va)}</td><td>${esc(typeof vb === "object" ? JSON.stringify(vb) : vb)}</td><td>${same ? '<span class="ok">=</span>' : '<span class="bad">≠</span>'}</td></tr>`;
  };
  const pa = a.perPlayer as Record<string, Json>;
  const pb = b.perPlayer as Record<string, Json>;
  const players = [...new Set([...Object.keys(pa), ...Object.keys(pb)])].sort();
  return `<h4>Lado a lado (jogadores pseudonimizados)</h4>
    <table><tr><th>item</th><th>Motor A</th><th>Motor B</th><th></th></tr>
    ${row("mapa", a.map, b.map)}
    ${row("jogadores", (a.players as Json).count, (b.players as Json).count)}
    ${row("identidades (hash)", (a.players as Json).identityDigest, (b.players as Json).identityDigest)}
    ${row("rounds", (a.rounds as Json).count, (b.rounds as Json).count)}
    ${row("vencedores por lado", (a.rounds as Json).winners, (b.rounds as Json).winners)}
    ${row("eventos de combate", (a.events as Json).combat, (b.events as Json).combat)}
    ${row("eventos de utilitários", (a.events as Json).utility, (b.events as Json).utility)}
    ${row("granadas", a.grenades, b.grenades)}
    ${row("armas (kills)", a.weapons, b.weapons)}
    ${row("qualidade", a.quality, b.quality)}
    </table>
    <table><tr><th>jogador</th><th>K / D / HS / dano / flashes — A</th><th>B</th><th></th></tr>
    ${players
      .map((p) => {
        const f = (x?: Json) =>
          x ? `${x.kills} / ${x.deaths} / ${x.headshots} / ${x.damage} / ${x.flashes}` : "—";
        return `<tr><td>${esc(p)}</td><td>${f(pa[p])}</td><td>${f(pb[p])}</td><td>${JSON.stringify(pa[p]) === JSON.stringify(pb[p]) ? '<span class="ok">=</span>' : '<span class="bad">≠</span>'}</td></tr>`;
      })
      .join("")}</table>`;
}

function chainTable(chain: Json) {
  if (!chain || chain.status === "NOT_RUN")
    return "<p class='muted'>Cadeia de contratos não executada.</p>";
  const digests = chain.digests as Record<string, Json>;
  const metrics = chain.selectedMetrics as Record<string, Record<string, Json>> | undefined;
  let html = `<h4>Cadeia oficial (CANONICAL, integridade, métricas): ${esc(chain.status)}</h4>
    <p>Gate de produção: A ${esc((chain.productionGate as Json)?.A && ((chain.productionGate as Json).A as Json).code)} ·
    B ${esc((chain.productionGate as Json)?.B && ((chain.productionGate as Json).B as Json).code)} (recusa esperada: identidade de laboratório)</p>
    <table><tr><th>artefato</th><th>A = B?</th></tr>${Object.entries(digests ?? {})
      .map(
        ([k, d]) =>
          `<tr><td>${esc(k)}</td><td>${d.equal ? '<span class="ok">igual</span>' : '<span class="bad">diferente</span>'}</td></tr>`,
      )
      .join("")}</table>`;
  const ma = metrics?.A;
  const mb = metrics?.B;
  if (ma && mb) {
    const keys = ["kills", "deaths", "assists", "adr", "hsPercent", "kast", "sourceRating"];
    html += `<table><tr><th>jogador</th>${keys.map((k) => `<th>${k} A / B</th>`).join("")}</tr>
      ${Object.keys(ma)
        .sort()
        .map(
          (p) =>
            `<tr><td>${esc(p)}</td>${keys
              .map((k) => {
                const va = ma[p]?.[k];
                const vb = mb[p]?.[k];
                return `<td class="${va === vb ? "" : "bad"}">${esc(va)} / ${esc(vb)}</td>`;
              })
              .join("")}</tr>`,
        )
        .join("")}</table>`;
  }
  return html;
}

// ------------------------------------------------------------------ processing
// The pinned public test demo of the upstream demoparser repository (same pin as the server).
const PUBLIC_DEMO = {
  url: "https://raw.githubusercontent.com/LaihoE/demoparser/d3767705dc5846d73ed29db50eaeda58778dc934/src/parser/test_demo.dem",
  sha256: "84a1a4191302bdd2a3bbb5a727842093744b1fb1a228aeec630369e44b622cb2",
  bytes: 60601900,
};
let publicDemo: File | null = null;
type Active = { runId: string; controller: AbortController; stop: boolean };
let active = null as Active | null;

const selectedFile = () => publicDemo ?? $<HTMLInputElement>("demo").files?.[0] ?? null;

async function sha256Hex(blob: Blob) {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Experiment H (Lab 3.0): capacity advice shown BEFORE engine B starts.
let advice: (CapacityAdvice & { forBytes: number }) | null = null;
async function showCapacity(bytes: number) {
  const info = await browserInfo().catch(() => ({}) as Json);
  let measured: number | null = null;
  try {
    const summary = await api("/api/benchmarks/summary");
    const mine = ((summary.groups as Json[]) ?? []).filter((g) => {
      const env = (g.environment as Json) ?? {};
      return (
        g.engine === "B" &&
        env.browser === info.brand &&
        env.browserVersion === info.version &&
        typeof (g.wallMs as Json)?.median === "number" &&
        typeof g.demoBytes === "number"
      );
    });
    const rates = mine.map(
      (g) => ((g.wallMs as Json).median as number) / ((g.demoBytes as number) / 1_000_000),
    );
    if (rates.length) measured = rates.sort((a, b) => a - b)[Math.floor(rates.length / 2)]!;
  } catch {
    /* no history: default model */
  }
  advice = {
    forBytes: bytes,
    ...adviseCapacity({
      demoBytes: bytes,
      deviceMemoryGiB: typeof info.deviceMemoryGiB === "number" ? info.deviceMemoryGiB : null,
      cores: typeof info.hardwareConcurrency === "number" ? info.hardwareConcurrency : null,
      measuredMsPerMB: measured,
    }),
  };
  $("capacity").className = `capacity ${advice.level}`;
  $("capacity").innerHTML =
    `<b>Antes de processar no navegador:</b> pico estimado ${esc((advice.estimatedPeakBrowserBytes / 1024 ** 3).toFixed(1))} GiB, ` +
    `tempo estimado ~${esc(advice.estimatedSeconds)} s (${esc(advice.estimateSource)}). ${esc(advice.message)}` +
    (advice.level === "high-risk"
      ? ` <label><input type="checkbox" id="capacity-ack" /> processar no navegador mesmo assim</label>`
      : "");
}

$("demo").addEventListener("change", () => {
  publicDemo = null;
  const f = $<HTMLInputElement>("demo").files?.[0];
  $("file-info").textContent = f ? `arquivo local: ${f.size} bytes` : "";
  if (f) void showCapacity(f.size);
  else {
    advice = null;
    $("capacity").textContent = "";
  }
});

$("public-demo").addEventListener("click", async () => {
  $("file-info").textContent = "baixando a demo pública do GitHub…";
  const response = await fetch(PUBLIC_DEMO.url).catch(() => null);
  if (!response?.ok) {
    $("file-info").textContent = "não foi possível baixar a demo pública (rede ou GitHub)";
    return;
  }
  const bytes = await response.blob();
  const sha = await sha256Hex(bytes);
  if (sha !== PUBLIC_DEMO.sha256 || bytes.size !== PUBLIC_DEMO.bytes) {
    $("file-info").textContent = "a demo baixada não corresponde ao SHA-256 fixado: recusada";
    return;
  }
  publicDemo = new File([bytes], "public-test-demo.dem");
  void showCapacity(bytes.size);
  $("file-info").textContent =
    `demo pública de teste: ${bytes.size} bytes, SHA-256 ${sha.slice(0, 16)}… (conferido)`;
});

function progress(html: string) {
  $("progress").innerHTML = html;
}

$("cancel").addEventListener("click", async () => {
  if (!active) return;
  active.stop = true;
  active.controller.abort();
  if (active.runId)
    await api(`/api/runs/${active.runId}/cancel`, { method: "POST" }).catch(() => undefined);
});

async function runOnce(file: File, engines: string[], options: EngineBOptions, label: string) {
  const controller = new AbortController();
  // The slot exists before the run is created, so a Cancel clicked while it is being created
  // stops THIS run (review M5) and never re-cancels the previous one.
  const slot: Active = { runId: "", controller, stop: active?.stop ?? false };
  active = slot;
  const created = await api("/api/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ engines, size: file.size, note: label }),
  });
  const runId = String(created.id);
  slot.runId = runId;
  if (slot.stop) {
    controller.abort();
    await api(`/api/runs/${runId}/cancel`, { method: "POST" }).catch(() => undefined);
  }
  const local: string[] = [];
  const t0 = performance.now();
  let finished = false;
  // The interval poll and the final wait loop both render; a slower, older response must never
  // overwrite a newer one (it showed engine A "running" after a cancel in Chrome).
  let failures = 0;
  let terminalPolls = 0;
  let issued = 0;
  let shown = 0;
  const render = async () => {
    if (finished) return;
    const seq = ++issued;
    const body = await api(`/api/runs/${runId}`).catch(() => null);
    if (!body) {
      failures += 1;
      return;
    }
    failures = 0;
    if (seq < shown || finished) return;
    shown = seq;
    const run = body.run as Json;
    const er = run.engineRuns as Record<string, Json>;
    const meta = (er.A?.meta ?? {}) as Json;
    progress(`<p>${esc(label)} · execução <a href="#" data-run="${esc(runId)}">${esc(runId.slice(0, 8))}</a> · estado <b>${esc(run.state)}</b> · ${sec(performance.now() - t0)}</p>
      <table><tr><th>motor</th><th>estado</th><th>etapa</th><th>memória agora</th></tr>
      <tr><td>A — servidor (Railway)</td><td>${esc(er.A?.state)}</td><td>${esc(er.A?.stage)}</td><td>${mib(meta.currentRssBytes ?? er.A?.peak_memory_bytes)}</td></tr>
      <tr><td>B — este navegador</td><td>${esc(er.B?.state)}</td><td>${esc(local.at(-1) ?? er.B?.stage)}</td><td class="muted">medida ao final</td></tr></table>
      ${(run.comparison as Json | null) ? `<p>Veredito: ${verdict((run.comparison as Json).verdict)}</p>` : ""}`);
    bindRunLinks($("progress"));
    // A cancelled run turns terminal before engine A's row records the kill: keep polling until
    // no engine is still active (bounded), so the last view never shows A "running".
    const busy = Object.values(er).some((r) =>
      ["pending", "queued", "running"].includes(String(r?.state)),
    );
    if (
      ["done", "error", "cancelled"].includes(String(run.state)) &&
      (!busy || ++terminalPolls > 10)
    )
      finished = true;
  };
  const poll = window.setInterval(() => void render(), 2000);
  const tasks: Promise<unknown>[] = [];
  if (engines.includes("A")) {
    tasks.push(
      fetch(`/api/runs/${runId}/demo`, {
        method: "PUT",
        headers: { "X-Lab-Token": token, "Content-Type": "application/octet-stream" },
        body: file,
        signal: controller.signal,
      })
        .then(async (r) => {
          if (!r.ok)
            throw new Error(`upload: ${(await r.json().catch(() => ({}))).detail ?? r.status}`);
        })
        .catch(async (error: Error) => {
          await api(`/api/runs/${runId}/engine-a/upload-failed`, { method: "POST" }).catch(
            () => undefined,
          );
          throw error;
        }),
    );
  }
  if (engines.includes("B"))
    tasks.push(runEngineB(runId, file, controller, local, { "X-Lab-Token": token }, options));
  try {
    await Promise.all(tasks);
  } catch (error) {
    local.push(`erro: ${(error as Error).message}`);
  }
  // wait for engine A, the comparison and the final state (cancel ends it too)
  while (!finished) {
    await render();
    // the API stopped answering (token changed, server down): stop waiting (review M6)
    if (failures >= 30) {
      progress(
        "<p class='error'>O servidor parou de responder; a execução continua no histórico.</p>",
      );
      break;
    }
    if (!finished) await new Promise((r) => setTimeout(r, 2000));
  }
  window.clearInterval(poll);
  return runId;
}

$("start").addEventListener("click", async () => {
  const file = selectedFile();
  if (!file) return progress("<p class='error'>Selecione uma demo ou use a demo pública.</p>");
  // The official admission limit, checked here AND by the server AND by the engine.
  if (file.size > CLIENT_DEMO_MAX_BYTES)
    return progress(
      `<p class='error'>A demo excede o limite oficial de ${mib(CLIENT_DEMO_MAX_BYTES)}.</p>`,
    );
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (String.fromCharCode(...head) !== "PBDEMS2\u0000")
    return progress(
      "<p class='error'>O arquivo não é uma demo CS2 (assinatura PBDEMS2 ausente).</p>",
    );
  const choice = document.querySelector<HTMLInputElement>("input[name=engine]:checked")!.value;
  // the advice must be the one for THIS file (it is computed asynchronously on selection)
  if (choice !== "A" && advice?.forBytes !== file.size) await showCapacity(file.size);
  if (
    choice !== "A" &&
    advice?.level === "high-risk" &&
    !document.querySelector<HTMLInputElement>("#capacity-ack")?.checked
  )
    return progress(
      "<p class='error'>Risco alto de memória neste computador: use o motor A (servidor) ou confirme o risco acima.</p>",
    );
  const engines = choice === "AB" ? ["A", "B"] : [choice];
  let options: EngineBOptions = {
    instancePolicy: $<HTMLSelectElement>("instance-policy").value as "fresh" | "reuse" | "bounded",
    pyGcAfterCall: $<HTMLInputElement>("py-gc").checked,
    labAccel: $<HTMLInputElement>("lab-accel").checked,
    labPrefetch: $<HTMLInputElement>("lab-prefetch").checked,
    labPreimport: $<HTMLInputElement>("lab-preimport").checked,
  };
  // Lab 4.0 fase 10: perfil adaptativo (substitui as caixas quando não é "manual").
  const profileChoice = $<HTMLSelectElement>("lab-profile").value;
  if (profileChoice !== "manual") {
    const plan = planAdaptive({
      demoBytes: file.size,
      deviceMemoryGiB: (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? null,
      cores: navigator.hardwareConcurrency || null,
      requested: profileChoice as "auto" | "conservador" | "normal" | "avancado",
    });
    options = {
      ...options,
      ...plan.options,
      adaptive: { profile: plan.profile, reason: plan.reason },
    };
  }
  const repeat = Math.min(5, Math.max(1, Number($<HTMLInputElement>("repeat").value) || 1));
  $<HTMLButtonElement>("start").disabled = true;
  $<HTMLButtonElement>("cancel").disabled = false;
  active = null;
  const done: string[] = [];
  try {
    for (let i = 1; i <= repeat; i++) {
      if ((active as Active | null)?.stop) break;
      done.push(await runOnce(file, engines, options, `rodada ${i}/${repeat}`));
    }
  } finally {
    $<HTMLButtonElement>("start").disabled = false;
    $<HTMLButtonElement>("cancel").disabled = true;
    $("progress").insertAdjacentHTML(
      "beforeend",
      `<p class="muted">Execuções desta série: ${done.map((id) => `<a href="#" data-run="${esc(id)}">${esc(id.slice(0, 8))}</a>`).join(" · ")}</p>`,
    );
    bindRunLinks($("progress"));
  }
});

// ------------------------------------------------------------------ benchmarks
const fmtStats = (s: Json | null | undefined, f: (v: unknown) => string) =>
  s ? `${f(s.min)} / ${f(s.median)} / ${f(s.max)} (n=${esc(s.n)})` : "—";

function envLabel(env: Json | null | undefined) {
  if (!env) return "—";
  if (env.kind === "server")
    return `servidor ${esc(env.host)} · ${esc(env.vcpuLimit)} vCPU · ${esc(env.memoryLimitGB)} GB`;
  return `${esc(env.browser)} ${esc(env.browserVersion)} · ${esc(env.os)} ${esc(env.osVersion)} · ${esc(env.cores)} núcleos · ${esc(env.deviceMemoryGiB)} GiB`;
}

async function benchmarksTab() {
  const body = await api("/api/benchmarks/summary");
  const groups = body.groups as Json[];
  const versions = body.versions as Json[];
  const options = versions
    .map(
      (v) =>
        `<option value="${esc(v.engineVersion)}">${esc(v.engine)} · ${esc(String(v.engineVersion).slice(0, 40))} (${esc(v.runs)})</option>`,
    )
    .join("");
  $("tab-benchmarks").innerHTML = `<h2>Benchmarks por versão</h2>
    <p class="muted">Mínimo / mediana / máximo por demo, motor, ambiente, versão do motor e configuração. Ambientes e configurações diferentes nunca são misturados. Memória do Motor A: pico de RSS do grupo de processos no servidor. Memória do Motor B: heap Python + maior instância WASM (limite inferior do Worker, não a memória total do navegador).</p>
    <table><tr><th>demo</th><th>mapa</th><th>motor</th><th>ambiente</th><th>versão</th><th>configuração</th><th>execuções</th><th>tempo</th><th>memória</th><th>CPU (s)</th><th>vereditos</th></tr>
    ${groups
      .map(
        (
          g,
        ) => `<tr><td><code>${esc(String(g.demoSha256).slice(0, 12))}</code><br>${mib(g.demoBytes)}</td><td>${esc(g.map)}</td><td>${esc(g.engine)}</td>
        <td>${envLabel(g.environment as Json)}</td><td><code>${esc(String(g.engineVersion).slice(0, 32))}</code></td><td><code>${esc(g.configKey)}</code></td>
        <td>${esc(g.done)}/${esc(g.runs)}${Number(g.errors) ? ` · <span class="bad">${esc(g.errors)} erro(s)</span>` : ""}${Number(g.cancelled) ? ` · ${esc(g.cancelled)} canc.` : ""}</td>
        <td>${fmtStats(g.wallMs as Json, sec)}</td><td>${fmtStats(g.peakMemoryBytes as Json, mib)}</td>
        <td>${fmtStats(g.cpuSeconds as Json, (v) => (typeof v === "number" ? v.toFixed(1) : "—"))}</td><td>${esc(JSON.stringify(g.verdicts))}</td></tr>`,
      )
      .join("")}</table>
    <h3>Comparar versões</h3>
    <label>Base <select id="bench-base">${options}</select></label>
    <label>Nova <select id="bench-head">${options}</select></label>
    <button id="bench-compare">Comparar</button>
    <div id="bench-result"></div>`;
  $("bench-compare").addEventListener("click", async () => {
    const base = $<HTMLSelectElement>("bench-base").value;
    const head = $<HTMLSelectElement>("bench-head").value;
    const r = await api(
      `/api/benchmarks/compare?base=${encodeURIComponent(base)}&head=${encodeURIComponent(head)}`,
    );
    const pairs = r.pairs as Json[];
    const ratio = (d: Json | null) =>
      d ? `${(((d.ratio as number) - 1) * 100).toFixed(1)}%` : "—";
    $("bench-result").innerHTML = pairs.length
      ? `<table><tr><th>demo</th><th>motor</th><th>ambiente</th><th>configuração</th><th>tempo (mediana)</th><th>memória (mediana)</th><th>vereditos base → nova</th><th>regressões</th></tr>
        ${pairs.map((x) => `<tr><td><code>${esc(String(x.demoSha256).slice(0, 12))}</code></td><td>${esc(x.engine)}</td><td><code>${esc(x.environmentId)}</code></td><td><code>${esc(x.configKey)}</code></td><td>${ratio(x.wallMs as Json)}</td><td>${ratio(x.peakMemoryBytes as Json)}</td><td>${esc(JSON.stringify((x.verdicts as Json).base))} → ${esc(JSON.stringify((x.verdicts as Json).head))}</td><td class="${(x.regressions as string[]).length ? "bad" : "ok"}">${esc((x.regressions as string[]).join("; ") || "nenhuma")}</td></tr>`).join("")}</table>
        <p class="muted">${esc(r.note)}</p>`
      : "<p class='muted'>Nenhuma demo medida nas duas versões no mesmo ambiente.</p>";
  });
}

if (token) void enter();
else showAuth();

// ------------------------------------------------------------------ diagnostics (Lab 3.0)
const DIAG_COLUMNS = [
  "mainThreadJs",
  "workerJs",
  "workerWasm",
  "workerAlloc",
  "workerWasmGrow512",
  "workerCopy64",
  "timerLatency",
  "concurrent1",
  "concurrent2",
  "concurrent4",
];

async function diagnosticsHistory() {
  const body = await api("/api/diagnostics?limit=100").catch(() => ({ rows: [] }));
  const rows = (body.rows as Json[]) ?? [];
  const cell = (r: Json, k: string) => {
    const v = ((r.results as Json)?.results as Record<string, Json> | undefined)?.[k]?.median;
    return typeof v === "number" ? v.toFixed(v < 10 ? 2 : 0) : "—";
  };
  $("diag-history").innerHTML = `<table><thead><tr><th>quando</th><th>rótulo</th><th>navegador</th>
    <th>visível início/fim</th>${DIAG_COLUMNS.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows
      .map((r) => {
        const res = (r.results as Json) ?? {};
        const env = (r.environment as Json) ?? {};
        return `<tr><td>${esc(new Date(Number(r.at) * 1000).toLocaleString())}</td><td>${esc(r.label)}</td>
          <td>${esc(env.browser)} ${esc(env.browserVersion)}</td>
          <td>${esc(res.visibilityAtStart)}/${esc(res.visibilityAtEnd)}</td>
          ${DIAG_COLUMNS.map((c) => `<td>${esc(cell(r, c))}</td>`).join("")}</tr>`;
      })
      .join("")}</tbody></table><p class="note">Medianas em ms (menor é melhor).</p>`;
}

$("diag-run").addEventListener("click", async () => {
  const button = $<HTMLButtonElement>("diag-run");
  button.disabled = true;
  try {
    const rounds = Math.min(7, Math.max(1, Number($<HTMLInputElement>("diag-rounds").value) || 3));
    const label = $<HTMLInputElement>("diag-label").value.trim().slice(0, 80);
    const results = await runDiagnostics(
      label,
      rounds,
      (t) => ($("diag-progress").textContent = t),
    );
    await api("/api/diagnostics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label, browser: await browserInfo(), results }),
    });
    $("diag-progress").textContent = "concluído";
    await diagnosticsHistory();
  } catch (error) {
    $("diag-progress").textContent = `erro: ${String(error).slice(0, 200)}`;
  } finally {
    button.disabled = false;
  }
});
