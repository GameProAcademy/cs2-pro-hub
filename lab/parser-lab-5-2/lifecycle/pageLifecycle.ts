/**
 * Lab 5.1 — Front D: page side of the run lifecycle (EXPERIMENTAL, laboratory only).
 *
 * - Records page lifecycle signals (visibilitychange, freeze, resume, pagehide, pageshow and
 *   document.wasDiscarded) into the run's event log, so a physical test can show what the browser
 *   did and when.
 * - Never relies on a single message from the Worker: the page re-reads the run record from
 *   IndexedDB on start, on resume/visible, when a BroadcastChannel notice arrives and on a poll.
 * - One runner per run: navigator.locks (Web Locks) when available; the run record also carries the
 *   owner id, so a second tab can never write over the first one.
 * - No silent-audio or other keep-alive hacks. A Wake Lock is not taken: it keeps the screen on,
 *   which does not keep a hidden tab's timers running.
 */
import { RunStore, type RunRecord } from "./runStore";

export const CHANNEL = "cs2pro-parser-lab-5-2";

export interface LifecycleTarget {
  document?: { visibilityState?: string; wasDiscarded?: boolean; addEventListener(t: string, f: () => void, o?: unknown): void };
  window?: { addEventListener(t: string, f: (e?: unknown) => void, o?: unknown): void };
  BroadcastChannel?: typeof BroadcastChannel;
  setInterval: typeof setInterval;
  clearInterval: typeof clearInterval;
}

export interface Watch {
  stop(): void;
  latest(): RunRecord | undefined;
}

/** Watches one run until it reaches a terminal state; `onChange` fires on every observed change. */
export function watchRun(
  store: RunStore,
  runId: string,
  env: LifecycleTarget,
  onChange: (r: RunRecord) => void,
  pollMs = 1_000,
): Watch {
  let last: RunRecord | undefined;
  let stopped = false;
  const refresh = async () => {
    if (stopped) return;
    const r = await store.get(runId);
    if (!r) return;
    if (!last || r.updatedAt !== last.updatedAt || r.state !== last.state) {
      last = r;
      onChange(r);
    }
    if (r.state === "done" || r.state === "failed" || r.state === "cancelled") stop();
  };
  // listeners stay attached after stop(); a finished run must not keep collecting page events
  const log = (kind: string, detail?: string) => {
    if (!stopped) void store.event(runId, kind, detail).then(refresh);
  };
  const ch = env.BroadcastChannel ? new env.BroadcastChannel(CHANNEL) : null;
  if (ch) ch.onmessage = (m: MessageEvent) => {
    if ((m.data as { runId?: string })?.runId === runId) void refresh();
  };
  // called unbound: a browser throws "Illegal invocation" for window.setInterval called on another object
  const setI = env.setInterval;
  const clearI = env.clearInterval;
  const timer = setI(() => void refresh(), pollMs);
  const doc = env.document;
  if (doc) {
    if (doc.wasDiscarded) log("discarded-reload");
    doc.addEventListener("visibilitychange", () => log(`visibility:${doc.visibilityState}`));
    doc.addEventListener("freeze", () => log("freeze"));
    doc.addEventListener("resume", () => log("resume"));
  }
  env.window?.addEventListener("pagehide", (e?: unknown) => log("pagehide", (e as { persisted?: boolean })?.persisted ? "bfcache" : "unload"));
  env.window?.addEventListener("pageshow", (e?: unknown) => log("pageshow", (e as { persisted?: boolean })?.persisted ? "bfcache" : "load"));
  function stop() {
    stopped = true;
    clearI(timer);
    ch?.close();
  }
  void refresh();
  return { stop, latest: () => last };
}

/**
 * On page start: mark runs whose runner disappeared as interrupted and return what the page has to
 * show (results ready, runs interrupted, runs still running elsewhere).
 */
export async function recoverOnStart(store: RunStore): Promise<{ done: RunRecord[]; interrupted: RunRecord[]; running: RunRecord[] }> {
  await store.sweepStale();
  const all = await store.list();
  return {
    done: all.filter((r) => r.state === "done"),
    interrupted: all.filter((r) => r.state === "interrupted"),
    running: all.filter((r) => r.state === "running"),
  };
}

/** Runs `fn` only while holding the run's Web Lock (if the API exists). */
export async function withRunLock<T>(runId: string, fn: () => Promise<T>, locks?: { request: (n: string, o: { ifAvailable: boolean }, cb: (l: unknown) => Promise<T>) => Promise<T> }): Promise<T | "locked"> {
  if (!locks) return fn();
  return locks.request(`cs2pro-run:${runId}`, { ifAvailable: true }, async (lock) => (lock ? fn() : ("locked" as unknown as T)));
}
