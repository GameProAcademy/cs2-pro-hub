/**
 * Lab 5.2 changes (see docs/parser-lab/PARSER_LAB_5_2_WORKER_LIFECYCLE_REPORT.md):
 * - lease fencing: every claim increments `lease`; owner writes (progress, finish, fail) must carry
 *   the lease they got, so a runner that lost the run can never write again, even with the same
 *   owner id;
 * - liveness split in two: `heartbeatAt` (the supervisor is alive; written by its timer) and
 *   `progressAt`/`progressSeq` (the engine really advanced; written on engine checkpoints);
 * - finish() is atomic with cancellation: a cancel request recorded before the finish transaction
 *   turns the run into `cancelled` and the result is not stored; after `done`, cancel is a no-op.
 *
 * Lab 5.1 — Front D: durable run records for the browser parser (EXPERIMENTAL, laboratory only).
 *
 * The parse Worker is the only writer of a run's progress and result. It writes them to IndexedDB
 * itself, so the page never depends on a single postMessage that a suspended, frozen or discarded
 * page could miss: whoever opens the page later reads the same record. This module runs in both
 * the Worker and the page (IndexedDB exists in both); it is not imported by the product.
 *
 * States: queued → running → (done | failed | cancelled); running → interrupted when the runner
 * stopped without a terminal state (heartbeat older than the stale limit). An interrupted run is
 * not resumed silently: the page offers a restart, which creates a new attempt of the same run.
 */
export type RunState = "queued" | "running" | "done" | "failed" | "cancelled" | "interrupted";

export interface RunEvent {
  at: number;
  kind: string; // visibility:hidden, freeze, resume, pagehide, discarded-reload, worker-start, …
  detail?: string;
}

export interface RunRecord {
  runId: string;
  demoHash: string; // SHA-256 of the demo bytes (identity of the input)
  demoName: string;
  demoBytes: number;
  attempt: number;
  state: RunState;
  progress: number; // 0..1
  stage: string;
  createdAt: number;
  updatedAt: number;
  heartbeatAt: number;
  ownerId: string; // the runner (worker instance) that holds the run
  lease: number; // fencing token: incremented on every claim
  progressAt: number; // last real engine checkpoint
  progressSeq: number; // number of engine checkpoints of the current attempt
  error: string | null;
  cancelRequested: boolean;
  resultKey: string | null; // key in the results store
  events: RunEvent[];
}

export const DB_NAME = "cs2pro-parser-lab-5-2";
const DB_VERSION = 1;
const RUNS = "runs";
const RESULTS = "results";
const MAX_EVENTS = 200;
export const HEARTBEAT_MS = 2_000;
/**
 * The heartbeat is written by the supervisor (lifecycle/supervisor.ts), whose event loop never runs
 * the parse (the engine is a separate Worker), so a long synchronous parse step does not delay it.
 * 30 s = 15 missed beats: covers timer clamping in a hidden tab (dedicated workers are not
 * subject to Chrome's intensive throttling) and IndexedDB stalls under load.
 */
export const STALE_MS = 30_000;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("transaction aborted"));
  });
}

