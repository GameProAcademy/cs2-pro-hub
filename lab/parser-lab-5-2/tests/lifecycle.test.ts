import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { openRunDb, RunStore, STALE_MS, sha256Hex } from "../lifecycle/runStore";
import { recoverOnStart, watchRun } from "../lifecycle/pageLifecycle";
import { CancelledError, runPersisted } from "../lifecycle/runner";

let dbCounter = 0;
async function freshStore(now?: () => number) {
  // each test gets its own database name through a fresh factory
  const { IDBFactory } = await import("fake-indexeddb");
  const db = await openRunDb(new IDBFactory());
  dbCounter++;
  return new RunStore(db, now);
}
const noTimers = { setInterval: (() => 0) as unknown as typeof setInterval, clearInterval: (() => {}) as typeof clearInterval };

describe("RunStore", () => {
  it("persists progress and the result written by the runner, readable after the 'page' is gone", async () => {
    const store = await freshStore();
    const run = await store.create({ runId: "r1", demoHash: "h", demoName: "d.dem", demoBytes: 10 });
    expect(run.state).toBe("queued");
    const status = await runPersisted(store, "r1", "worker-A", async (report) => {
      await report(0.5, "parse");
      return { hot: { kills: 3 } };
    }, noTimers);
    expect(status).toBe("done");
    const rec = (await store.get("r1"))!;
    expect(rec.state).toBe("done");
    expect(rec.progress).toBe(1);
    expect(await store.result(rec)).toEqual({ hot: { kills: 3 } });
  });

  it("only the owner writes; a second runner cannot claim a running run", async () => {
    const store = await freshStore();
    await store.create({ runId: "r2", demoHash: "h", demoName: "d", demoBytes: 1 });
    expect(await store.claim("r2", "A")).toBeTruthy();
    expect(await store.claim("r2", "B")).toBeUndefined();
    expect((await store.progress("r2", "B", 0.9, "x")).owned).toBe(false);
    expect(await store.finish("r2", "B", { forged: true })).toBe(false);
    expect((await store.get("r2"))!.resultKey).toBeNull();
  });

  it("cancel is a persisted request the runner sees at its next report", async () => {
    const store = await freshStore();
    await store.create({ runId: "r3", demoHash: "h", demoName: "d", demoBytes: 1 });
    const status = await runPersisted(store, "r3", "A", async (report) => {
      await store.requestCancel("r3");
      if (await report(0.1, "parse")) throw new CancelledError();
      return 1;
    }, noTimers);
    expect(status).toBe("cancelled");
    expect((await store.get("r3"))!.state).toBe("cancelled");
  });

  it("a run without heartbeat becomes interrupted (never resumed silently), a restart is a new attempt", async () => {
    let t = 1_000_000;
    const store = await freshStore(() => t);
    await store.create({ runId: "r4", demoHash: "h", demoName: "d", demoBytes: 1 });
    await store.claim("r4", "A");
    t += STALE_MS + 1;
    const rec = await recoverOnStart(store);
    expect(rec.interrupted.map((r) => r.runId)).toEqual(["r4"]);
    const again = await store.claim("r4", "B");
    expect(again?.attempt).toBe(2);
    expect(again?.ownerId).toBe("B");
  });

  it("the watcher reads the record (no single message to lose) and logs lifecycle signals", async () => {
    const store = await freshStore();
    await store.create({ runId: "r5", demoHash: "h", demoName: "d", demoBytes: 1 });
    const listeners: Record<string, () => void> = {};
    const doc = { visibilityState: "hidden", wasDiscarded: true, addEventListener: (k: string, f: () => void) => (listeners[k] = f) };
    const seen: string[] = [];
    const w = watchRun(store, "r5", { document: doc, ...noTimers }, (r) => seen.push(r.state));
    listeners["visibilitychange"]!();
    listeners["freeze"]!();
    await runPersisted(store, "r5", "A", async () => 42, noTimers);
    // a missed notice is recovered by re-reading the record
    await new Promise((r) => setTimeout(r, 20));
    const rec = (await store.get("r5"))!;
    expect(rec.events.map((e) => e.kind)).toEqual(expect.arrayContaining(["discarded-reload", "visibility:hidden", "freeze", "done"]));
    w.stop();
  });

  it("findOpenByDemo gives the open run of a demo (idempotent start)", async () => {
    const store = await freshStore();
    await store.create({ runId: "r6", demoHash: await sha256Hex(new Uint8Array([1, 2, 3])), demoName: "d", demoBytes: 3 });
    const h = await sha256Hex(new Uint8Array([1, 2, 3]));
    expect((await store.findOpenByDemo(h))?.runId).toBe("r6");
    expect(await store.findOpenByDemo("other")).toBeUndefined();
  });
});
