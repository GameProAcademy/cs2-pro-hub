/**
 * P3/P4 — the synchronous bridge between the demoparser2 shim (Python) and the WASM build.
 * Fake bindgens test the contract; the real pinned artifact is used on synthetic bytes
 * (no DEM in CI).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  BROWSER_OFFICIAL_BINDING_SHA256,
  BROWSER_OFFICIAL_WASM_BYTES,
  BROWSER_OFFICIAL_WASM_SHA256,
} from "../browserOfficial.constants";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  createOfficialBridge,
  encodeBridgeValue,
  type BridgeCallRecord,
  type OfficialBridgeHost,
} from "../browserOfficial.bridge";
import { BRIDGE_LIMITS, BRIDGE_METHODS } from "../browserOfficial.constants";
import {
  buildIsolatedGlueSource,
  CLIENT_DIRECT_READ_CHUNK_BYTES,
  CLIENT_GLUE_FACTORY_GLOBAL,
  type IsolatedBindgen,
} from "@/lib/client-parser/clientParser.wasmGlue";
import { ClientParserError } from "@/lib/client-parser/clientParser.errors";

function fakeBindgen(api: Record<string, (...args: unknown[]) => unknown>, memoryBytes = 1 << 20) {
  const memory = new WebAssembly.Memory({ initial: Math.ceil(memoryBytes / 65536) });
  let next = 8;
  return Object.assign(() => Promise.resolve(), api, {
    __gameproAllocFile: (length: number) => {
      const ptr = next;
      next += length;
      return ptr;
    },
    __gameproMemory: () => memory,
  }) as unknown as IsolatedBindgen;
}

function host(
  make: () => IsolatedBindgen,
  demo: Uint8Array,
  extra: Partial<OfficialBridgeHost> = {},
): OfficialBridgeHost & { reads: Array<[number, number]>; instances: number } {
  const state = { reads: [] as Array<[number, number]>, instances: 0 };
  return Object.assign(state, {
    instantiate: () => {
      state.instances += 1;
      return make();
    },
    readDemoChunk: (offset: number, length: number) => {
      state.reads.push([offset, length]);
      return demo.slice(offset, offset + length);
    },
    demoSize: demo.byteLength,
    now: () => 0,
    assertActive: () => {},
    // The preload path (P3) is exercised here; the streaming path has its own tests.
    input: "preload" as const,
    instancePolicy: "fresh" as const,
    ...extra,
  });
}

describe("browser official bridge", () => {
  it("exposes exactly the demoparser2 binding calls the official parser needs", () => {
    expect([...BRIDGE_METHODS].sort()).toEqual(
      [
        "listGameEventsNormal",
        "listUpdatedFieldsNormal",
        "parseEventFrame",
        "parseGrenadesFrame",
        "parseHeader",
        "parsePlayerInfoFrame",
        "parseTicksFrame",
      ].sort(),
    );
  });

  it("uses a fresh instance per call and copies the demo in 8 MiB blocks", () => {
    const demo = new Uint8Array(CLIENT_DIRECT_READ_CHUNK_BYTES + 5).fill(7);
    let seen: Uint8Array | null = null;
    const records: BridgeCallRecord[] = [];
    const h = host(() => {
      const memory = new WebAssembly.Memory({ initial: 160 });
      return Object.assign(() => Promise.resolve(), {
        __gameproAllocFile: () => 16,
        __gameproMemory: () => memory,
        parseHeader: (file: { ptr: number; length: number; __gameproPreloaded: boolean }) => {
          expect(file.__gameproPreloaded).toBe(true);
          seen = new Uint8Array(memory.buffer, file.ptr, file.length).slice();
          return new Map([["map_name", "de_test"]]);
        },
      }) as unknown as IsolatedBindgen;
    }, demo);
    const bridge = createOfficialBridge(h, records);
    expect(JSON.parse(bridge.call("parseHeader", "{}"))).toEqual({
      value: { map_name: "de_test" },
      error: null,
    });
    expect(JSON.parse(bridge.call("parseHeader", "{}")).error).toBeNull();
    expect(h.instances).toBe(2);
    expect(h.reads).toEqual([
      [0, CLIENT_DIRECT_READ_CHUNK_BYTES],
      [CLIENT_DIRECT_READ_CHUNK_BYTES, 5],
      [0, CLIENT_DIRECT_READ_CHUNK_BYTES],
      [CLIENT_DIRECT_READ_CHUNK_BYTES, 5],
    ]);
    expect(seen).not.toBeNull();
    expect(Buffer.compare(Buffer.from(seen as unknown as Uint8Array), Buffer.from(demo))).toBe(0);
    expect(records.map((r) => r.method)).toEqual(["parseHeader", "parseHeader"]);
  });

  it("refuses unknown methods and invalid arguments before any parser call", () => {
    let calls = 0;
    const records: BridgeCallRecord[] = [];
    const bridge = createOfficialBridge(
      host(
        () =>
          fakeBindgen({
            parseEventFrame: () => (calls += 1),
            parseTicksFrame: () => (calls += 1),
            parseGrenadesFrame: () => (calls += 1),
          }),
        new Uint8Array(16),
      ),
      records,
    );
    const bad: Array<[string, unknown]> = [
      ["parseWeapons", {}],
      ["parseEventFrame", { event_name: "" }],
      ["parseEventFrame", { event_name: "x".repeat(129) }],
      ["parseEventFrame", { event_name: "player_death", player: [1] }],
      ["parseTicksFrame", { props: ["X"], ticks: [1.5] }],
      ["parseTicksFrame", { props: ["X"], ticks: null, players: ["not-a-steamid"] }],
      ["parseTicksFrame", { props: "X" }],
      ["parseGrenadesFrame", { extra: null, grenades: "yes" }],
    ];
    for (const [method, args] of bad) {
      const reply = JSON.parse(
        createOfficialBridge(
          host(() => fakeBindgen({}), new Uint8Array(1)),
          [],
        ).call(method, JSON.stringify(args)),
      );
      expect(reply.value).toBeNull();
      expect(reply.errorKind).toBe("error");
      const again = JSON.parse(bridge.call(method, JSON.stringify(args)));
      expect(again.error).toMatch(/invalid bridge argument|unsupported bridge method/);
    }
    expect(JSON.parse(bridge.call("parseHeader", "[]")).error).toMatch(/invalid bridge argument/);
    expect(calls).toBe(0);
  });

  it("classifies failures the way the official parser must see them", () => {
    const kinds = (fail: () => never) =>
      JSON.parse(
        createOfficialBridge(
          host(() => fakeBindgen({ parseHeader: fail }), new Uint8Array(4)),
          [],
        ).call("parseHeader", "{}"),
      ).errorKind;
    expect(
      kinds(() => {
        throw new Error("DemoEndsEarly");
      }),
    ).toBe("error");
    expect(
      kinds(() => {
        throw new WebAssembly.RuntimeError("unreachable");
      }),
    ).toBe("panic");
    expect(
      kinds(() => {
        throw new RangeError("WebAssembly.Memory.grow(): Maximum memory size exceeded");
      }),
    ).toBe("memory");
    // Tags set by the P3 frames (the native binding panics on event series of unequal length).
    expect(
      kinds(() => {
        throw new Error("[[panic]]event key series length mismatch: x");
      }),
    ).toBe("panic");
    expect(
      kinds(() => {
        throw new Error("[[value]]bad name");
      }),
    ).toBe("value");
    const cancelled = createOfficialBridge(
      host(() => fakeBindgen({ parseHeader: () => ({}) }), new Uint8Array(4), {
        assertActive: () => {
          throw new ClientParserError("CLIENT_CANCELLED");
        },
      }),
      [],
    );
    expect(JSON.parse(cancelled.call("parseHeader", "{}")).errorKind).toBe("cancelled");
  });

  it("tags non-finite floats so the shim can restore them", () => {
    expect(JSON.parse(encodeBridgeValue([1.5, Number.NaN, Infinity, -Infinity, null]))).toEqual([
      1.5,
      { $f: "nan" },
      { $f: "inf" },
      { $f: "-inf" },
      null,
    ]);
  });

  it("answers from the real pinned WASM: a P3 frame export on non-demo bytes fails as a parser error", () => {
    const artifact = (p: string) =>
      new URL(
        `../../../../scripts/browser-official/artifact/demoparser2-0.42.2/${p}`,
        import.meta.url,
      );
    const bindingBytes = readFileSync(artifact("demoparser2.js"));
    const wasmBytes = readFileSync(artifact("demoparser2_bg.wasm"));
    // The run uses exactly the pinned experimental artifact.
    expect(createHash("sha256").update(bindingBytes).digest("hex")).toBe(
      BROWSER_OFFICIAL_BINDING_SHA256,
    );
    expect(createHash("sha256").update(wasmBytes).digest("hex")).toBe(BROWSER_OFFICIAL_WASM_SHA256);
    expect(wasmBytes.length).toBe(BROWSER_OFFICIAL_WASM_BYTES);
    const binding = bindingBytes.toString("utf8");
    const module = new WebAssembly.Module(wasmBytes);
    const context = vm.createContext({
      crypto: globalThis.crypto,
      TextDecoder,
      TextEncoder,
      WebAssembly,
      console,
      Object,
      Array,
      Uint8Array,
      Int32Array,
      Error,
      Map,
    });
    context["globalThis"] = context;
    context["self"] = context;
    vm.runInContext(buildIsolatedGlueSource(binding), context);
    const factory = context[CLIENT_GLUE_FACTORY_GLOBAL] as () => IsolatedBindgen;
    const records: BridgeCallRecord[] = [];
    const bridge = createOfficialBridge(
      host(() => {
        const bindgen = factory();
        (bindgen as unknown as { initSync: (i: { module: WebAssembly.Module }) => void }).initSync({
          module,
        });
        return bindgen;
      }, new TextEncoder().encode("PBDEMS2\0not a real demo body")),
      records,
    );
    for (const method of BRIDGE_METHODS) {
      const args =
        method === "parseEventFrame"
          ? { event_name: "player_death", player: ["X"], other: [] }
          : method === "parseTicksFrame"
            ? { props: ["team_num"], ticks: [1], players: null }
            : method === "parseGrenadesFrame"
              ? { extra: null, grenades: true }
              : {};
      const reply = JSON.parse(bridge.call(method, JSON.stringify(args)));
      expect(reply.value === null ? reply.errorKind : "value").toMatch(/^(error|panic|value)$/);
    }
    expect(records).toHaveLength(BRIDGE_METHODS.length);
    expect(records.every((r) => r.wasmMemoryBytes === null || r.wasmMemoryBytes > 0)).toBe(true);
    // Unknown property names: the native binding maps an rm_user_friendly_names error to
    // ValueError, but that function never fails (parser_settings.rs l.170-181), so native and
    // WASM both reach the parse and fail there as a plain parser error (Exception).
    for (const [method, args] of [
      ["parseEventFrame", { event_name: "player_death", player: ["no_such_prop"], other: [] }],
      ["parseTicksFrame", { props: ["no_such_prop"], ticks: null, players: null }],
      ["parseGrenadesFrame", { extra: ["no_such_prop"], grenades: false }],
    ] as const) {
      const reply = JSON.parse(bridge.call(method, JSON.stringify(args)));
      expect(reply.value, method).toBeNull();
      expect(reply.errorKind, `${method}: ${String(reply.error)}`).toBe("error");
      expect(String(reply.error), method).not.toContain("[[");
    }
  });

  it("streams the demo to the real WASM: same answers as the preload path, cancellable inside a call", () => {
    const artifact = (p: string) =>
      new URL(
        `../../../../scripts/browser-official/artifact/demoparser2-0.42.2/${p}`,
        import.meta.url,
      );
    const binding = readFileSync(artifact("demoparser2.js")).toString("utf8");
    const module = new WebAssembly.Module(readFileSync(artifact("demoparser2_bg.wasm")));
    const context = vm.createContext({
      crypto: globalThis.crypto,
      TextDecoder,
      TextEncoder,
      WebAssembly,
      console,
      Object,
      Array,
      Uint8Array,
      Int32Array,
      Error,
      Map,
    });
    context["globalThis"] = context;
    context["self"] = context;
    vm.runInContext(buildIsolatedGlueSource(binding), context);
    const factory = context[CLIENT_GLUE_FACTORY_GLOBAL] as () => IsolatedBindgen;
    const make = () => {
      const bindgen = factory();
      (bindgen as unknown as { initSync: (i: { module: WebAssembly.Module }) => void }).initSync({
        module,
      });
      return bindgen;
    };
    // A CS2 header followed by bytes that are not a demo: both paths must fail the same way.
    const demo = new Uint8Array(20 * 1024 * 1024);
    demo.set(new TextEncoder().encode("PBDEMS2\0"), 0);
    for (let i = 16; i < demo.length; i += 1) demo[i] = (i * 2654435761) >>> 24;
    const preloadRecords: BridgeCallRecord[] = [];
    const streamRecords: BridgeCallRecord[] = [];
    const preloadHost = host(make, demo);
    const streamHost = host(make, demo, { input: "stream" });
    const preload = createOfficialBridge(preloadHost, preloadRecords);
    const stream = createOfficialBridge(streamHost, streamRecords);
    const calls: Array<[string, Record<string, unknown>]> = [
      ["parseHeader", {}],
      ["listGameEventsNormal", {}],
      ["listUpdatedFieldsNormal", {}],
      ["parsePlayerInfoFrame", {}],
    ];
    for (const [method, args] of calls)
      expect(stream.call(method, JSON.stringify(args)), method).toBe(
        preload.call(method, JSON.stringify(args)),
      );
    const binaryCalls: Array<[string, Record<string, unknown>]> = [
      ["parseEventFrame", { event_name: "player_death", player: ["X"], other: [] }],
      ["parseEventFrames", { event_names: ["player_death", "round_end"], player: [], other: [] }],
      ["parseTicksFrame", { props: ["team_num"], ticks: [1], players: null }],
      ["parseGrenadesFrame", { extra: null, grenades: true }],
    ];
    const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
    for (const [method, args] of binaryCalls)
      expect(text(stream.callBinary(method, JSON.stringify(args))), method).toBe(
        text(preload.callBinary(method, JSON.stringify(args))),
      );
    expect(streamRecords.every((r) => r.input === "stream" && r.stream !== null)).toBe(true);
    expect(preloadRecords.every((r) => r.input === "preload" && r.stream === null)).toBe(true);
    // The stream reads inside the file, in windows of at most 8 MiB (no frame here is larger),
    // and never preloads the whole demo.
    expect(streamHost.reads.length).toBeGreaterThan(0);
    for (const [offset, length] of streamHost.reads) {
      expect(offset + length).toBeLessThanOrEqual(demo.length);
      expect(length).toBeLessThanOrEqual(CLIENT_DIRECT_READ_CHUNK_BYTES);
    }
    for (const record of streamRecords)
      expect(record.stream!.windowBytes).toBeLessThanOrEqual(CLIENT_DIRECT_READ_CHUNK_BYTES);
    // Cancel inside a call: the source throws at its next read; the call fails as "cancelled"
    // even though the core would otherwise treat missing bytes as the end of the demo.
    let reads = 0;
    const cancelling = createOfficialBridge(
      host(make, demo, {
        input: "stream",
        assertActive: () => {
          reads += 1;
          if (reads > 1) throw new ClientParserError("CLIENT_CANCELLED"); // 1 = call start
        },
      }),
      [],
    );
    const reply = JSON.parse(cancelling.call("listGameEventsNormal", "{}"));
    expect(reply.errorKind).toBe("cancelled");
    // A short read is never taken as the end of the demo.
    const short = createOfficialBridge(
      host(make, demo, {
        input: "stream",
        readDemoChunk: (offset: number, length: number) =>
          demo.slice(offset, offset + Math.max(0, length - 1)),
      }),
      [],
    );
    const shortReply = JSON.parse(short.call("parseHeader", "{}"));
    expect(shortReply.error).toBeTruthy();
    // ... it is a host read failure ("io" -> HostReadFailure, which ends the run) and it is
    // sticky: every later call of this run fails the same way, binary calls included.
    expect(shortReply.errorKind).toBe("io");
    expect(JSON.parse(short.call("listGameEventsNormal", "{}")).errorKind).toBe("io");
    const blob = short.callBinary(
      "parseTicksFrame",
      JSON.stringify({ props: ["X"], ticks: null, players: null }),
    );
    expect(new TextDecoder().decode(blob.subarray(0, 4))).toBe("GPE1");
    expect(JSON.parse(new TextDecoder().decode(blob.subarray(4))).errorKind).toBe("io");
    // A throwing read (file moved or changed) is the same failure.
    const unreadable = createOfficialBridge(
      host(make, demo, {
        input: "stream",
        readDemoChunk: () => {
          throw new DOMException("NotReadableError", "NotReadableError");
        },
      }),
      [],
    );
    expect(JSON.parse(unreadable.call("parseHeader", "{}")).errorKind).toBe("io");
    // The budget is also enforced INSIDE a streaming call, at every window read.
    let heapNow = 0;
    const budgeted = createOfficialBridge(
      host(make, demo, {
        input: "stream",
        memoryBudgetBytes: 64 * 1024 * 1024,
        pythonHeapBytes: () => heapNow,
      }),
      [],
    );
    heapNow = 63 * 1024 * 1024; // under budget at call start; over it once the instance exists
    expect(JSON.parse(budgeted.call("listGameEventsNormal", "{}")).errorKind).toBe("memory");
  });

  it("enforces the memory budget at call start and end (fail-closed as memory)", () => {
    const demo = new Uint8Array(1024);
    const api = { parseHeader: () => ({ a: "b" }) };
    let pythonHeap = 100;
    const make = () => fakeBindgen(api, 1 << 20); // 1 MiB instance memory
    const records: BridgeCallRecord[] = [];
    const bridge = createOfficialBridge(
      host(make, demo, {
        memoryBudgetBytes: (1 << 20) + 200,
        pythonHeapBytes: () => pythonHeap,
      }),
      records,
    );
    expect(JSON.parse(bridge.call("parseHeader", "{}")).value).toEqual({ a: "b" });
    pythonHeap = 300; // instance (1 MiB) + Python heap now exceed the budget after the call
    expect(JSON.parse(bridge.call("parseHeader", "{}")).errorKind).toBe("memory");
    pythonHeap = (1 << 20) + 201; // Python memory alone over budget: refused before instantiating
    const before = records.length;
    let instances = 0;
    const counting = createOfficialBridge(
      host(
        () => {
          instances += 1;
          return make();
        },
        demo,
        { memoryBudgetBytes: (1 << 20) + 200, pythonHeapBytes: () => pythonHeap },
      ),
      records,
    );
    expect(JSON.parse(counting.call("parseHeader", "{}")).errorKind).toBe("memory");
    expect(instances).toBe(0);
    expect(records.length).toBe(before + 1);
  });

  const withoutPolicy = (h: OfficialBridgeHost): OfficialBridgeHost => {
    const { instancePolicy: _policy, ...rest } = h;
    return rest;
  };
  it("reuses a small instance under the default policy and replaces it after a failed call", () => {
    const demo = new Uint8Array(1024);
    let calls = 0;
    const api = {
      parseHeader: () => {
        calls += 1;
        if (calls === 2) throw new WebAssembly.RuntimeError("unreachable");
        return { a: String(calls) };
      },
    };
    let instances = 0;
    const records: BridgeCallRecord[] = [];
    const bridge = createOfficialBridge(
      withoutPolicy(
        host(() => {
          instances += 1;
          return fakeBindgen(api);
        }, demo),
      ),
      records,
    );
    expect(JSON.parse(bridge.call("parseHeader", "{}")).value).toEqual({ a: "1" });
    expect(JSON.parse(bridge.call("parseHeader", "{}")).errorKind).toBe("panic"); // trap
    expect(JSON.parse(bridge.call("parseHeader", "{}")).value).toEqual({ a: "3" });
    expect(JSON.parse(bridge.call("parseHeader", "{}")).value).toEqual({ a: "4" });
    // 1st call: new; 2nd: reused (and trapped, so dropped); 3rd: new; 4th: reused.
    expect(instances).toBe(2);
    expect(records.map((r) => r.instanceReused)).toEqual([false, true, false, true]);
  });

  it('"bounded" keeps an instance only while its memory is within the reuse limit', () => {
    const demo = new Uint8Array(1024);
    let instances = 0;
    const records: BridgeCallRecord[] = [];
    const api = { parseHeader: () => ({}) };
    const bridge = createOfficialBridge(
      host(
        () => {
          instances += 1;
          return fakeBindgen(api, 1 << 20);
        },
        demo,
        { instancePolicy: "bounded" },
      ),
      records,
    );
    for (let i = 0; i < 4; i++) bridge.call("parseHeader", "{}");
    // A small instance is created once and serves all four calls.
    expect(records.map((r) => r.instanceReused)).toEqual([false, true, true, true]);
    expect(instances).toBe(1);
  });
  it('"bounded" releases an instance that grew past the reuse limit', () => {
    const demo = new Uint8Array(1024);
    const big = BRIDGE_LIMITS.reuseInstanceBytes + 65536;
    let instances = 0;
    const records: BridgeCallRecord[] = [];
    const api = { parseHeader: () => ({}) };
    const bridge = createOfficialBridge(
      host(
        () => {
          instances += 1;
          return fakeBindgen(api, instances === 1 ? big : 1 << 20);
        },
        demo,
        { instancePolicy: "bounded" },
      ),
      records,
    );
    for (let i = 0; i < 3; i++) bridge.call("parseHeader", "{}");
    // call 1: big instance, released; call 2: new small instance, kept; call 3: reused.
    expect(records.map((r) => r.instanceReused)).toEqual([false, false, true]);
    expect(instances).toBe(2);
  });

  it("a call that fails after the export returned does not hand its instance on", () => {
    const demo = new Uint8Array(1024);
    let instances = 0;
    const records: BridgeCallRecord[] = [];
    let heapBytes = 0;
    let calls = 0;
    const api = {
      parseHeader: () => {
        calls += 1;
        heapBytes = calls === 2 ? 128 * 1024 * 1024 : 0; // Python grows during the 2nd call
        return {};
      },
    };
    const bridge = createOfficialBridge(
      host(
        () => {
          instances += 1;
          return fakeBindgen(api);
        },
        demo,
        {
          instancePolicy: "bounded",
          memoryBudgetBytes: 64 * 1024 * 1024,
          pythonHeapBytes: () => heapBytes,
        },
      ),
      records,
    );
    expect(JSON.parse(bridge.call("parseHeader", "{}")).error).toBeNull();
    // 2nd: runs on the kept instance, then fails the post-call budget check.
    expect(JSON.parse(bridge.call("parseHeader", "{}")).errorKind).toBe("memory");
    heapBytes = 0; // Python released the memory
    expect(JSON.parse(bridge.call("parseHeader", "{}")).error).toBeNull();
    // 3rd: a new instance, because the failed call did not keep its instance.
    expect(records.map((r) => r.instanceReused)).toEqual([false, true, false]);
    expect(instances).toBe(2);
  });
});
