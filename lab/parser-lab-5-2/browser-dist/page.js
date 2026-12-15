// <define:BUILD>
var define_BUILD_default = { commit: "2e7f03c4b", builtAt: "2026-12-15T00:59:44.442Z" };

// <define:EXPECTED>
var define_EXPECTED_default = { "84a1a4191302bdd2a3bbb5a727842093744b1fb1a228aeec630369e44b622cb2": { name: "test60 (p\xFAblica)", ok: true, fingerprint: "cbaa3c373dfed1872e7f135ccebba3652a0a8c45d28e90b753d87651324fe613" }, "985f5b78847003737acbc3d732edecc5a46056c74c360a743ef71d387d51daa5": { name: "cache112 (privada)", ok: true, fingerprint: "ecc1646356237ec02adfcba3a46601a53380c798e263bb3302fba4189049e91a" } };

// <define:IDENTITY>
var define_IDENTITY_default = { name: "demoparser2", version: "0.42.2", revision: "browser-official:b251853d7de9edf4", semantic_revision: "browser-official:b251853d7de9edf4", build_revision: "pyodide-314.0.8+wasm:bf6e0d34c45a", runtime: "pyodide-wasm-browser" };

// ../lifecycle/runStore.ts
var DB_NAME = "cs2pro-parser-lab-5-2";
var DB_VERSION = 1;
var RUNS = "runs";
var RESULTS = "results";
var MAX_EVENTS = 200;
var STALE_MS = 3e4;
function req(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("transaction aborted"));
  });
}
async function openRunDb(idb = indexedDB) {
  const open = idb.open(DB_NAME, DB_VERSION);
  open.onupgradeneeded = () => {
    const db = open.result;
    if (!db.objectStoreNames.contains(RUNS)) {
      const s = db.createObjectStore(RUNS, { keyPath: "runId" });
      s.createIndex("state", "state");
      s.createIndex("demoHash", "demoHash");
    }
    if (!db.objectStoreNames.contains(RESULTS)) db.createObjectStore(RESULTS);
  };
  return req(open);
}
var RunStore = class {
  constructor(db, now = Date.now) {
    this.db = db;
    this.now = now;
  }
  db;
  now;
  async get(runId) {
    const tx = this.db.transaction(RUNS, "readonly");
    return req(tx.objectStore(RUNS).get(runId));
  }
  async list() {
    const tx = this.db.transaction(RUNS, "readonly");
    return req(tx.objectStore(RUNS).getAll());
  }
  /** A run for this demo hash that is not finished, if any (idempotency: one run per demo). */
  async findOpenByDemo(demoHash) {
    const tx = this.db.transaction(RUNS, "readonly");
    const all = await req(tx.objectStore(RUNS).index("demoHash").getAll(demoHash));
    return all.find((r) => r.state === "queued" || r.state === "running" || r.state === "interrupted");
  }
  /**
   * Idempotent create: get-or-add in ONE readwrite transaction (IndexedDB serializes readwrite
   * transactions on a store), so two tabs creating the same run concurrently get the same record
   * instead of a ConstraintError (found by the two-tab Chrome probe).
   */
  async ensure(input) {
    const tx = this.db.transaction(RUNS, "readwrite");
    const store2 = tx.objectStore(RUNS);
    const existing = await req(store2.get(input.runId));
    const rec = existing ?? this.fresh(input);
    if (!existing) store2.add(rec);
    await done(tx);
    return rec;
  }
  fresh(input) {
    const t = this.now();
    return {
      ...input,
      attempt: 1,
      state: "queued",
      progress: 0,
      stage: "queued",
      createdAt: t,
      updatedAt: t,
      heartbeatAt: t,
      ownerId: "",
      lease: 0,
      progressAt: t,
      progressSeq: 0,
      error: null,
      cancelRequested: false,
      resultKey: null,
      events: []
    };
  }
  async create(input) {
    const t = this.now();
    const rec = {
      ...input,
      attempt: 1,
      state: "queued",
      progress: 0,
      stage: "queued",
      createdAt: t,
      updatedAt: t,
      heartbeatAt: t,
      ownerId: "",
      lease: 0,
      progressAt: t,
      progressSeq: 0,
      error: null,
      cancelRequested: false,
      resultKey: null,
      events: []
    };
    const tx = this.db.transaction(RUNS, "readwrite");
    tx.objectStore(RUNS).add(rec);
    await done(tx);
    return rec;
  }
  /**
   * Read-modify-write in one transaction. `mutate` returns false to leave the record untouched
   * (e.g. a stale owner trying to write after another runner took the run over).
   */
  async update(runId, mutate) {
    const tx = this.db.transaction(RUNS, "readwrite");
    const store2 = tx.objectStore(RUNS);
    const rec = await req(store2.get(runId));
    if (!rec) {
      await done(tx);
      return void 0;
    }
    const keep = mutate(rec);
    if (keep !== false) {
      rec.updatedAt = this.now();
      if (rec.events.length > MAX_EVENTS) rec.events = rec.events.slice(-MAX_EVENTS);
      store2.put(rec);
    }
    await done(tx);
    return rec;
  }
  async event(runId, kind, detail) {
    await this.update(runId, (r) => {
      r.events.push({ at: this.now(), kind, detail });
    });
  }
  /** The runner claims the run (queued, or interrupted for a new attempt). */
  async claim(runId, ownerId) {
    let claimed = false;
    const rec = await this.update(runId, (r) => {
      if (r.state === "queued" || r.state === "interrupted") {
        if (r.state === "interrupted") r.attempt++;
        r.state = "running";
        r.ownerId = ownerId;
        r.lease = (r.lease ?? 0) + 1;
        r.cancelRequested = false;
        r.heartbeatAt = this.now();
        r.progressAt = r.heartbeatAt;
        r.progressSeq = 0;
        r.progress = 0;
        r.stage = "starting";
        r.error = null;
        r.events.push({ at: this.now(), kind: "claim", detail: `${ownerId} attempt ${r.attempt}` });
        claimed = true;
        return;
      }
      return false;
    });
    return claimed ? rec : void 0;
  }
  owns(r, ownerId, lease) {
    return r.state === "running" && r.ownerId === ownerId && r.lease === lease;
  }
  /** Supervisor liveness (timer). Returns ownership and the cancel flag. */
  async heartbeat(runId, ownerId, lease) {
    let owned = false;
    let cancel = false;
    await this.update(runId, (r) => {
      if (!this.owns(r, ownerId, lease)) return false;
      owned = true;
      cancel = r.cancelRequested;
      r.heartbeatAt = this.now();
    });
    return { owned, cancel };
  }
  /** A real engine checkpoint (also a heartbeat). Returns ownership and the cancel flag. */
  async progress(runId, ownerId, lease, progress, stage) {
    let owned = false;
    let cancel = false;
    await this.update(runId, (r) => {
      if (!this.owns(r, ownerId, lease)) return false;
      owned = true;
      cancel = r.cancelRequested;
      r.progress = Math.max(r.progress, Math.max(0, Math.min(1, progress)));
      r.stage = stage;
      r.heartbeatAt = this.now();
      r.progressAt = r.heartbeatAt;
      r.progressSeq++;
    });
    return { owned, cancel };
  }
  /**
   * The result is stored and the state flips to done in one transaction, only for the current
   * lease. A cancel request already recorded wins: the run becomes `cancelled`, nothing is stored.
   */
  async finish(runId, ownerId, lease, result) {
    const tx = this.db.transaction([RUNS, RESULTS], "readwrite");
    const runs = tx.objectStore(RUNS);
    const rec = await req(runs.get(runId));
    let ok = "not-owner";
    if (rec && this.owns(rec, ownerId, lease) && rec.cancelRequested) {
      rec.state = "cancelled";
      rec.error = "cancelled before the result was committed";
      rec.updatedAt = this.now();
      rec.events.push({ at: rec.updatedAt, kind: "cancelled", detail: "at finish" });
      runs.put(rec);
      ok = "cancelled";
    } else if (rec && this.owns(rec, ownerId, lease)) {
      const key = `${runId}#${rec.attempt}`;
      tx.objectStore(RESULTS).put(result, key);
      rec.state = "done";
      rec.progress = 1;
      rec.stage = "done";
      rec.resultKey = key;
      rec.updatedAt = this.now();
      rec.heartbeatAt = rec.updatedAt;
      rec.events.push({ at: rec.updatedAt, kind: "done" });
      runs.put(rec);
      ok = "done";
    }
    await done(tx);
    return ok;
  }
  async fail(runId, ownerId, lease, error, state = "failed") {
    let ok = false;
    await this.update(runId, (r) => {
      if (!this.owns(r, ownerId, lease)) return false;
      r.state = state;
      r.error = error;
      r.events.push({ at: this.now(), kind: state, detail: error });
      ok = true;
    });
    return ok;
  }
  /** Returns the state the run is in after the request (`done` runs are not cancelled). */
  async requestCancel(runId) {
    const rec = await this.update(runId, (r) => {
      if (r.state === "queued" || r.state === "interrupted") {
        r.state = "cancelled";
        r.error = "cancelled by user before start";
      } else if (r.state === "running") r.cancelRequested = true;
      else return false;
      r.events.push({ at: this.now(), kind: "cancel-request" });
    });
    return rec?.state;
  }
  async result(rec) {
    if (!rec.resultKey) return void 0;
    const tx = this.db.transaction(RESULTS, "readonly");
    return req(tx.objectStore(RESULTS).get(rec.resultKey));
  }
  /**
   * Runs marked running whose heartbeat is older than STALE_MS have no live runner (tab closed,
   * page discarded, worker killed): mark them interrupted. Never resumes them by itself.
   */
  async sweepStale(staleMs = STALE_MS) {
    const t = this.now();
    const out = [];
    for (const r of await this.list()) {
      if (r.state !== "running" || t - r.heartbeatAt <= staleMs) continue;
      const rec = await this.update(r.runId, (x) => {
        if (x.state !== "running" || t - x.heartbeatAt <= staleMs) return false;
        x.state = "interrupted";
        x.error = `no heartbeat for ${t - x.heartbeatAt} ms`;
        x.events.push({ at: t, kind: "interrupted", detail: x.error });
      });
      if (rec?.state === "interrupted") out.push(rec);
    }
    return out;
  }
};
async function sha256Hex(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = await crypto.subtle.digest("SHA-256", view);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ../lifecycle/pageLifecycle.ts
var CHANNEL = "cs2pro-parser-lab-5-2";
function watchRun(store2, runId, env, onChange, pollMs = 1e3) {
  let last;
  let stopped = false;
  const refresh = async () => {
    if (stopped) return;
    const r = await store2.get(runId);
    if (!r) return;
    if (!last || r.updatedAt !== last.updatedAt || r.state !== last.state) {
      last = r;
      onChange(r);
    }
    if (r.state === "done" || r.state === "failed" || r.state === "cancelled") stop();
  };
  const log2 = (kind, detail) => {
    if (!stopped) void store2.event(runId, kind, detail).then(refresh);
  };
  const ch = env.BroadcastChannel ? new env.BroadcastChannel(CHANNEL) : null;
  if (ch) ch.onmessage = (m) => {
    if (m.data?.runId === runId) void refresh();
  };
  const setI = env.setInterval;
  const clearI = env.clearInterval;
  const timer = setI(() => void refresh(), pollMs);
  const doc = env.document;
  if (doc) {
    if (doc.wasDiscarded) log2("discarded-reload");
    doc.addEventListener("visibilitychange", () => log2(`visibility:${doc.visibilityState}`));
    doc.addEventListener("freeze", () => log2("freeze"));
    doc.addEventListener("resume", () => log2("resume"));
  }
  env.window?.addEventListener("pagehide", (e) => log2("pagehide", e?.persisted ? "bfcache" : "unload"));
  env.window?.addEventListener("pageshow", (e) => log2("pageshow", e?.persisted ? "bfcache" : "load"));
  function stop() {
    stopped = true;
    clearI(timer);
    ch?.close();
  }
  void refresh();
  return { stop, latest: () => last };
}
async function recoverOnStart(store2) {
  await store2.sweepStale();
  const all = await store2.list();
  return {
    done: all.filter((r) => r.state === "done"),
    interrupted: all.filter((r) => r.state === "interrupted"),
    running: all.filter((r) => r.state === "running")
  };
}

// page.ts
var LAB52_REMOTE = globalThis.LAB52_REMOTE;
var MAX_BYTES = 128 * 1024 * 1024;
var ENGINE_SILENCE_MS = 3e5;
var ENV = /installed_runtime_surface\.(module_path|runtime_surface_digest)$|forensic_contract_v2\.(catalog_digest|capability_inventory_digest|unsigned_contract_digest|deterministic_digest)$|capability_catalog\.catalog_digest$/;
var $ = (id) => document.getElementById(id);
var esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
var log = [];
var say = (m) => {
  log.push(`${(/* @__PURE__ */ new Date()).toISOString().slice(11, 23)} ${m}`);
  $("log").textContent = log.slice(-400).join("\n");
};
var store;
var current = null;
var file = null;
var fileSha = "";
var startedAt = /* @__PURE__ */ new Map();
function compare(ref, got) {
  const sem = [];
  const env = [];
  let leaves = 0;
  const walk = (a, b, p) => {
    if (a && b && typeof a === "object" && typeof b === "object" && !("$sha256" in a) && !("$sha256" in b)) {
      for (const k of /* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b)])) {
        const A = a[k];
        const B = b[k];
        if (A === void 0 || B === void 0) (ENV.test(`${p}.${k}`) ? env : sem).push(`${p}.${k} (only ${A === void 0 ? "browser" : "cpython"})`);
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
async function fingerprint(tree) {
  const lines = [];
  const walk = (n, p) => {
    if (n && typeof n === "object" && !("$sha256" in n)) {
      for (const k of Object.keys(n)) walk(n[k], `${p}.${k}`);
      return;
    }
    if (!ENV.test(p)) lines.push(`${p}=${JSON.stringify(n)}`);
  };
  walk(tree, "$");
  lines.sort();
  return sha256Hex(new TextEncoder().encode(lines.join("\n")));
}
async function verdict(r, res) {
  const exp = define_EXPECTED_default[r.demoHash];
  if (!res) return { verdict: "NO_RESULT" };
  const d = res.digests;
  if (!exp) return { verdict: "NOT_VERIFIED (no reference for this demo)", ok: d.ok };
  const ok = d.ok === true && exp.ok === true;
  const fp = await fingerprint(d.digests);
  if (!exp.digests) return { verdict: ok && fp === exp.fingerprint ? "EQUIVALENT" : "DIFFERENT", fingerprint: fp, expectedFingerprint: exp.fingerprint };
  const c = compare(exp.digests, d.digests);
  return { verdict: ok && c.semantic.length === 0 && fp === exp.fingerprint ? "EQUIVALENT" : "DIFFERENT", fingerprint: fp, expectedFingerprint: exp.fingerprint, digestLeaves: c.leaves, semantic: c.semantic.length, environment: c.environment.length, semanticPaths: c.semantic.slice(0, 20), environmentPaths: c.environment };
}
async function render(r) {
  const res = r.state === "done" ? await store.result(r) : void 0;
  const now = Date.now();
  const summary = {
    run: r.runId,
    demo: define_EXPECTED_default[r.demoHash]?.name ?? r.demoName,
    demoBytes: r.demoBytes,
    state: r.state,
    attempt: r.attempt,
    lease: r.lease,
    stage: r.stage,
    progress: Math.round(r.progress * 1e3) / 10,
    heartbeatAgeMs: now - r.heartbeatAt,
    checkpoints: r.progressSeq,
    error: r.error,
    wallMs: startedAt.has(r.runId) && r.state !== "running" ? r.updatedAt - startedAt.get(r.runId) : null,
    events: r.events.map((e) => `${new Date(e.at).toISOString().slice(11, 19)} ${e.kind}${e.detail ? ` (${e.detail})` : ""}`),
    ...res ? { equivalence: await verdict(r, res), timingsMs: res.timingsMs, adapterPassMs: res.adapterPassMs, engineMemory: res.memory, pyodideHeapMiB: Math.round((res.pyodideHeapBytes ?? 0) / 2 ** 20), transport: res.transport, engine: res.engine, browser: res.userAgent, cores: res.hardwareConcurrency, deviceMemoryGiB: res.deviceMemory } : {}
  };
  $("status").textContent = JSON.stringify(summary, null, 1);
  $("bar").style.width = `${r.progress * 100}%`;
  $("state").textContent = `${r.state} \xB7 ${r.stage}`;
  if (r.state === "done" || r.state === "failed" || r.state === "cancelled") {
    say(`final ${r.state} ${JSON.stringify(summary.equivalence ?? r.error)}`);
    await history();
  }
}
async function history() {
  const all = (await store.list()).sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
  const rows = await Promise.all(
    all.map(async (r) => {
      const res = r.state === "done" ? await store.result(r) : void 0;
      const v = r.state === "done" ? (await verdict(r, res)).verdict : "";
      const t = res?.timingsMs;
      return `<tr><td>${esc(new Date(r.createdAt).toLocaleTimeString())}</td><td>${esc(define_EXPECTED_default[r.demoHash]?.name ?? r.demoName)}</td><td>${esc(r.state)}</td><td>${r.attempt}</td><td>${t ? (t.digests / 1e3).toFixed(1) : ""}</td><td>${esc(v)}</td><td>${esc(r.error ?? "")}</td></tr>`;
    })
  );
  $("hist").innerHTML = `<tr><th>in\xEDcio</th><th>demo</th><th>estado</th><th>tent.</th><th>total s</th><th>equival\xEAncia</th><th>erro</th></tr>${rows.join("")}`;
}
async function start() {
  if (!file) return say("escolha uma demo");
  if (file.size > MAX_BYTES) {
    say(`N\xC3O INICIADO: DEMO_TOO_LARGE (${file.size} bytes > limite do cliente ${MAX_BYTES}); no produto: fallback para o servidor`);
    return;
  }
  const runId = `run-${Date.now()}`;
  await store.ensure({ runId, demoHash: fileSha, demoName: file.name, demoBytes: file.size });
  startedAt.set(runId, Date.now());
  current = runId;
  const sup = new Worker(LAB52_REMOTE?.supervisor ?? new URL("./supervisor-worker.js", import.meta.url), { type: "module", name: "cs2pro-lab52-supervisor" });
  sup.onmessage = (e) => say(`supervisor: ${JSON.stringify(e.data)}`);
  sup.onerror = (e) => say(`supervisor error: ${e.message}`);
  const transport = $("transport").value;
  const engine = $("engine").value;
  sup.postMessage({
    runId,
    ownerId: `sup-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    engineUrl: LAB52_REMOTE?.engine ?? "./engine-worker.js",
    engineSilenceMs: ENGINE_SILENCE_MS,
    job: { file, demoSha256: fileSha, identity: define_IDENTITY_default, pyodideBase: LAB52_REMOTE?.pyodideBase ?? new URL("./pyodide/", location.href).href, wheelsBase: LAB52_REMOTE?.wheelsBase ?? new URL("./wheels/", location.href).href, transport, engine, dp2Base: LAB52_REMOTE?.dp2Base ?? new URL("./dp2/", location.href).href }
  });
  say(`in\xEDcio ${runId} (${file.name}, ${file.size} bytes, ${engine}, ${transport})`);
  watchRun(store, runId, { document, window, BroadcastChannel, setInterval, clearInterval }, (r) => void render(r));
}
async function main() {
  $("build").textContent = `commit ${define_BUILD_default.commit} \xB7 build ${define_BUILD_default.builtAt} \xB7 ${navigator.userAgent}`;
  try {
    store = new RunStore(await openRunDb());
  } catch (e) {
    say(`IndexedDB indispon\xEDvel: ${String(e)}`);
    return;
  }
  const rec = await recoverOnStart(store);
  say(`recupera\xE7\xE3o: done=${rec.done.length} interrupted=${rec.interrupted.map((r) => r.runId).join(",") || "-"} running=${rec.running.map((r) => r.runId).join(",") || "-"}`);
  await history();
  $("file").onchange = async (e) => {
    const f = e.target.files?.[0];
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
    if (!r || !file || r.demoHash !== fileSha) return say("nenhuma execu\xE7\xE3o interrompida desta demo (escolha a mesma demo)");
    current = r.runId;
    startedAt.set(r.runId, Date.now());
    const sup = new Worker(LAB52_REMOTE?.supervisor ?? new URL("./supervisor-worker.js", import.meta.url), { type: "module" });
    sup.onmessage = (e) => say(`supervisor: ${JSON.stringify(e.data)}`);
    sup.postMessage({ runId: r.runId, ownerId: `sup-${Date.now()}`, engineUrl: LAB52_REMOTE?.engine ?? "./engine-worker.js", engineSilenceMs: ENGINE_SILENCE_MS, job: { file, demoSha256: fileSha, identity: define_IDENTITY_default, pyodideBase: LAB52_REMOTE?.pyodideBase ?? new URL("./pyodide/", location.href).href, wheelsBase: LAB52_REMOTE?.wheelsBase ?? new URL("./wheels/", location.href).href, transport: $("transport").value } });
    say(`rein\xEDcio de ${r.runId} (nova tentativa)`);
    watchRun(store, r.runId, { document, window, BroadcastChannel, setInterval, clearInterval }, (x) => void render(x));
  };
  const useFile = async (f) => {
    file = f;
    say(`calculando SHA-256 de ${f.name} (${f.size} bytes)\u2026`);
    fileSha = await sha256Hex(await f.arrayBuffer());
    say(`SHA-256 ${fileSha.slice(0, 16)}\u2026 refer\xEAncia: ${define_EXPECTED_default[fileSha]?.name ?? "nenhuma (resultado ser\xE1 NOT VERIFIED)"}`);
  };
  window.lab = {
    log,
    store: () => store,
    current: () => current,
    async loadPublicDemo(url, name) {
      let b;
      try {
        const cache = await caches.open("cs2pro-lab52-public-demos");
        let r = await cache.match(url);
        if (!r) {
          await cache.add(url);
          r = await cache.match(url);
        }
        b = await r.blob();
      } catch {
        b = await (await fetch(url)).blob();
      }
      await useFile(new File([b], name));
      return fileSha;
    },
    start: async (transport, engine) => {
      if (transport) $("transport").value = transport;
      if (engine) $("engine").value = engine;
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
    }
  };
}
void main();
