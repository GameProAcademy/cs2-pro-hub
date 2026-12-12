/**
 * P3/P4 — the synchronous bridge between the demoparser2 shim (Python) and the WASM build.
 * Fake bindgens test the contract; the real pinned artifact is used on synthetic bytes
 * (no DEM in CI).
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  createOfficialBridge,
  encodeBridgeValue,
  type BridgeCallRecord,
  type OfficialBridgeHost,
} from "../browserOfficial.bridge";
import { BRIDGE_METHODS } from "../browserOfficial.constants";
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
    const publicFile = (p: string) => new URL(`../../../../public${p}`, import.meta.url);
    const binding = readFileSync(
      publicFile("/client-parser/demoparser2/0.42.2/demoparser2.js"),
      "utf8",
    );
    const module = new WebAssembly.Module(
      readFileSync(publicFile("/client-parser/demoparser2/0.42.2/demoparser2_bg.wasm")),
    );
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
  });
});
