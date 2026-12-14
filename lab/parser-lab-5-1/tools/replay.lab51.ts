/**
 * Lab 5.1 — replays the bridge calls recorded from demoparser2 (golden/<demo>.json, written by
 * host/node-host51.ts with GOLDEN_OUT) against the cs2parser adapter and writes the adapter's
 * answers in the same layout, for tools/frame_diff.py. Env: DEMO, GOLDEN, ADAPTER_OUT.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "vitest";
import { createCs2parserBridge } from "../adapter/cs2parserBridge";

test("replay golden calls through the cs2parser adapter", async () => {
  const demo = process.env.DEMO!;
  const golden = JSON.parse(readFileSync(process.env.GOLDEN!, "utf8")) as { method: string; args: string }[];
  const t0 = performance.now();
  const records: unknown[] = [];
  const { bridge, stats } = await createCs2parserBridge(demo, records);
  const t1 = performance.now();
  const out = golden.map((c) => {
    const s = performance.now();
    const o = bridge.call(c.method, c.args);
    return { method: c.method, args: c.args, out: o, ms: performance.now() - s };
  });
  const t2 = performance.now();
  writeFileSync(process.env.ADAPTER_OUT!, JSON.stringify(out));
  writeFileSync(process.env.ADAPTER_OUT! + ".stats.json", JSON.stringify({ collectMs: t1 - t0, callsMs: t2 - t1, rssMiB: process.memoryUsage().rss / 2 ** 20, stats: stats() }, null, 1));
}, 3_600_000);
