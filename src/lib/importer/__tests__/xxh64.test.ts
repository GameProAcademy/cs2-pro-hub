import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { Xxh64 } from "../xxh64";

const FX = JSON.parse(
  readFileSync(new URL("../../../test-fixtures/xxh64-vectors.json", import.meta.url), "utf8"),
) as { vectors: Array<{ len: number; seed: number; xxh64: string }> };

/** Same data generator as the Python script that produced the vectors. */
function data(n: number, seed: number): Uint8Array {
  const out = new Uint8Array(n);
  for (let i = 0, o = 0; o < n; i += 1, o += 32) {
    const d = createHash("sha256").update(`${seed}:${i}`).digest();
    out.set(d.subarray(0, Math.min(32, n - o)), o);
  }
  return out;
}

describe("XXH64 matches the reference implementation", () => {
  it.each(FX.vectors)("len $len", ({ len, seed, xxh64 }) => {
    const d = data(len, seed);
    expect(new Xxh64().update(d).hex()).toBe(xxh64);
    // Same digest whatever the chunking (stripe buffer across update() calls).
    for (const step of [1, 3, 7, 31, 33]) {
      const h = new Xxh64();
      for (let o = 0; o < d.length; o += step) h.update(d.subarray(o, o + step));
      expect(h.hex()).toBe(xxh64);
    }
    expect(new Xxh64().update(d).low32()).toBe(parseInt(xxh64.slice(8), 16));
  });
});
