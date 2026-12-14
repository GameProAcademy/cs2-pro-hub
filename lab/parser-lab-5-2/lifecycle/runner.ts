/**
 * Lab 5.1 — Front D: worker-side runner (EXPERIMENTAL, laboratory only).
 *
 * Wraps any parse function so that the Worker itself persists claim, heartbeat, progress, cancel
 * checks, result and error in IndexedDB, and announces changes on a BroadcastChannel (a notice
 * only: the record in IndexedDB is the truth). The parse function receives `report(progress,
 * stage)`, which returns true when a cancel was requested; the parse function must stop then.
 */
import { HEARTBEAT_MS, RunStore } from "./runStore";
import { CHANNEL } from "./pageLifecycle";

export class CancelledError extends Error {
  constructor() {
    super("cancelled");
  }
}

export async function runPersisted<T>(
  store: RunStore,
  runId: string,
  ownerId: string,
  parse: (report: (progress: number, stage: string) => Promise<boolean>) => Promise<T>,
  env: { BroadcastChannel?: typeof BroadcastChannel; setInterval: typeof setInterval; clearInterval: typeof clearInterval } = globalThis,
): Promise<"done" | "failed" | "cancelled" | "not-claimed"> {
  const claimed = await store.claim(runId, ownerId);
  if (!claimed) return "not-claimed";
  const ch = env.BroadcastChannel ? new env.BroadcastChannel(CHANNEL) : null;
  const notify = () => ch?.postMessage({ runId });
  notify();
  let lastProgress = 0;
  let lastStage = "starting";
  // The heartbeat is independent of the parse loop, so a long synchronous step still beats as
  // soon as the event loop runs. In a hidden tab the browser may throttle this timer; the stale
  // limit (STALE_MS) is several heartbeats long for that reason.
  const setI = env.setInterval; // unbound call (see pageLifecycle.ts)
  const clearI = env.clearInterval;
  const hb = setI(() => void store.progress(runId, ownerId, lastProgress, lastStage), HEARTBEAT_MS);
  try {
    const result = await parse(async (p, s) => {
      lastProgress = p;
      lastStage = s;
      const { owned, cancel } = await store.progress(runId, ownerId, p, s);
      notify();
      if (!owned) throw new Error("run taken over by another runner");
      return cancel;
    });
    const ok = await store.finish(runId, ownerId, result);
    notify();
    return ok ? "done" : "failed";
  } catch (e) {
    const cancelled = e instanceof CancelledError;
    await store.fail(runId, ownerId, String((e as Error)?.message ?? e), cancelled ? "cancelled" : "failed");
    notify();
    return cancelled ? "cancelled" : "failed";
  } finally {
    clearI(hb);
    ch?.close();
  }
}
