/**
 * NORMALIZER 1.1 — `.dem.zst` decode for the app: in a Worker (terminated on cancel / timeout),
 * falling back to the cooperative in-thread decoder only if the Worker cannot start.
 */
import { runDecodeWorker, WorkerRunError, type WorkerLike } from "./workerRun";
import { decodeZstd, ZstdDecodeError, type ZstdIntegrity } from "./zstdDecode";

export interface ZstdDecodeCall {
  maxOutputBytes: number;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
  /** Wall-clock budget enforced inside the decoder / Worker (DECODE_TIMEOUT). */
  budgetMs?: number;
  /** Test seam: Worker factory. Default: the bundled zstd.worker.ts (none outside browsers). */
  makeWorker?: (() => WorkerLike) | null;
}

const defaultWorker = (): (() => WorkerLike) | null =>
  typeof Worker === "undefined"
    ? null
    : () =>
        new Worker(new URL("./zstd.worker.ts", import.meta.url), {
          type: "module",
        }) as unknown as WorkerLike;

export async function decompressZstd(
  input: Uint8Array,
  call: ZstdDecodeCall,
): Promise<{ chunks: Uint8Array[]; integrity: ZstdIntegrity }> {
  const make = call.makeWorker === undefined ? defaultWorker() : call.makeWorker;
  if (make) {
    try {
      const copy = input.slice().buffer;
      const r = await runDecodeWorker(
        make,
        {
          input: copy,
          maxOutputBytes: call.maxOutputBytes,
          ...(call.budgetMs !== undefined ? { budgetMs: call.budgetMs } : {}),
        },
        [copy],
        {
          ...(call.signal ? { signal: call.signal } : {}),
          ...(call.onProgress ? { onProgress: call.onProgress } : {}),
        },
      );
      return {
        chunks: r.chunks,
        integrity: (r.meta?.["integrity"] as ZstdIntegrity) ?? "UNVERIFIED",
      };
    } catch (error) {
      if (!(error instanceof WorkerRunError) || error.code !== "WORKER_UNAVAILABLE")
        throw new ZstdDecodeError(
          (error instanceof WorkerRunError
            ? error.code
            : "DECOMPRESSION_FAILED") as ZstdDecodeError["code"],
        );
      // Worker could not start: decode here, cooperatively.
    }
  }
  const out = await decodeZstd(input, {
    maxOutputBytes: call.maxOutputBytes,
    ...(call.budgetMs !== undefined ? { budgetMs: call.budgetMs } : {}),
    ...(call.signal ? { signal: call.signal } : {}),
    ...(call.onProgress ? { onProgress: call.onProgress } : {}),
  });
  return { chunks: out.chunks, integrity: out.integrity };
}
