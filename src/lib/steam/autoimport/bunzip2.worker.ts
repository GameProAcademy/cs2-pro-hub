/// <reference lib="webworker" />
/** Decompresses a Valve replay off the main thread (see bunzip2.ts). */
import { bunzip2, Bunzip2Error } from "./bunzip2";

self.onmessage = async (event: MessageEvent<{ input: ArrayBuffer; maxOutputBytes: number }>) => {
  try {
    const chunks = await bunzip2(new Uint8Array(event.data.input), {
      maxOutputBytes: event.data.maxOutputBytes,
      onBlock: ({ inputBytes }) => {
        self.postMessage({ type: "progress", inputBytes });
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
