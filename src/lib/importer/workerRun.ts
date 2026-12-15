/**
 * NORMALIZER 1.1 — runs one decode in a dedicated Worker that is TERMINATED on abort or timeout,
 * so a cancelled or timed-out decode stops consuming CPU and frees its memory (the Worker's heap
 * goes away with it). The caller falls back to an in-thread decoder only when the Worker cannot
 * start (`WORKER_UNAVAILABLE`), never after it started.
 */
export interface WorkerLike {
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
  terminate(): void;
}

export type WorkerMessage =
  /** Sent by the Worker before any decoding: from here on a failure is NOT "unavailable". */
  | { type: "started" }
  | { type: "progress"; fraction: number }
  | { type: "done"; chunks: Uint8Array[]; meta?: Record<string, unknown> }
  | { type: "error"; code: string };

export class WorkerRunError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "WorkerRunError";
  }
}

export function runDecodeWorker(
  make: () => WorkerLike,
  message: unknown,
  transfer: Transferable[],
  opts: { signal?: AbortSignal; onProgress?: (fraction: number) => void },
): Promise<{ chunks: Uint8Array[]; meta?: Record<string, unknown> }> {
  if (opts.signal?.aborted) return Promise.reject(new WorkerRunError("DECODE_CANCELLED"));
  let worker: WorkerLike;
  try {
    worker = make();
  } catch {
    return Promise.reject(new WorkerRunError("WORKER_UNAVAILABLE"));
  }
  return new Promise((resolve, reject) => {
    let started = false;
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      opts.signal?.removeEventListener("abort", onAbort);
      fn();
    };
    const onAbort = () => finish(() => reject(new WorkerRunError("DECODE_CANCELLED")));
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    worker.onmessage = (event: MessageEvent) => {
      started = true;
      const m = event.data as WorkerMessage;
      if (m.type === "started") return;
      if (m.type === "progress") opts.onProgress?.(m.fraction);
      else if (m.type === "done")
        finish(() => resolve(m.meta ? { chunks: m.chunks, meta: m.meta } : { chunks: m.chunks }));
      else finish(() => reject(new WorkerRunError(m.code)));
    };
    worker.onerror = () =>
      finish(() =>
        reject(new WorkerRunError(started ? "DECOMPRESSION_FAILED" : "WORKER_UNAVAILABLE")),
      );
    worker.postMessage(message, transfer);
  });
}
