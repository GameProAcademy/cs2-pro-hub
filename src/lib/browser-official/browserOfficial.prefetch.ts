/**
 * LABORATORY ONLY (CS2 PRO PARSER LAB 4.0, experiment E-PAR-1): speculative prefetch of the
 * demoparser2 calls that depend on nothing Python computes.
 *
 * A second Worker (its own demoparser2 instance, its own reads of the same File) runs these
 * calls WHILE the engine Worker is still loading Pyodide and the packages. Their results are
 * kept by exact (kind, method, argsJson); when the official Python code later makes a call
 * with exactly those arguments, the bridge answers from the prefetched result instead of
 * running the same deterministic parse again. Anything else, a different argument, an error
 * in the prefetch or a result not yet arrived, goes to the normal bridge (live call).
 *
 * No SharedArrayBuffer, no Atomics, no COOP/COEP: results arrive as ordinary messages
 * (ArrayBuffers transferred) during the asynchronous Pyodide load. Never enabled for players.
 */
import type { BridgeCallRecord, OfficialBridge } from "./browserOfficial.bridge";

export type PrefetchKind = "json" | "binary";

export interface PrefetchItem {
  kind: PrefetchKind;
  method: string;
  argsJson: string;
  /** Relative cost (ms measured on test60, Node), only used to split the plan across Workers. */
  estMs?: number;
}

/**
 * The calls of the official parser whose arguments are constants of the official code (the
 * exact argsJson the shim sends, recorded from a run with LAB_CALLPLAN and checked by the
 * hit/miss counters of every lab run). Longest first, so the most valuable ones land first.
 */
export const LAB_PREFETCH_PLAN: readonly PrefetchItem[] = [
  { kind: "json", method: "listUpdatedFieldsNormal", argsJson: "{}", estMs: 1480 },
  {
    kind: "binary",
    method: "parseGrenadesFrame",
    argsJson: '{"extra": null, "grenades": true}',
    estMs: 1110,
  },
  {
    kind: "binary",
    method: "parseEventFrame",
    argsJson: '{"event_name": "player_death", "player": ["X", "Y", "Z"], "other": []}',
    estMs: 730,
  },
  {
    kind: "binary",
    method: "parseEventFrame",
    argsJson: '{"event_name": "round_end", "player": [], "other": ["game_phase"]}',
    estMs: 700,
  },
  { kind: "json", method: "listGameEventsNormal", argsJson: "{}", estMs: 205 },
  { kind: "json", method: "parsePlayerInfoFrame", argsJson: "{}", estMs: 150 },
  { kind: "json", method: "parseHeader", argsJson: "{}", estMs: 20 },
];

/**
 * Splits the plan across `workers` prefetch Workers (longest-processing-time first: each item
 * goes to the least-loaded Worker), so with spare cores the slowest Worker finishes sooner.
 */
export function splitPlan(plan: readonly PrefetchItem[], workers: number): PrefetchItem[][] {
  const n = Math.max(1, Math.min(Math.floor(workers) || 1, plan.length || 1));
  const parts: PrefetchItem[][] = Array.from({ length: n }, () => []);
  const load = new Array<number>(n).fill(0);
  const sorted = [...plan].sort((a, b) => (b.estMs ?? 0) - (a.estMs ?? 0));
  for (const item of sorted) {
    let best = 0;
    for (let i = 1; i < n; i++) if (load[i]! < load[best]!) best = i;
    parts[best]!.push(item);
    load[best]! += item.estMs ?? 0;
  }
  return parts;
}

/** Longest wait ("all") for the prefetch Workers before RUN; the rest then runs live. */
export const LAB_PREFETCH_MAX_WAIT_MS = 60_000;

export const prefetchKey = (kind: PrefetchKind, method: string, argsJson: string) =>
  `${kind}\u0000${method}\u0000${argsJson}`;

export type PrefetchResult = {
  key: string;
  ok: true;
  value: string | Uint8Array;
  ms: number;
  /** Memory of the demoparser2 instance that produced it (for the bridge budget checks). */
  wasmMemoryBytes?: number | null;
};

const DECODER = new TextDecoder();

/** True when the bridge answered with an error (such results are never cached). */
export function isBridgeError(kind: PrefetchKind, value: string | Uint8Array): boolean {
  if (kind === "binary") {
    const bytes = value as Uint8Array;
    return bytes.byteLength >= 4 && DECODER.decode(bytes.subarray(0, 4)) === "GPE1";
  }
  try {
    return (JSON.parse(value as string) as { error?: unknown }).error != null;
  } catch {
    return true;
  }
}

/** Runs the plan on a bridge of the prefetch Worker; reports each successful result. */
export function runPrefetchPlan(
  bridge: OfficialBridge,
  plan: readonly PrefetchItem[],
  now: () => number,
  onResult: (result: PrefetchResult) => void,
  records?: readonly BridgeCallRecord[],
): void {
  for (const item of plan) {
    const before = records?.length ?? 0;
    const started = now();
    const value =
      item.kind === "binary"
        ? bridge.callBinary(item.method, item.argsJson)
        : bridge.call(item.method, item.argsJson);
    if (isBridgeError(item.kind, value)) continue; // the live call will reproduce it
    onResult({
      key: prefetchKey(item.kind, item.method, item.argsJson),
      ok: true,
      value,
      ms: now() - started,
      wasmMemoryBytes:
        records && records.length > before
          ? (records[records.length - 1]!.wasmMemoryBytes ?? null)
          : null,
    });
  }
}

