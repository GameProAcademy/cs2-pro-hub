// Lab 5.2 — probe engine: one *synchronous* CPU job (never yields to its event loop, like the
// official Python inside Pyodide). Checkpoints are posted from inside the loop.
self.onmessage = (e: MessageEvent) => {
  const { seconds, checkpointMs } = e.data as { seconds: number; checkpointMs: number };
  const start = Date.now();
  let x = 0;
  let last = 0;
  while (Date.now() - start < seconds * 1000) {
    for (let i = 0; i < 2e5; i++) x = (x * 1103515245 + 12345) % 2147483647;
    const now = Date.now();
    if (now - last >= checkpointMs) {
      last = now;
      (self as unknown as Worker).postMessage({ type: "progress", progress: (now - start) / (seconds * 1000), stage: "busy" });
    }
  }
  (self as unknown as Worker).postMessage({ type: "result", result: { x, elapsedMs: Date.now() - start } });
};