export async function openRunDb(idb: IDBFactory = indexedDB): Promise<IDBDatabase> {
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

export class RunStore {
  constructor(private readonly db: IDBDatabase, private readonly now: () => number = Date.now) {}

  async get(runId: string): Promise<RunRecord | undefined> {
    const tx = this.db.transaction(RUNS, "readonly");
    return req(tx.objectStore(RUNS).get(runId)) as Promise<RunRecord | undefined>;
  }

  async list(): Promise<RunRecord[]> {
    const tx = this.db.transaction(RUNS, "readonly");
    return req(tx.objectStore(RUNS).getAll()) as Promise<RunRecord[]>;
  }

  /** A run for this demo hash that is not finished, if any (idempotency: one run per demo). */
  async findOpenByDemo(demoHash: string): Promise<RunRecord | undefined> {
    const tx = this.db.transaction(RUNS, "readonly");
    const all = (await req(tx.objectStore(RUNS).index("demoHash").getAll(demoHash))) as RunRecord[];
    // an interrupted run is still open (it waits for a restart): a new run must not be created beside it
    return all.find((r) => r.state === "queued" || r.state === "running" || r.state === "interrupted");
  }

  /**
   * Idempotent create: get-or-add in ONE readwrite transaction (IndexedDB serializes readwrite
   * transactions on a store), so two tabs creating the same run concurrently get the same record
   * instead of a ConstraintError (found by the two-tab Chrome probe).
   */
  async ensure(input: { runId: string; demoHash: string; demoName: string; demoBytes: number }): Promise<RunRecord> {
    const tx = this.db.transaction(RUNS, "readwrite");
    const store = tx.objectStore(RUNS);
    const existing = (await req(store.get(input.runId))) as RunRecord | undefined;
    const rec = existing ?? this.fresh(input);
    if (!existing) store.add(rec);
    await done(tx);
    return rec;
  }

  private fresh(input: { runId: string; demoHash: string; demoName: string; demoBytes: number }): RunRecord {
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
      events: [],
    };
  }

  async create(input: { runId: string; demoHash: string; demoName: string; demoBytes: number }): Promise<RunRecord> {
    const t = this.now();
    const rec: RunRecord = {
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
      events: [],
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
  async update(runId: string, mutate: (r: RunRecord) => boolean | void): Promise<RunRecord | undefined> {
    const tx = this.db.transaction(RUNS, "readwrite");
    const store = tx.objectStore(RUNS);
    const rec = (await req(store.get(runId))) as RunRecord | undefined;
    if (!rec) {
      await done(tx);
      return undefined;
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

  async event(runId: string, kind: string, detail?: string): Promise<void> {
    await this.update(runId, (r) => {
      r.events.push({ at: this.now(), kind, detail });
    });
  }

  /** The runner claims the run (queued, or interrupted for a new attempt). */
  async claim(runId: string, ownerId: string): Promise<RunRecord | undefined> {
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
    return claimed ? rec : undefined;
  }

  private owns(r: RunRecord, ownerId: string, lease: number) {
    return r.state === "running" && r.ownerId === ownerId && r.lease === lease;
  }

  /** Supervisor liveness (timer). Returns ownership and the cancel flag. */
  async heartbeat(runId: string, ownerId: string, lease: number): Promise<{ owned: boolean; cancel: boolean }> {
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
  async progress(runId: string, ownerId: string, lease: number, progress: number, stage: string): Promise<{ owned: boolean; cancel: boolean }> {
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
  async finish(runId: string, ownerId: string, lease: number, result: unknown): Promise<"done" | "cancelled" | "not-owner"> {
    const tx = this.db.transaction([RUNS, RESULTS], "readwrite");
    const runs = tx.objectStore(RUNS);
    const rec = (await req(runs.get(runId))) as RunRecord | undefined;
    let ok: "done" | "cancelled" | "not-owner" = "not-owner";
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

  async fail(runId: string, ownerId: string, lease: number, error: string, state: "failed" | "cancelled" = "failed"): Promise<boolean> {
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
  async requestCancel(runId: string): Promise<RunState | undefined> {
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

  async result<T = unknown>(rec: RunRecord): Promise<T | undefined> {
    if (!rec.resultKey) return undefined;
    const tx = this.db.transaction(RESULTS, "readonly");
    return req(tx.objectStore(RESULTS).get(rec.resultKey)) as Promise<T | undefined>;
  }

  /**
   * Runs marked running whose heartbeat is older than STALE_MS have no live runner (tab closed,
   * page discarded, worker killed): mark them interrupted. Never resumes them by itself.
   */
  async sweepStale(staleMs = STALE_MS): Promise<RunRecord[]> {
    const t = this.now();
    const out: RunRecord[] = [];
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
}

export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = await crypto.subtle.digest("SHA-256", view as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
