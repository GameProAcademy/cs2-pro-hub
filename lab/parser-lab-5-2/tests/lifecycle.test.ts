// Lab 5.2 — run store + supervisor (fake IndexedDB, fake clock and timers, fake engine).
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { openRunDb, RunStore, STALE_MS, sha256Hex } from "../lifecycle/runStore";
import { recoverOnStart, watchRun } from "../lifecycle/pageLifecycle";
import { superviseRun, type EngineHandle, type EngineMessage, type SupervisorOutcome } from "../lifecycle/supervisor";

async function freshStore(now?: () => number) {
  const { IDBFactory } = await import("fake-indexeddb");
  return new RunStore(await openRunDb(new IDBFactory()), now);
}
const flush = async (n = 30) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

/** Fake clock + intervals driven by the test. */
function fakeEnv() {
  const clock = { t: 1_000_000 };
  const timers = new Map<number, { f: () => void; every: number; next: number }>();
  let id = 0;
  const env = {
    now: () => clock.t,
    setInterval: ((f: () => void, every: number) => {
      timers.set(++id, { f, every, next: clock.t + every });
      return id;
    }) as unknown as typeof setInterval,
    clearInterval: ((i: number) => void timers.delete(i)) as unknown as typeof clearInterval,
  };
  const advance = async (ms: number) => {
    const end = clock.t + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, x]) => x.next <= end).sort((a, b) => a[1].next - b[1].next)[0];
      if (!due) break;
      clock.t = due[1].next;
      due[1].next += due[1].every;
      due[1].f();
      await flush();
    }
    clock.t = end;
    await flush();
  };
  return { clock, env, advance, timers };
}

function fakeEngine() {
  const e = { terminated: false, handle: null as EngineHandle | null };
  const start = () => {
    e.handle = { onmessage: null, onerror: null, terminate: () => void (e.terminated = true) };
    return e.handle;
  };
  const emit = async (m: EngineMessage) => {
    e.handle!.onmessage?.(m);
    await flush();
  };
  return { e, start, emit };
}

async function setup(runId: string) {
  const f = fakeEnv();
  const store = await freshStore(f.env.now);
  await store.create({ runId, demoHash: "h", demoName: "d.dem", demoBytes: 10 });
  return { ...f, store };
}

