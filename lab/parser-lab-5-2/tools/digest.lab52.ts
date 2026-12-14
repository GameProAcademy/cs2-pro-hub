/**
 * Lab 5.1 — the adapter's answers must hash-equal demoparser2's recorded answers, call by call.
 * Env: DEMO (the .dem), DIGESTS (golden/<demo>.digests.json), GOLDEN_ARGS (optional: golden json
 * with the call arguments; without it the arguments come from tools/officialCalls.json).
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { createCs2parserBridge } from "../adapter/cs2parserBridge";
import { encodeGpb1, encodeGpf1 } from "../adapter/gpf1";

test("adapter answers hash-equal the demoparser2 golden answers", async () => {
  const digests = JSON.parse(readFileSync(process.env.DIGESTS!, "utf8")).calls as { i: number; method: string; args_sha256: string; out_sha256: string }[];
  const calls = JSON.parse(readFileSync(process.env.CALLS!, "utf8")) as { method: string; args: string }[];
  const { bridge, stats, store } = await createCs2parserBridge(process.env.DEMO!, []);
  // SteamIDs are not committed: the call file holds their SHA-256, resolved here from the demo.
  const bySha = new Map<string, string>();
  for (const p of [...store.playerMd, ...store.finalPlayers])
    if (p.steamid) bySha.set(createHash("sha256").update(p.steamid).digest("hex"), p.steamid);
  for (const c of calls)
    c.args = c.args.replace(/\{\{sha256:([0-9a-f]{64})\}\}/g, (_m, h: string) => bySha.get(h) ?? `unresolved:${h}`);
  const results = calls.map((c, i) => {
    let out = bridge.call(c.method, c.args);
    if (c.method === "listGameEventsNormal") {
      const o = JSON.parse(out);
      o.value = [...o.value].sort();
      out = JSON.stringify(o);
    }
    const d = digests[i]!;
    return { i, method: c.method, argsMatch: createHash("sha256").update(c.args).digest("hex") === d.args_sha256, equal: createHash("sha256").update(out).digest("hex") === d.out_sha256 };
  });
  // Lab 5.2: the binary transport must carry byte-for-byte the GPF1 of the (golden-equal) JSON answer.
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
  const binary = calls
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => ["parseEventFrame", "parseTicksFrame", "parseGrenadesFrame"].includes(c.method))
    .map(({ c, i }) => {
      const t0 = performance.now();
      const json = JSON.parse(bridge.call(c.method, c.args));
      const t1 = performance.now();
      const bin = bridge.callBinary(c.method, c.args);
      const t2 = performance.now();
      return { i, method: c.method, equal: !json.error && same(bin, encodeGpf1(json.value)), jsonMs: t1 - t0, binaryMs: t2 - t1, bytes: bin.length };
    });
  const names = calls.filter((c) => c.method === "parseEventFrame").map((c) => JSON.parse(c.args).event_name as string);
  const bundle = bridge.callBinary("parseEventFrames", JSON.stringify({ event_names: names, player: [], other: [] }));
  const ref = encodeGpb1(names.map((name) => {
    const r = JSON.parse(bridge.call("parseEventFrame", JSON.stringify({ event_name: name, player: [], other: [] })));
    return r.error ? { name, error: String(r.error) } : { name, frame: r.value };
  }));
  const bundleEqual = same(bundle, ref);
  if (process.env.REPORT) writeFileSync(process.env.REPORT, JSON.stringify({ results, binary, bundleEqual, stats: stats() }, null, 1));
  expect(results.filter((r) => !r.argsMatch)).toEqual([]);
  expect(results.filter((r) => !r.equal)).toEqual([]);
  expect(binary.filter((r) => !r.equal)).toEqual([]);
  expect(bundleEqual).toBe(true);
}, 3_600_000);
