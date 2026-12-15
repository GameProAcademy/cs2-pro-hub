/// <reference lib="webworker" />
/** Decodes a FACEIT `.dem.zst` off the main thread, with checksum checks (see zstdDecode.ts). */
import { decodeZstd, ZstdDecodeError } from "./zstdDecode";

self.onmessage = async (
  event: MessageEvent<{ input: ArrayBuffer; maxOutputBytes: number; budgetMs?: number }>,
) => {
  // 1.1.2: tell the page the Worker runs, so a later crash is never retried in-thread.
  self.postMessage({ type: "started" });
  try {
    const out = await decodeZstd(new Uint8Array(event.data.input), {
      maxOutputBytes: event.data.maxOutputBytes,
      // Wall-clock deadline enforced here, independent of the page's (throttleable) timers.
      ...(event.data.budgetMs !== undefined ? { budgetMs: event.data.budgetMs } : {}),
      // Yield between slices: terminate() only takes effect between tasks (yieldTask.ts).
      onProgress: (fraction) => self.postMessage({ type: "progress", fraction }),
    });
    self.postMessage(
      {
        type: "done",
        chunks: out.chunks,
        meta: {
          integrity: out.integrity,
          frames: out.frames,
          checksummedFrames: out.checksummedFrames,
        },
      },
      out.chunks.map((c) => c.buffer as ArrayBuffer),
    );
  } catch (error) {
    self.postMessage({
      type: "error",
      code: error instanceof ZstdDecodeError ? error.code : "DECOMPRESSION_FAILED",
    });
  }
};