describe("supervisor + run store", () => {
  it("done: checkpoints are progress, the result is committed with the state", async () => {
    const { store, env } = await setup("r1");
    const eng = fakeEngine();
    const out = superviseRun(store, "r1", "S", eng.start, { engineSilenceMs: 60_000 }, env);
    await flush();
    await eng.emit({ type: "progress", progress: 0.5, stage: "parse" });
    const mid = (await store.get("r1"))!;
    expect(mid.state).toBe("running");
    expect(mid.progressSeq).toBe(1);
    expect(mid.lease).toBe(1);
    await eng.emit({ type: "result", result: { hot: 1 } });
    expect(await out).toBe("done");
    const rec = (await store.get("r1"))!;
    expect(rec.state).toBe("done");
    expect(await store.result(rec)).toEqual({ hot: 1 });
    expect(eng.e.terminated).toBe(true);
  });

  it("heartbeat keeps a run alive while the engine is blocked; a silent engine fails the run", async () => {
    const { store, env, advance, clock } = await setup("r2");
    const eng = fakeEngine();
    const out = superviseRun(store, "r2", "S", eng.start, { engineSilenceMs: 40_000 }, env);
    await flush();
    await advance(35_000); // engine blocked, no message: supervisor still beats
    expect(clock.t - (await store.get("r2"))!.heartbeatAt).toBeLessThanOrEqual(2_000);
    expect(await store.sweepStale()).toEqual([]); // not interrupted
    await advance(10_000); // beyond the silence limit
    expect(await out).toBe("failed");
    const rec = (await store.get("r2"))!;
    expect(rec.state).toBe("failed");
    expect(rec.error).toMatch(/engine silent/);
    expect(eng.e.terminated).toBe(true);
  });

  it("cancel during a blocked engine call: seen at the next heartbeat, engine terminated", async () => {
    const { store, env, advance } = await setup("r3");
    const eng = fakeEngine();
    const out = superviseRun(store, "r3", "S", eng.start, { engineSilenceMs: 60_000 }, env);
    await flush();
    expect(await store.requestCancel("r3")).toBe("running");
    await advance(2_000);
    expect(await out).toBe("cancelled");
    expect(eng.e.terminated).toBe(true);
    expect((await store.get("r3"))!.state).toBe("cancelled");
  });

  it("cancel recorded before the result commit wins: no result stored (finish race)", async () => {
    const { store, env } = await setup("r4");
    const eng = fakeEngine();
    const out = superviseRun(store, "r4", "S", eng.start, { engineSilenceMs: 60_000 }, env);
    await flush();
    await store.requestCancel("r4"); // after the last checkpoint, before the result
    await eng.emit({ type: "result", result: { hot: 1 } });
    expect(await out).toBe("cancelled");
    const rec = (await store.get("r4"))!;
    expect(rec.state).toBe("cancelled");
    expect(rec.resultKey).toBeNull();
  });

  it("cancel after done is a no-op: the committed result stays valid", async () => {
    const { store, env } = await setup("r5");
    const eng = fakeEngine();
    const out = superviseRun(store, "r5", "S", eng.start, { engineSilenceMs: 60_000 }, env);
    await flush();
    await eng.emit({ type: "result", result: 7 });
    expect(await out).toBe("done");
    expect(await store.requestCancel("r5")).toBe("done");
    const rec = (await store.get("r5"))!;
    expect(rec.cancelRequested).toBe(false);
    expect(await store.result(rec)).toBe(7);
  });

  it("engine crash (worker error, e.g. out of memory) fails the run", async () => {
    const { store, env } = await setup("r6");
    const eng = fakeEngine();
    const out = superviseRun(store, "r6", "S", eng.start, { engineSilenceMs: 60_000 }, env);
    await flush();
    eng.e.handle!.onerror!("RangeError: Out of memory");
    expect(await out).toBe("failed");
    expect((await store.get("r6"))!.error).toMatch(/crashed: RangeError/);
  });

  it("two supervisors (two tabs) on one run: exactly one claims", async () => {
    const { store, env } = await setup("r7");
    const a = fakeEngine();
    const b = fakeEngine();
    const pa = superviseRun(store, "r7", "A", a.start, { engineSilenceMs: 60_000 }, env);
    const pb = superviseRun(store, "r7", "B", b.start, { engineSilenceMs: 60_000 }, env);
    await flush();
    const started = [a.e.handle, b.e.handle].filter(Boolean).length;
    expect(started).toBe(1);
    const winner = a.e.handle ? a : b;
    await winner.emit({ type: "result", result: "x" });
    const outs = (await Promise.all([pa, pb])).sort();
    expect(outs).toEqual(["done", "not-claimed"] as SupervisorOutcome[]);
  });

  it("fencing: a runner that lost the run (stale, re-claimed) can never write, even with the same owner id", async () => {
    const { store, clock } = await setup("r8");
    const first = (await store.claim("r8", "S"))!;
    clock.t += STALE_MS + 1;
    expect((await store.sweepStale()).map((r) => r.runId)).toEqual(["r8"]);
    const second = (await store.claim("r8", "S"))!; // same owner id, new attempt
    expect(second.attempt).toBe(2);
    expect(second.lease).toBe(first.lease + 1);
    expect((await store.progress("r8", "S", first.lease, 0.9, "late")).owned).toBe(false);
    expect(await store.finish("r8", "S", first.lease, { forged: true })).toBe("not-owner");
    expect(await store.fail("r8", "S", first.lease, "late failure")).toBe(false);
    const rec = (await store.get("r8"))!;
    expect(rec.state).toBe("running");
    expect(rec.resultKey).toBeNull();
    expect(await store.finish("r8", "S", second.lease, { ok: true })).toBe("done");
  });

  it("a supervisor that disappeared (tab closed) leaves a run that becomes interrupted; restart = new attempt", async () => {
    const { store, env, clock, timers } = await setup("r9");
    const eng = fakeEngine();
    void superviseRun(store, "r9", "S", eng.start, { engineSilenceMs: 60_000 }, env);
    await flush();
    timers.clear(); // the tab is gone: no more timers
    clock.t += STALE_MS + 1;
    const rec = await recoverOnStart(store);
    expect(rec.interrupted.map((r) => r.runId)).toEqual(["r9"]);
    const again = await store.claim("r9", "S2");
    expect(again?.attempt).toBe(2);
  });

  it("the watcher reads the record (no single message to lose) and logs lifecycle signals", async () => {
    const store = await freshStore();
    await store.create({ runId: "w1", demoHash: "h", demoName: "d", demoBytes: 1 });
    const listeners: Record<string, () => void> = {};
    const doc = { visibilityState: "hidden", wasDiscarded: true, addEventListener: (k: string, f: () => void) => (listeners[k] = f) };
    const noTimers = { setInterval: (() => 0) as unknown as typeof setInterval, clearInterval: (() => {}) as typeof clearInterval };
    const w = watchRun(store, "w1", { document: doc, ...noTimers }, () => {});
    listeners["visibilitychange"]!();
    listeners["freeze"]!();
    const c = (await store.claim("w1", "A"))!;
    await store.finish("w1", "A", c.lease, 42);
    await flush();
    const rec = (await store.get("w1"))!;
    expect(rec.events.map((e) => e.kind)).toEqual(expect.arrayContaining(["discarded-reload", "visibility:hidden", "freeze", "done"]));
    w.stop();
  });

  it("findOpenByDemo gives the open run of a demo (idempotent start)", async () => {
    const store = await freshStore();
    const h = await sha256Hex(new Uint8Array([1, 2, 3]));
    await store.create({ runId: "r10", demoHash: h, demoName: "d", demoBytes: 3 });
    expect((await store.findOpenByDemo(h))?.runId).toBe("r10");
    expect(await store.findOpenByDemo("other")).toBeUndefined();
  });
});

describe("run store: concurrent creation", () => {
  it("two tabs creating the same run at once get one record (no ConstraintError)", async () => {
    const store = await freshStore();
    const input = { runId: "c1", demoHash: "h", demoName: "d", demoBytes: 1 };
    const [a, b] = await Promise.all([store.ensure(input), store.ensure(input)]);
    expect(a.runId).toBe("c1");
    expect(b.runId).toBe("c1");
    expect((await store.list()).length).toBe(1);
  });
});

describe("audit fixes", () => {
  it("an interrupted run is still the open run of its demo", async () => {
    let t = 1_000_000;
    const store = await freshStore(() => t);
    await store.create({ runId: "i1", demoHash: "h", demoName: "d", demoBytes: 1 });
    await store.claim("i1", "A");
    t += STALE_MS + 1;
    await store.sweepStale();
    expect((await store.findOpenByDemo("h"))?.runId).toBe("i1");
  });
  it("a storage error at claim resolves the supervisor instead of hanging", async () => {
    const { env } = fakeEnv();
    const broken = { claim: async () => { throw new Error("idb"); } } as unknown as RunStore;
    const eng = fakeEngine();
    expect(await superviseRun(broken, "x", "S", eng.start, { engineSilenceMs: 1000 }, env)).toBe("failed");
    expect(eng.e.handle).toBeNull();
  });
});
