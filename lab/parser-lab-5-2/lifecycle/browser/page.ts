// Lab 5.2 — lifecycle probe page (supervisor Worker + nested engine Worker). Exposes window.lab for the driver.
import { openRunDb, RunStore } from "../runStore";
import { recoverOnStart, watchRun } from "../pageLifecycle";

const log: string[] = [];
(window as unknown as { lab: unknown }).lab = {
  log,
  async start(runId: string, seconds: number, checkpointMs = 500, engineSilenceMs = 10_000) {
    const store = new RunStore(await openRunDb());
    if (!(await store.get(runId))) await store.create({ runId, demoHash: "probe", demoName: "probe", demoBytes: 0 });
    const w = new Worker(new URL("./supervisor-worker.js", import.meta.url), { type: "module" });
    w.onmessage = (e) => log.push(`${Date.now()} supervisor ${JSON.stringify(e.data)}`);
    w.postMessage({ runId, ownerId: `sup-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, engineUrl: "./probe-engine.js", job: { seconds, checkpointMs }, engineSilenceMs });
    watchRun(store, runId, { document, window, BroadcastChannel, setInterval, clearInterval }, (r) => log.push(`${Date.now()} ${r.state} ${r.progress.toFixed(2)}`));
    return true;
  },
  async get(runId: string) {
    const store = new RunStore(await openRunDb());
    const r = await store.get(runId);
    return r ? { ...r, result: await store.result(r) } : null;
  },
  async recover() {
    const store = new RunStore(await openRunDb());
    const r = await recoverOnStart(store);
    return { done: r.done.map((x) => x.runId), interrupted: r.interrupted.map((x) => x.runId), running: r.running.map((x) => x.runId) };
  },
  async cancel(runId: string) {
    const store = new RunStore(await openRunDb());
    const state = await store.requestCancel(runId);
    new BroadcastChannel("cs2pro-parser-lab-5-2").postMessage({ runId, cancel: true });
    return state;
  },
  wasDiscarded: () => (document as unknown as { wasDiscarded?: boolean }).wasDiscarded ?? null,
};
