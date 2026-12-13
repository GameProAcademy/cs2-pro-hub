// CS2 PRO PARSER LAB — temporary frontend (experimental; never part of the product build).
// Motor A runs on the lab server (Railway); Motor B runs HERE, in this tab's Web Worker, with
// the experimental Browser Parser of PR #630. Results go only to the lab API.
import { runBrowserOfficialParse } from "@/lib/browser-official/browserOfficial.service";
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
    ${engineRow("A", "A — oficial copiado")}${engineRow("B", "B — navegador")}</table>`;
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
  if (metrics?.A && metrics?.B) {
    const keys = ["kills", "deaths", "assists", "adr", "hsPercent", "kast", "sourceRating"];
    html += `<table><tr><th>jogador</th>${keys.map((k) => `<th>${k} A / B</th>`).join("")}</tr>
      ${Object.keys(metrics.A)
        .sort()
        .map(
          (p) =>
            `<tr><td>${esc(p)}</td>${keys
              .map((k) => {
                const va = metrics.A[p]?.[k];
                const vb = metrics.B[p]?.[k];
                return `<td class="${va === vb ? "" : "bad"}">${esc(va)} / ${esc(vb)}</td>`;
              })
              .join("")}</tr>`,
        )
        .join("")}</table>`;
  }
  return html;
}

// ------------------------------------------------------------------ processing
let active: { runId: string; controller: AbortController; poll?: number } | null = null;

function progress(html: string) {
  $("progress").innerHTML = html;
}

$("cancel").addEventListener("click", async () => {
  if (!active) return;
  active.controller.abort();
  await api(`/api/runs/${active.runId}/cancel`, { method: "POST" }).catch(() => undefined);
});

$("start").addEventListener("click", async () => {
  const file = $<HTMLInputElement>("demo").files?.[0];
  if (!file) return progress("<p class='error'>Selecione uma demo.</p>");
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
  const engines = choice === "AB" ? ["A", "B"] : [choice];
  const controller = new AbortController();
  $<HTMLButtonElement>("start").disabled = true;
  $<HTMLButtonElement>("cancel").disabled = false;
  const created = await api("/api/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ engines, size: file.size }),
  });
  const runId = String(created.id);
  active = { runId, controller };
  const local: string[] = [];
  const t0 = performance.now();
  const render = async () => {
    const body = await api(`/api/runs/${runId}`).catch(() => null);
    if (!body) return;
    const run = body.run as Json;
    const er = run.engineRuns as Record<string, Json>;
    const meta = (er.A?.meta ?? {}) as Json;
    progress(`<p>Execução <a href="#" data-run="${esc(runId)}">${esc(runId.slice(0, 8))}</a> · estado <b>${esc(run.state)}</b> · ${sec(performance.now() - t0)}</p>
      <table><tr><th>motor</th><th>estado</th><th>etapa</th><th>memória</th></tr>
      <tr><td>A (Railway)</td><td>${esc(er.A?.state)}</td><td>${esc(er.A?.stage)}</td><td>${mib(meta.currentRssBytes ?? er.A?.peak_memory_bytes)}</td></tr>
      <tr><td>B (navegador)</td><td>${esc(er.B?.state)}</td><td>${esc(local.at(-1) ?? er.B?.stage)}</td><td class="muted">medida ao final</td></tr></table>
      ${(run.comparison as Json | null) ? `<p>Veredito: ${verdict((run.comparison as Json).verdict)}</p>` : ""}`);
    bindRunLinks($("progress"));
    if (["done", "error", "cancelled"].includes(String(run.state))) {
      window.clearInterval(active?.poll);
      $<HTMLButtonElement>("start").disabled = false;
      $<HTMLButtonElement>("cancel").disabled = true;
    }
  };
  active.poll = window.setInterval(() => void render(), 2000);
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
  } else {
    // Engine B only: the server keeps no demo; it records the hash for the history.
    tasks.push(Promise.resolve());
  }
  if (engines.includes("B")) tasks.push(runEngineB(runId, file, controller, local));
  try {
    await Promise.all(tasks);
  } catch (error) {
    local.push(`erro: ${(error as Error).message}`);
  }
  await render();
});

async function runEngineB(runId: string, file: File, controller: AbortController, local: string[]) {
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
      headers: { "X-Lab-Token": token, "Content-Type": "application/gzip" },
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

if (token) void enter();
else showAuth();
