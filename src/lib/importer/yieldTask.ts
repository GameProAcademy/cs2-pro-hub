/**
 * Yields to the event loop with a real TASK boundary (not a microtask).
 *
 * Why it matters (NORMALIZER 1.1, measured in Chromium 158, scripts/hybrid-parser/
 * normalizer-browser/results.json): `Worker.terminate()` on a Worker stuck in one long
 * synchronous task does not stop it at once; Chromium lets the task run until a forcible
 * termination ~2 s later, and the decode kept burning a CPU core for the whole remaining
 * duration. Decoders therefore return to the event loop between slices / blocks, so termination
 * (and in-thread cancellation) takes effect within one slice.
 *
 * MessageChannel instead of setTimeout(0): nested timers are clamped to 4 ms, which would add
 * ~0.6 s to a 150 MiB decode; a channel message is not clamped.
 */
export function yieldTask(): Promise<void> {
  if (typeof MessageChannel === "undefined") return new Promise((r) => setTimeout(r, 0));
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      resolve();
    };
    ch.port2.postMessage(0);
  });
}
