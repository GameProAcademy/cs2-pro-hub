/**
 * NORMALIZER 1.1.2 — every decoder / normalizer failure reaches the import UIs as one of five
 * categories (corrupted, unsupported, safety limit, cancelled, timeout), keeps its technical code
 * in `detail`, and never carries file content. Inputs are synthetic.
 */
import { describe, expect, it } from "vitest";

import { bunzip2 } from "@/lib/steam/autoimport/bunzip2";
import { syntheticDemo } from "@/test-fixtures/syntheticDemo";

import { DemoFileError, demoErrorCategory, prepareDemoBytes } from "../demoFile";
import { normalizeDemo, NormalizeError, toDemoFileError } from "../normalizeDemo";
import { MAX_ZSTD_FRAMES, ZstdDecodeError, type ZstdErrorCode } from "../zstdDecode";

const bunzip = (b: Uint8Array, _p: (f: number) => void, max: number) =>
  bunzip2(b, { maxOutputBytes: max });
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
const zstdHead = Uint8Array.from([...ZSTD_MAGIC, 0x00, 0x58, 0x01, 0x00, 0x00]);

/** normalizeDemo with a stub zstd decoder that throws `code`, then the adapter mapping. */
async function viaDecoder(code: ZstdErrorCode) {
  const err = (await normalizeDemo(zstdHead, {
    bunzip,
    zstd: async () => {
      throw new ZstdDecodeError(code);
    },
  }).catch((e: unknown) => e)) as NormalizeError;
  expect(err).toBeInstanceOf(NormalizeError);
  return { normalize: err.code, adapter: toDemoFileError(err) };
}

describe("decoder codes → normalizer → adapter → category", () => {
  it.each<[ZstdErrorCode, string, string, string]>([
    ["ZSTD_TOO_MANY_FRAMES", "ZSTD_LIMIT_EXCEEDED", "LIMIT_EXCEEDED", "limit"],
    ["ZSTD_WINDOW_TOO_LARGE", "ZSTD_LIMIT_EXCEEDED", "LIMIT_EXCEEDED", "limit"],
    ["ZSTD_DECODE_WORK_EXCEEDED", "ZSTD_LIMIT_EXCEEDED", "LIMIT_EXCEEDED", "limit"],
    ["ZSTD_CHECKSUM_MISMATCH", "CHECKSUM_MISMATCH", "DEMO_CORRUPTED", "corrupted"],
    ["ZSTD_CONTENT_SIZE_MISMATCH", "CONTENT_SIZE_MISMATCH", "DEMO_CORRUPTED", "corrupted"],
    ["OUTPUT_TOO_LARGE", "EXPANSION_RATIO_EXCEEDED", "OUTPUT_TOO_LARGE", "limit"],
    ["DECODE_CANCELLED", "NORMALIZE_CANCELLED", "DECODE_CANCELLED", "cancelled"],
    ["DECOMPRESSION_FAILED", "DECOMPRESSION_FAILED", "DEMO_CORRUPTED", "corrupted"],
    ["UNEXPECTED_INPUT_EOF", "TRUNCATED_DEMO", "DEMO_CORRUPTED", "corrupted"],
    ["ZSTD_RESERVED_BLOCK", "DECOMPRESSION_FAILED", "DEMO_CORRUPTED", "corrupted"],
    ["ZSTD_BLOCK_TOO_LARGE", "DECOMPRESSION_FAILED", "DEMO_CORRUPTED", "corrupted"],
    ["ZSTD_RESERVED_BIT", "DECOMPRESSION_FAILED", "DEMO_CORRUPTED", "corrupted"],
    ["NOT_ZSTD_DATA", "DECOMPRESSION_FAILED", "DEMO_CORRUPTED", "corrupted"],
  ])("%s → %s → %s (%s)", async (decoder, normalize, adapter, category) => {
    const r = await viaDecoder(decoder);
    expect(r.normalize).toBe(normalize);
    expect(r.adapter).toBeInstanceOf(DemoFileError);
    expect(r.adapter.code).toBe(adapter);
    expect(demoErrorCategory(r.adapter.code)).toBe(category);
    expect(r.adapter.detail).toContain(normalize); // technical code kept for diagnostics
    expect(r.adapter.message).toBe(adapter); // nothing but the code
  });

  it("timeout and cancel of the normalizer map to their own categories", async () => {
    const never = () => new Promise<never>(() => undefined);
    const t = (await normalizeDemo(zstdHead, { bunzip, zstd: never, timeoutMs: 5 }).catch(
      (e: unknown) => e,
    )) as NormalizeError;
    expect(toDemoFileError(t).code).toBe("DEMO_TIMEOUT");
    expect(demoErrorCategory("DEMO_TIMEOUT")).toBe("timeout");
    const ac = new AbortController();
    const p = normalizeDemo(zstdHead, { bunzip, zstd: never, signal: ac.signal });
    ac.abort();
    expect(toDemoFileError((await p.catch((e: unknown) => e)) as NormalizeError).code).toBe(
      "DECODE_CANCELLED",
    );
  });

  it("unsupported inputs and non-file codes", () => {
    for (const c of ["NOT_A_CS2_DEMO", "UNSUPPORTED_ARCHIVE", "EMPTY_FILE"])
      expect(demoErrorCategory(c)).toBe("unsupported");
    for (const c of ["FACEIT_OFFER_EXPIRED", "NO_JOB", "STEAM_LOGIN_REQUIRED", "IMPORT_ERROR"])
      expect(demoErrorCategory(c)).toBeNull();
  });
});

