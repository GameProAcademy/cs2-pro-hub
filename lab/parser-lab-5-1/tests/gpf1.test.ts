import { describe, expect, it } from "vitest";
import { encodeGpb1, encodeGpf1 } from "../adapter/gpf1";

const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at, true);

describe("GPF1 encoder (layout read by the shim's _decode_gpf1)", () => {
  it("header, column header, 8-byte padding relative to the frame start", () => {
    const b = encodeGpf1({ columns: ["tick", "name"], kinds: ["i32", "str"], data: [[1, 2], ["a", null]], emptyList: false });
    expect(new TextDecoder().decode(b.subarray(0, 4))).toBe("GPF1");
    expect([u32(b, 4), u32(b, 8), u32(b, 12), u32(b, 16), u32(b, 20)]).toEqual([1, 0, 2, 2, 0]);
    expect(b.length % 8).toBe(0);
  });
  it("emptyList frame", () => {
    const b = encodeGpf1({ columns: [], kinds: [], data: [], emptyList: true });
    expect([u32(b, 8), u32(b, 12), u32(b, 16)]).toEqual([1, 0, 0]);
  });
  it("bundle entries are 8-aligned from the bundle start", () => {
    const f = { columns: ["x"], kinds: ["f32"], data: [[1.5, { $f: "nan" }]], emptyList: false };
    const b = encodeGpb1([{ name: "a", frame: f }, { name: "b", error: "boom" }]);
    expect(new TextDecoder().decode(b.subarray(0, 4))).toBe("GPB1");
    expect(u32(b, 8)).toBe(2);
    expect(b.length % 8).toBe(0);
  });
});
