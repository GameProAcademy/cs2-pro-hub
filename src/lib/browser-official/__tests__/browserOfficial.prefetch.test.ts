import { describe, expect, it } from "vitest";
import type { BridgeCallRecord, OfficialBridge } from "../browserOfficial.bridge";
import {
  isBridgeError,
  LAB_PREFETCH_PLAN,
  prefetchKey,
  recordingBridge,
  runPrefetchPlan,
  splitPlan,
  withPrefetch,
  type PrefetchItem,
  type PrefetchResult,
} from "../browserOfficial.prefetch";

const enc = new TextEncoder();

function fakeBridge(log: string[]): OfficialBridge {
  return {
    call(method, argsJson) {
      log.push(`json:${method}:${argsJson}`);
      if (method === "boom") return JSON.stringify({ value: null, error: "x", errorKind: "error" });
      return JSON.stringify({ value: `${method}${argsJson}`, error: null });
    },
    callBinary(method, argsJson) {
      log.push(`binary:${method}:${argsJson}`);
      if (method === "boom") return enc.encode('GPE1{"error":"x"}');
      return enc.encode(`GPF1${method}${argsJson}`);
    },
    probe() {},
  };
}

describe("Lab 4.0 prefetch (E-PAR-1)", () => {
  it("plan holds only calls whose arguments are constants of the official code", () => {
    const methods = LAB_PREFETCH_PLAN.map((p) => p.method).sort();
    expect(methods).toEqual(
      [
        "listGameEventsNormal",
        "listUpdatedFieldsNormal",
        "parseEventFrame",
        "parseEventFrame",
        "parseGrenadesFrame",
        "parseHeader",
        "parsePlayerInfoFrame",
      ].sort(),
    );
    // Demo-dependent calls (event batch, ticks with players/ticks) must never be planned.
    expect(LAB_PREFETCH_PLAN.some((p) => p.method === "parseTicksFrame")).toBe(false);
    expect(LAB_PREFETCH_PLAN.some((p) => p.method === "parseEventFrames")).toBe(false);
    for (const item of LAB_PREFETCH_PLAN) expect(() => JSON.parse(item.argsJson)).not.toThrow();
  });

  it("detects bridge errors so they are never cached", () => {
    expect(isBridgeError("binary", enc.encode("GPE1{}"))).toBe(true);
    expect(isBridgeError("binary", enc.encode("GPF1...."))).toBe(false);
    expect(isBridgeError("json", '{"value":null,"error":"e"}')).toBe(true);
    expect(isBridgeError("json", '{"value":1,"error":null}')).toBe(false);
    expect(isBridgeError("json", "not json")).toBe(true);
  });

  it("serves an exact match once, everything else live, and records the hit", () => {
    const plan: PrefetchItem[] = [
      { kind: "binary", method: "parseGrenadesFrame", argsJson: '{"a": 1}' },
      { kind: "json", method: "parseHeader", argsJson: "{}" },
      { kind: "json", method: "boom", argsJson: "{}" },
    ];
    const cache = new Map<string, PrefetchResult>();
    runPrefetchPlan(
      fakeBridge([]),
      plan,
      () => 0,
      (r) => cache.set(r.key, r),
    );
    expect(cache.size).toBe(2); // the error is not cached
    const live: string[] = [];
    const records: BridgeCallRecord[] = [];
    const { bridge, stats } = withPrefetch(fakeBridge(live), cache, records, () => {});
    const first = bridge.callBinary("parseGrenadesFrame", '{"a": 1}');
    expect(new TextDecoder().decode(first)).toBe('GPF1parseGrenadesFrame{"a": 1}');
    expect(live).toEqual([]);
    // second identical call: the entry was consumed -> live
    bridge.callBinary("parseGrenadesFrame", '{"a": 1}');
    // different arguments (even whitespace) -> live
    bridge.call("parseHeader", "{ }");
    expect(live).toEqual(['binary:parseGrenadesFrame:{"a": 1}', "json:parseHeader:{ }"]);
    expect(bridge.call("parseHeader", "{}")).toBe(
      JSON.stringify({ value: "parseHeader{}", error: null }),
    );
    expect(stats()).toMatchObject({ hits: 2, misses: 2, unused: 0 });
    expect(records).toHaveLength(2);
  });

  // The engine Worker cancels by being terminated (no hook is wired there); this only checks
  // that the wrapper itself honours a hook when one is given.
  it("checks cancellation on every call, also on a hit", () => {
    const cache = new Map<string, PrefetchResult>([
      [prefetchKey("json", "parseHeader", "{}"), { key: "k", ok: true, value: "{}", ms: 1 }],
    ]);
    const { bridge } = withPrefetch(fakeBridge([]), cache, [], () => {
      throw new Error("cancelled");
    });
    expect(() => bridge.call("parseHeader", "{}")).toThrow("cancelled");
  });

  it("recordingBridge keeps the exact arguments in call order", () => {
    const plan: PrefetchItem[] = [];
    const b = recordingBridge(fakeBridge([]), plan);
    b.call("parseHeader", "{}");
    b.callBinary("parseTicksFrame", '{"props": ["X"]}');
    expect(plan).toEqual([
      { kind: "json", method: "parseHeader", argsJson: "{}" },
      { kind: "binary", method: "parseTicksFrame", argsJson: '{"props": ["X"]}' },
    ]);
  });

  it("splitPlan keeps every item exactly once and balances by cost", () => {
    for (const k of [1, 2, 3, 4, 9]) {
      const parts = splitPlan(LAB_PREFETCH_PLAN, k);
      expect(parts.length).toBe(Math.min(k, LAB_PREFETCH_PLAN.length));
      expect(
        parts
          .flat()
          .map((p) => p.argsJson + p.method)
          .sort(),
      ).toEqual(LAB_PREFETCH_PLAN.map((p) => p.argsJson + p.method).sort());
    }
    const two = splitPlan(LAB_PREFETCH_PLAN, 2).map((p) =>
      p.reduce((s, i) => s + (i.estMs ?? 0), 0),
    );
    expect(Math.abs(two[0]! - two[1]!)).toBeLessThan(600);
    expect(splitPlan([], 3)).toEqual([[]]);
  });

  it("under a memory budget, a hit is served only where the live call would pass (review I1)", () => {
    const key = prefetchKey("binary", "parseGrenadesFrame", "{}");
    const make = () =>
      new Map<string, PrefetchResult>([
        [key, { key, ok: true, value: enc.encode("GPF1x"), ms: 5, wasmMemoryBytes: 200 }],
      ]);
    const serve = (heapBytes: number, budgetBytes: number | null) => {
      const live: string[] = [];
      const { bridge, stats } = withPrefetch(fakeBridge(live), make(), [], () => {}, {
        budgetBytes,
        heap: () => heapBytes,
      });
      bridge.callBinary("parseGrenadesFrame", "{}");
      return { live: live.length, stats: stats() };
    };
    expect(serve(100, null)).toMatchObject({ live: 0, stats: { hits: 1 } });
    expect(serve(100, 1000)).toMatchObject({ live: 0, stats: { hits: 1 } });
    // heap already over the budget: the live bridge refuses before the call -> go live
    expect(serve(1001, 1000)).toMatchObject({ live: 1, stats: { hits: 0, budgetFallbacks: 1 } });
    // heap + the instance memory over the budget: the live bridge refuses after the call
    expect(serve(900, 1000)).toMatchObject({ live: 1, stats: { budgetFallbacks: 1 } });
  });

  it("records a hit with the event name and the instance memory", () => {
    const args = '{"event_name": "player_death", "player": ["X", "Y", "Z"], "other": []}';
    const key = prefetchKey("binary", "parseEventFrame", args);
    const records: BridgeCallRecord[] = [];
    const { bridge } = withPrefetch(
      fakeBridge([]),
      new Map([
        [key, { key, ok: true as const, value: enc.encode("GPF1"), ms: 1, wasmMemoryBytes: 7 }],
      ]),
      records,
      () => {},
    );
    bridge.callBinary("parseEventFrame", args);
    expect(records[0]).toMatchObject({ eventName: "player_death", wasmMemoryBytes: 7 });
  });
});
