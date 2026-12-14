import { describe, expect, it } from "vitest";
import { demoparser2Name, qanglePresF32, qfloatF32 } from "../adapter/cs2parserBridge";
import { coordFromCell, entityHandleIndex } from "../adapter/demoparser2Semantics";

describe("demoparser2 rules reproduced by the adapter", () => {
  it("names drop the embedded-struct segments cs2parser keeps", () => {
    expect(demoparser2Name("CCSPlayerPawn.CBodyComponentBaseAnimGraph.m_skeletonInstance.m_vecOrigin.m_cellX")).toBe(
      "CCSPlayerPawn.CBodyComponentBaseAnimGraph.m_cellX",
    );
  });
  it("entity handles", () => {
    expect(entityHandleIndex(0xffffff)).toBe(-1);
    expect(entityHandleIndex(0x12345)).toBe(0x12345 & 0x3fff);
  });
  it("coord_from_cell in f32", () => {
    expect(coordFromCell(32, 1.5)).toBe(Math.fround(32 * 512 - 16384 + 1.5));
    expect(coordFromCell(undefined, 1)).toBeNull();
  });
  it("qangle_precise: the f32 value demoparser2 computes from the same 20-bit integer", () => {
    // golden pair from test60 (CPython/WASM demoparser2 vs cs2parser): 8.884857177734375 / 8.884849548339844
    expect(qanglePresF32(8.884849548339844)).toBe(8.884857177734375);
    expect(qanglePresF32(76.7171859741211)).toBe(76.71719360351562);
    expect(() => qanglePresF32(1.2345)).toThrow();
  });
  it("quantized float: demoparser2 f32 expression from the same bits", () => {
    const qf = { low: 0, high: 1023.96875, dec_mul: 1 / 32767, bit_count: 15 };
    // golden pair from test60 grenades: 403.4999694824219 (demoparser2) vs 403.5 offset part
    const bits = 12912; // 1023.96875 * 12912 / 32767 = 403.5 (f64)
    const v = qf.low + (qf.high - qf.low) * bits * qf.dec_mul;
    const out = qfloatF32(v, qf);
    expect(out).toBe(Math.fround(Math.fround(Math.fround(1023.96875 * bits) * Math.fround(1 / 32767))));
    expect(() => qfloatF32(v + 1e-9, qf)).toThrow();
  });
});