describe("real bytes reach the same categories (no stub)", () => {
  const code = (input: Uint8Array) =>
    prepareDemoBytes(input, { bunzip }).then(
      () => "ACCEPTED",
      (e: DemoFileError) => `${e.code} ${e.detail ?? ""}`.trim(),
    );

  it("more than MAX_ZSTD_FRAMES frames → LIMIT_EXCEEDED, never processed further", async () => {
    const one = Uint8Array.from([...ZSTD_MAGIC, 0x00, 0x58, 0x01, 0x00, 0x00]); // 9 B, empty
    const many = new Uint8Array(one.length * (MAX_ZSTD_FRAMES + 1));
    for (let i = 0; i <= MAX_ZSTD_FRAMES; i += 1) many.set(one, i * one.length);
    expect(await code(many)).toBe("LIMIT_EXCEEDED ZSTD_LIMIT_EXCEEDED:ZSTD_TOO_MANY_FRAMES");
  });

  it("declared content size that the blocks do not produce → DEMO_CORRUPTED", async () => {
    // single-segment frame, 1-byte Frame_Content_Size = 5, one raw block of 3 bytes
    const z = Uint8Array.from([...ZSTD_MAGIC, 0x20, 5, (3 << 3) | 1, 0, 0, 1, 2, 3]);
    expect(await code(z)).toBe("DEMO_CORRUPTED CONTENT_SIZE_MISMATCH:ZSTD_CONTENT_SIZE_MISMATCH");
  });

  it("block larger than 128 KiB → DEMO_CORRUPTED", async () => {
    const h = ((128 * 1024 + 1) << 3) | 1; // raw, last
    const z = Uint8Array.from([
      ...ZSTD_MAGIC,
      0x00,
      0x58,
      h & 0xff,
      (h >> 8) & 0xff,
      (h >> 16) & 0xff,
    ]);
    expect(await code(z)).toBe("DEMO_CORRUPTED DECOMPRESSION_FAILED:ZSTD_BLOCK_TOO_LARGE");
  });

  it("window above 128 MiB (zstd's default decoder limit) → LIMIT_EXCEEDED before any allocation", async () => {
    const z = Uint8Array.from([...ZSTD_MAGIC, 0x00, 0x90, 0x01, 0x00, 0x00]); // 256 MiB window
    expect(await code(z)).toBe("LIMIT_EXCEEDED ZSTD_LIMIT_EXCEEDED:ZSTD_WINDOW_TOO_LARGE");
  });

  it("block larger than its window → DEMO_CORRUPTED", async () => {
    const h = (2048 << 3) | 1; // raw 2 KiB block, 1 KiB window
    const z = new Uint8Array(9 + 2048);
    z.set([...ZSTD_MAGIC, 0x00, 0x00, h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff]);
    expect(await code(z)).toBe("DEMO_CORRUPTED DECOMPRESSION_FAILED:ZSTD_BLOCK_TOO_LARGE");
  });

  it("decode work (blocks × window) above budget → LIMIT_EXCEEDED, found by the scan", async () => {
    const n = 2100; // × 128 MiB window > 256 GiB of window copies
    const z = new Uint8Array(6 + n * 3);
    z.set([...ZSTD_MAGIC, 0x00, 0x88]); // 128 MiB window
    z[z.length - 3] = 1;
    expect(await code(z)).toBe("LIMIT_EXCEEDED ZSTD_LIMIT_EXCEEDED:ZSTD_DECODE_WORK_EXCEEDED");
  });

  it("a valid synthetic demo is still accepted", async () => {
    expect(await code(syntheticDemo())).toBe("ACCEPTED");
  });
});
