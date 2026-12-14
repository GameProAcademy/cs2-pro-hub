/** Lab 5.1 — adapter pass alone (no Pyodide): time, RSS, integrity. Env: DEMO, OUT. */
import { writeFileSync } from "node:fs";
import { test } from "vitest";
import { collect } from "../adapter/cs2parserBridge";

test("adapter pass alone", async () => {
  const t0 = performance.now();
  let peak = 0;
  const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 200);
  const { store, stats } = await collect(process.env.DEMO!);
  clearInterval(timer);
  peak = Math.max(peak, process.memoryUsage().rss);
  const heap = process.memoryUsage();
  writeFileSync(process.env.OUT!, JSON.stringify({ ms: performance.now() - t0, peakRssMiB: peak / 2 ** 20, afterRssMiB: heap.rss / 2 ** 20, heapUsedMiB: heap.heapUsed / 2 ** 20, collections: store.colTick.length, grenadeRows: store.grenades.tick.length, events: store.events.length, stats }, null, 1));
}, 3_600_000);
