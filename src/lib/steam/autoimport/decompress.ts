/**
 * Decompresses a `.dem.bz2` replay in a Web Worker that is TERMINATED on abort / timeout
 * (NORMALIZER 1.1); falls back to the main thread (yielding between blocks, stopping at the next
 * block once aborted) only where a Worker cannot start.
 */
import { MAX_DEMO_SIZE_BYTES } from "@/config/pipeline";
import { runDecodeWorker, WorkerRunError, type WorkerLike } from "@/lib/importer/workerRun";
import { yieldTask } from "@/lib/importer/yieldTask";

import { bunzip2, Bunzip2Error } from "./bunzip2";

const defaultWorker = (): (() => WorkerLike) | null =>
  typeof Worker === "undefined"
    ? null
    : () =>
        new Worker(new URL("./bunzip2.worker.ts", import.meta.url), {
          type: "module",
        }) as unknown as WorkerLike;

export async function decompressReplay(
  input: Uint8Array,
  onProgress?: (fraction: number) => void,
  maxOutputBytes: number = MAX_DEMO_SIZE_BYTES,
  signal?: AbortSignal,
  /** Test seam: Worker factory (null = no Worker). */
  makeWorker: (() => WorkerLike) | null | undefined = undefined,
): Promise<Uint8Array[]> {
  const cap = Math.min(maxOutputBytes, MAX_DEMO_SIZE_BYTES);
  const make = makeWorker === undefined ? defaultWorker() : makeWorker;
  if (make) {
    try {
      const copy = input.slice().buffer;
      const r = await runDecodeWorker(make, { input: copy, maxOutputBytes: cap }, [copy], {
        ...(signal ? { signal } : {}),
        ...(onProgress ? { onProgress } : {}),
      });
      return r.chunks;
    } catch (error) {
      if (!(error instanceof WorkerRunError)) throw error;
      if (error.code !== "WORKER_UNAVAILABLE") {
        if (error.code === "DECODE_CANCELLED") throw error;
        throw new Bunzip2Error(error.code as Bunzip2Error["code"]);
      }
      // fall through to the main thread
    }
  }
  const total = input.byteLength || 1;
  return bunzip2(input, {
    maxOutputBytes: cap,
    onBlock: async ({ inputBytes }) => {
      onProgress?.(inputBytes / total);
      await yieldTask();
      if (signal?.aborted) throw new WorkerRunError("DECODE_CANCELLED");
    },
  });
}
