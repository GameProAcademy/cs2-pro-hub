// ../lifecycle/runStore.ts
var DB_NAME = "cs2pro-parser-lab-5-2";
var DB_VERSION = 1;
var RUNS = "runs";
var RESULTS = "results";
var MAX_EVENTS = 200;
var HEARTBEAT_MS = 2e3;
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
    const store = tx.objectStore(RUNS);
    const existing = await req(store.get(input.runId));
    const rec = existing ?? this.fresh(input);
    if (!existing) store.add(rec);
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
    const store = tx.objectStore(RUNS);
    const rec = await req(store.get(runId));
    if (!rec) {
      await done(tx);
      return void 0;
    }
    const keep = mutate(rec);
    if (keep !== false) {
      rec.updatedAt = this.now();
      if (rec.events.length > MAX_EVENTS) rec.events = rec.events.slice(-MAX_EVENTS);
      store.put(rec);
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

// ../lifecycle/pageLifecycle.ts
var CHANNEL = "cs2pro-parser-lab-5-2";

// ../lifecycle/supervisor.ts
function superviseRun(store, runId, ownerId, startEngine, opts, env) {
  return new Promise((resolve) => {
    void (async () => {
      let claimed;
      try {
        claimed = await store.claim(runId, ownerId);
      } catch {
        return resolve("failed");
      }
      if (!claimed) return resolve("not-claimed");
      const lease = claimed.lease;
      const ch = env.BroadcastChannel ? new env.BroadcastChannel(CHANNEL) : null;
      const notify = () => ch?.postMessage({ runId });
      notify();
      let finished = false;
      let engine = null;
      let lastEngineAt = env.now();
      let lastWriteAt = 0;
      let pending = null;
      let chain = Promise.resolve();
      const serial = (f) => {
        const p = chain.then(f);
        chain = p.catch(() => void 0);
        return p;
      };
      const setI = env.setInterval;
      const clearI = env.clearInterval;
      const end = (outcome) => {
        if (finished) return;
        finished = true;
        clearI(timer);
        try {
          engine?.terminate();
        } catch {
        }
        notify();
        ch?.close();
        resolve(outcome);
      };
      const stop = (state, error) => serial(async () => {
        if (finished) return;
        try {
          engine?.terminate();
        } catch {
        }
        const ok = await store.fail(runId, ownerId, lease, error, state);
        end(ok ? state : "lost");
      });
      const react = (r) => {
        if (!r.owned) return end("lost");
        if (r.cancel) void stop("cancelled", "cancelled by user");
      };
      const writeProgress = () => serial(async () => {
        if (finished || !pending) return;
        const p = pending;
        pending = null;
        lastWriteAt = env.now();
        react(await store.progress(runId, ownerId, lease, p.progress, p.stage));
        notify();
      });
      const timer = setI(() => {
        if (finished) return;
        if (env.now() - lastEngineAt > opts.engineSilenceMs) {
          void stop("failed", `engine silent for ${env.now() - lastEngineAt} ms`);
          return;
        }
        if (pending) void writeProgress();
        else void serial(async () => finished ? void 0 : react(await store.heartbeat(runId, ownerId, lease)));
      }, opts.heartbeatMs ?? HEARTBEAT_MS);
      if (ch)
        ch.onmessage = (m) => {
          const d = m.data;
          if (d?.runId === runId && d.cancel)
            void serial(async () => finished ? void 0 : react(await store.heartbeat(runId, ownerId, lease)));
        };
      try {
        engine = startEngine();
      } catch (e) {
        void stop("failed", `engine did not start: ${String(e?.message ?? e)}`);
        return;
      }
      engine.onerror = (e) => void stop("failed", `engine crashed: ${e}`);
      engine.onmessage = (m) => {
        if (finished) return;
        lastEngineAt = env.now();
        if (m.type === "progress") {
          pending = { progress: m.progress, stage: m.stage };
          if (env.now() - lastWriteAt >= (opts.progressWriteMs ?? 1e3)) void writeProgress();
        } else if (m.type === "error") void stop("failed", m.error);
        else if (m.type === "result")
          void serial(async () => {
            if (finished) return;
            const r = await store.finish(runId, ownerId, lease, m.result);
            end(r === "done" ? "done" : r === "cancelled" ? "cancelled" : "lost");
          });
      };
    })();
  });
}

// ../lifecycle/workerEngine.ts
function workerEngine(url, init, WorkerCtor = Worker) {
  const w = new WorkerCtor(url, { type: "module" });
  const h = {
    onmessage: null,
    onerror: null,
    terminate: () => w.terminate()
  };
  w.onmessage = (e) => h.onmessage?.(e.data);
  w.onerror = (e) => {
    e.preventDefault?.();
    h.onerror?.(e.message || "worker error");
  };
  w.onmessageerror = () => h.onerror?.("message could not be deserialized");
  w.postMessage(init);
  return h;
}

// ../lifecycle/browser/supervisor-worker.ts
self.onmessage = async (e) => {
  const { runId, ownerId, engineUrl, job, engineSilenceMs } = e.data;
  const store = new RunStore(await openRunDb());
  const outcome = await superviseRun(
    store,
    runId,
    ownerId,
    () => workerEngine(new URL(engineUrl, self.location.href), job),
    { engineSilenceMs },
    { setInterval, clearInterval, now: Date.now, BroadcastChannel }
  );
  self.postMessage({ runId, outcome });
};