export interface PrefetchStats {
  hits: number;
  misses: number;
  unused: number;
  savedMs: number;
  hitKeys: string[];
  /** Hits not served because the run's memory budget would have refused the live call. */
  budgetFallbacks: number;
}

export interface PrefetchBudget {
  /** The run's memory budget (null = none), the same one the live bridge enforces. */
  budgetBytes?: number | null;
  /** Python heap bytes now (the live bridge's `pythonHeapBytes`). */
  heap?: () => number | null;
}

/**
 * Wraps the engine Worker's bridge: an exact-argument match is answered once from `cache`
 * (and removed from it), everything else goes to `inner`. A hit is recorded like a call, with
 * the time the prefetch Worker spent on it in `savedMs`.
 */
export function withPrefetch(
  inner: OfficialBridge,
  cache: Map<string, PrefetchResult>,
  records: BridgeCallRecord[],
  assertActive: () => void,
  budget: PrefetchBudget = {},
): { bridge: OfficialBridge; stats: () => PrefetchStats } {
  let budgetFallbacks = 0;
  const heap = () => {
    try {
      return budget.heap?.() ?? null;
    } catch {
      return null;
    }
  };
  let hits = 0;
  let misses = 0;
  let savedMs = 0;
  const hitKeys: string[] = [];
  const take = (kind: PrefetchKind, method: string, argsJson: string) => {
    assertActive();
    const key = prefetchKey(kind, method, argsJson);
    const hit = cache.get(key);
    if (!hit) {
      misses += 1;
      return null;
    }
    // The live bridge refuses a call when the Python heap is over the budget before it starts,
    // or when heap + the instance's memory is over it afterwards (CLIENT_WASM_MEMORY_FAILURE ->
    // MemoryError in Python). A hit must not succeed where the live call would fail, so under
    // a budget the same checks decide, and a refusal goes live to produce the identical error.
    if (budget.budgetBytes != null) {
      const now = heap() ?? 0;
      if (
        now > budget.budgetBytes ||
        hit.wasmMemoryBytes == null ||
        now + hit.wasmMemoryBytes > budget.budgetBytes
      ) {
        cache.delete(key);
        budgetFallbacks += 1;
        misses += 1;
        return null;
      }
    }
    cache.delete(key);
    hits += 1;
    savedMs += hit.ms;
    hitKeys.push(`${kind}:${method}`);
    records.push({
      method: method as BridgeCallRecord["method"],
      transport: kind,
      eventName: eventNameOf(method, argsJson),
      batchSize: null,
      durationMs: 0,
      preloadMs: 0,
      wasmMemoryBytes: hit.wasmMemoryBytes ?? null,
      resultChars: typeof hit.value === "string" ? hit.value.length : 0,
      resultBytes: typeof hit.value === "string" ? 0 : hit.value.byteLength,
      pythonHeapBeforeBytes: heap(),
      pythonHeapAfterBytes: heap(),
      input: "stream",
      instanceReused: false,
      stream: null,
      error: null,
      errorKind: null,
      // laboratory marker: answered from the prefetch Worker
      ...({ prefetchedMs: hit.ms } as object),
    } as BridgeCallRecord);
    return hit.value;
  };
  return {
    bridge: {
      call(method, argsJson) {
        const hit = take("json", method, argsJson);
        return hit === null ? inner.call(method, argsJson) : (hit as string);
      },
      callBinary(method, argsJson) {
        const hit = take("binary", method, argsJson);
        return hit === null ? inner.callBinary(method, argsJson) : (hit as Uint8Array);
      },
      probe(label) {
        inner.probe(label);
      },
    },
    stats: () => ({ hits, misses, unused: cache.size, savedMs, hitKeys, budgetFallbacks }),
  };
}

function eventNameOf(method: string, argsJson: string): string | null {
  if (method !== "parseEventFrame") return null;
  try {
    const name = (JSON.parse(argsJson) as { event_name?: unknown }).event_name;
    return typeof name === "string" ? name.slice(0, 128) : null;
  } catch {
    return null;
  }
}

/** Laboratory: records every call's exact arguments, to derive LAB_PREFETCH_PLAN. */
export function recordingBridge(inner: OfficialBridge, plan: PrefetchItem[]): OfficialBridge {
  return {
    call(method, argsJson) {
      plan.push({ kind: "json", method, argsJson });
      return inner.call(method, argsJson);
    },
    callBinary(method, argsJson) {
      plan.push({ kind: "binary", method, argsJson });
      return inner.callBinary(method, argsJson);
    },
    probe(label) {
      inner.probe(label);
    },
  };
}
