/** Lab 5.2 — EngineHandle over a dedicated (nested) Worker. */
import type { EngineHandle, EngineMessage } from "./supervisor";

export function workerEngine(url: URL | string, init: unknown, WorkerCtor: typeof Worker = Worker): EngineHandle {
  const w = new WorkerCtor(url, { type: "module" });
  const h: EngineHandle = {
    onmessage: null,
    onerror: null,
    terminate: () => w.terminate(),
  };
  w.onmessage = (e: MessageEvent) => h.onmessage?.(e.data as EngineMessage);
  w.onerror = (e: ErrorEvent) => {
    e.preventDefault?.();
    h.onerror?.(e.message || "worker error");
  };
  w.onmessageerror = () => h.onerror?.("message could not be deserialized");
  w.postMessage(init);
  return h;
}
