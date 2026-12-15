// Lab 5.2 — supervisor Worker: owns the run record (claim, lease, heartbeat, progress, result)
// and runs the engine in a nested Worker it can terminate. Never parses anything itself.
import { openRunDb, RunStore } from "../runStore";
import { superviseRun } from "../supervisor";
import { workerEngine } from "../workerEngine";

self.onmessage = async (e: MessageEvent) => {
  const { runId, ownerId, engineUrl, job, engineSilenceMs } = e.data as { runId: string; ownerId: string; engineUrl: string; job: unknown; engineSilenceMs: number };
  const store = new RunStore(await openRunDb());
  const outcome = await superviseRun(
    store,
    runId,
    ownerId,
    () => workerEngine(new URL(engineUrl, self.location.href), job),
    { engineSilenceMs },
    { setInterval, clearInterval, now: Date.now, BroadcastChannel },
  );
  (self as unknown as Worker).postMessage({ runId, outcome });
};
