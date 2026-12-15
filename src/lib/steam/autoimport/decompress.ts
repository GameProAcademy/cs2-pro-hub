/**
 * Decompresses a `.dem.bz2` replay, preferably in a Web Worker (keeps the page responsive);
 * falls back to the main thread (yielding between blocks) where workers are unavailable.
 */
import { MAX_DEMO_SIZE_BYTES } from "@/config/pipeline";

import { bunzip2, Bunzip2Error } from "./bunzip2";

export async function decompressReplay(
  input: Uint8Array,
  onProgress?: (fraction: number) => void,
  maxOutputBytes: number = MAX_DEMO_SIZE_BYTES,
): Promise<Uint8Array[]> {
  const cap = Math.min(maxOutputBytes, MAX_DEMO_SIZE_BYTES);
  const total = input.byteLength || 1;
  if (typeof Worker !== "undefined") {
    try {
      return await new Promise<Uint8Array[]>((resolve, reject) => {
        const worker = new Worker(new URL("./bunzip2.worker.ts", import.meta.url), {
          type: "module",
        });
        worker.onmessage = (event: MessageEvent) => {
          const m = event.data as
            | { type: "progress"; inputBytes: number }
            | { type: "done"; chunks: Uint8Array[] }
            | { type: "error"; code: string };
          if (m.type === "progress") onProgress?.(m.inputBytes / total);
          else if (m.type === "done") {
            worker.terminate();
            resolve(m.chunks);
          } else {
            worker.terminate();
            reject(new Bunzip2Error(m.code as Bunzip2Error["code"]));
          }
        };
        worker.onerror = () => {
          worker.terminate();
          reject(new Error("WORKER_UNAVAILABLE"));
        };
        const copy = input.slice().buffer;
        worker.postMessage({ input: copy, maxOutputBytes: cap }, [copy]);
      });
    } catch (error) {
      if (error instanceof Bunzip2Error) throw error;
      // fall through to the main thread
    }
  }
  return bunzip2(input, {
    maxOutputBytes: cap,
    onBlock: async ({ inputBytes }) => {
      onProgress?.(inputBytes / total);
      await new Promise((r) => setTimeout(r, 0));
    },
  });
}
