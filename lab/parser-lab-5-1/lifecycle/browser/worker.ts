// Lab 5.1 — lifecycle probe worker: a long CPU job that persists claim/heartbeat/progress/result
// in IndexedDB through runPersisted (no single message to lose).
import { openRunDb, RunStore } from "../runStore";
import { CancelledError, runPersisted } from "../runner";

self.onmessage = async (e: MessageEvent) => {
  const { runId, ownerId, seconds } = e.data as { runId: string; ownerId: string; seconds: number };
  const store = new RunStore(await openRunDb());
  const status = await runPersisted(store, runId, ownerId, async (report) => {
    const start = Date.now();
    let x = 0;
    let lastReport = 0;
    while (Date.now() - start < seconds * 1000) {
      for (let i = 0; i < 2e6; i++) x = (x * 1103515245 + 12345) % 2147483647; // busy CPU
      const now = Date.now();
      if (now - lastReport > 500) {
        lastReport = now;
        if (await report((now - start) / (seconds * 1000), "busy")) throw new CancelledError();
      }
    }
    return { x, elapsedMs: Date.now() - start };
  });
  (self as unknown as Worker).postMessage({ runId, status });
};
