import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { bunzip2, Bunzip2Error, isCs2DemoHeader } from "../bunzip2";

const fx = JSON.parse(
  readFileSync(new URL("./fixtures/bz2-vectors.json", import.meta.url), "utf8"),
) as Record<string, { bz2: string; sha256: string; len: number }>;
const bytes = (b64: string) => Uint8Array.from(Buffer.from(b64, "base64"));
const sha = (chunks: Uint8Array[]) => {
  const h = createHash("sha256");
  for (const c of chunks) h.update(c);
  return h.digest("hex");
};
const BIG = 1_500 * 1024 * 1024;

// Vectors were produced by CPython's bz2 (libbzip2): see fixtures/bz2-vectors.json.
describe("bunzip2 (port of seek-bzip, CRC-verified)", () => {
  for (const name of ["small", "large", "runs", "multi"]) {
    it(`decodes the ${name} vector byte-for-byte`, async () => {
      const v = fx[name]!;
      const out = await bunzip2(bytes(v.bz2), { maxOutputBytes: BIG });
      expect(out.reduce((n, c) => n + c.length, 0)).toBe(v.len);
      expect(sha(out)).toBe(v.sha256);
    });
  }

  it("reports progress once per block (large vector = several blocks)", async () => {
    let calls = 0;
    await bunzip2(bytes(fx["large"]!.bz2), {
      maxOutputBytes: BIG,
      onBlock: () => void (calls += 1),
    });
    expect(calls).toBeGreaterThanOrEqual(3);
  });

  it("detects corruption through the CRC / structure checks", async () => {
    const data = bytes(fx["small"]!.bz2);
    let rejected = 0;
    for (const offset of [20, 60, 200, data.length - 8]) {
      const broken = data.slice();
      broken[offset] = broken[offset]! ^ 0x55;
      await bunzip2(broken, { maxOutputBytes: BIG }).then(
        () => undefined,
        (e) => {
          expect(e).toBeInstanceOf(Bunzip2Error);
          rejected += 1;
        },
      );
    }
    expect(rejected).toBe(4);
  });

  it("refuses non-bzip2 data and truncated input", async () => {
    await expect(
      bunzip2(new TextEncoder().encode("PBDEMS2\0not compressed"), { maxOutputBytes: BIG }),
    ).rejects.toMatchObject({ code: "NOT_BZIP_DATA" });
    const data = bytes(fx["small"]!.bz2);
    await expect(
      bunzip2(data.slice(0, data.length - 30), { maxOutputBytes: BIG }),
    ).rejects.toBeInstanceOf(Bunzip2Error);
  });

  it("enforces the output cap (decompression-bomb guard)", async () => {
    await expect(bunzip2(bytes(fx["runs"]!.bz2), { maxOutputBytes: 10_000 })).rejects.toMatchObject(
      { code: "OUTPUT_TOO_LARGE" },
    );
  });

  it("recognises the CS2 demo header", async () => {
    const demo = await bunzip2(bytes(fx["small"]!.bz2), { maxOutputBytes: BIG });
    expect(isCs2DemoHeader(demo[0]!)).toBe(true);
    const text = await bunzip2(bytes(fx["notDemo"]!.bz2), { maxOutputBytes: BIG });
    expect(isCs2DemoHeader(text[0]!)).toBe(false);
  });
});
