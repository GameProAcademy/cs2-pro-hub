/**
 * Lab 5.2 — run supervisor (EXPERIMENTAL, laboratory only; replaces the in-thread runner of 5.1).
 *
 * Problem found in the 5.1 design: the heartbeat timer ran in the same Worker as the parse. The
 * official Python runs synchronously inside Pyodide (one runPython that calls the bridge), so that
 * event loop is blocked for the whole parse: no timer, no IndexedDB write, no cancel check. A legit
 * run looked dead after STALE_MS and a cancel was only seen at the end.
 *
 * Here the parse runs in an *engine* Worker and this supervisor runs elsewhere (a Worker of its own,
 * or the page in tests). The engine never touches IndexedDB: it posts checkpoints (postMessage is
 * synchronous to send, so it works from inside a blocked call). The supervisor:
 * - claims the run and gets a lease (fencing token);
 * - writes the heartbeat on its own timer (liveness of the supervisor);
 * - writes engine checkpoints as progress (real activity), throttled;
 * - cancels by terminating the engine (immediate, even in the middle of a synchronous call);
 * - fails the run when the engine is silent longer than `engineSilenceMs` (hung or killed engine);
 * - commits the result with finish(), which loses to a cancel recorded before the commit.
 */
import { HEARTBEAT_MS, RunStore } from "./runStore";
import { CHANNEL } from "./pageLifecycle";

export type EngineMessage =
  | { type: "progress"; progress: number; stage: string }
  | { type: "result"; result: unknown }
  | { type: "error"; error: string };

export interface EngineHandle {
  onmessage: ((m: EngineMessage) => void) | null;
  /** worker crash (e.g. out of memory) */
  onerror: ((e: string) => void) | null;
  terminate(): void;
}

export interface SupervisorOptions {
  heartbeatMs?: number;
  /** longest silence allowed between two engine checkpoints (see the lifecycle report for how it was measured) */
  engineSilenceMs: number;
  /** minimum interval between two progress writes to IndexedDB */
  progressWriteMs?: number;
}

export interface SupervisorEnv {
  setInterval: typeof setInterval;
  clearInterval: typeof clearInterval;
  now: () => number;
  BroadcastChannel?: typeof BroadcastChannel;
}

export type SupervisorOutcome = "done" | "failed" | "cancelled" | "not-claimed" | "lost";

export function superviseRun(
  store: RunStore,
  runId: string,
  ownerId: string,
  startEngine: () => EngineHandle,
  opts: SupervisorOptions,
  env: SupervisorEnv,
): Promise<SupervisorOutcome> {
  return new Promise((resolve) => {
    void (async () => {
      let claimed;
      try {
        claimed = await store.claim(runId, ownerId);
      } catch {
        return resolve("failed"); // storage error: nothing claimed, nothing started
      }
      if (!claimed) return resolve("not-claimed");
      const lease = claimed.lease;
      const ch = env.BroadcastChannel ? new env.BroadcastChannel(CHANNEL) : null;
      const notify = () => ch?.postMessage({ runId });
      notify();
      let finished = false;
      let engine: EngineHandle | null = null;
      let lastEngineAt = env.now();
      let lastWriteAt = 0;
      let pending: { progress: number; stage: string } | null = null;
      // all store writes of this supervisor are serialized
      let chain: Promise<unknown> = Promise.resolve();
      const serial = <T>(f: () => Promise<T>): Promise<T> => {
        const p = chain.then(f);
        chain = p.catch(() => undefined);
        return p;
      };
      const setI = env.setInterval; // unbound calls (browser "Illegal invocation")
      const clearI = env.clearInterval;
      const end = (outcome: SupervisorOutcome) => {
        if (finished) return;
        finished = true;
        clearI(timer);
        try {
          engine?.terminate();
        } catch {
          /* already gone */
        }
        notify();
        ch?.close();
        resolve(outcome);
      };
      const stop = (state: "failed" | "cancelled", error: string) =>
        serial(async () => {
          if (finished) return;
          try {
            engine?.terminate();
          } catch {
            /* already gone */
          }
          const ok = await store.fail(runId, ownerId, lease, error, state);
          end(ok ? state : "lost");
        });
      const react = (r: { owned: boolean; cancel: boolean }) => {
        if (!r.owned) return end("lost");
        if (r.cancel) void stop("cancelled", "cancelled by user");
      };
      const writeProgress = () =>
        serial(async () => {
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
        else void serial(async () => (finished ? undefined : react(await store.heartbeat(runId, ownerId, lease))));
      }, opts.heartbeatMs ?? HEARTBEAT_MS);
      if (ch)
        ch.onmessage = (m: MessageEvent) => {
          const d = m.data as { runId?: string; cancel?: boolean };
          if (d?.runId === runId && d.cancel)
            void serial(async () => (finished ? undefined : react(await store.heartbeat(runId, ownerId, lease))));
        };
      try {
        engine = startEngine();
      } catch (e) {
        void stop("failed", `engine did not start: ${String((e as Error)?.message ?? e)}`);
        return;
      }
      engine.onerror = (e) => void stop("failed", `engine crashed: ${e}`);
      engine.onmessage = (m) => {
        if (finished) return;
        lastEngineAt = env.now();
        if (m.type === "progress") {
          pending = { progress: m.progress, stage: m.stage };
          if (env.now() - lastWriteAt >= (opts.progressWriteMs ?? 1_000)) void writeProgress();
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
