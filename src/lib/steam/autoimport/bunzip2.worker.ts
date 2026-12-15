/// <reference lib="webworker" />
/** Decompresses a Valve replay off the main thread (see bunzip2.ts); terminated on cancel. */
import { yieldTask } from "@/lib/importer/yieldTask";

import { bunzip2, Bunzip2Error } from "./bunzip2";

self.onmessage = async (event: MessageEvent<{ input: ArrayBuffer; maxOutputBytes: number }>) => {
  const total = event.data.input.byteLength || 1;
  // 1.1.1: tell the page the Worker runs, so a later crash is never retried in-thread.
  self.postMessage({ type: "started" });
  try {
    const chunks = await bunzip2(new Uint8Array(event.data.input), {
      maxOutputBytes: event.data.maxOutputBytes,
      onBlock: async ({ inputBytes }) => {
        self.postMessage({ type: "progress", fraction: inputBytes / total });
        // Task boundary per block: terminate() only takes effect between tasks (yieldTask.ts).
        await yieldTask();
      },
    });
    self.postMessage(
      { type: "done", chunks },
      chunks.map((c) => c.buffer as ArrayBuffer),
    );
  } catch (error) {
    self.postMessage({
      type: "error",
      code: error instanceof Bunzip2Error ? error.code : "DATA_ERROR",
    });
  }
};
