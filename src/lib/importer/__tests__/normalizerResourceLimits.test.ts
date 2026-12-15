/**
 * NORMALIZER 1.1.1 — the zstd frame scan is cancellable, and a decompression bomb cannot make the
 * decoder produce output beyond the cap + one bounded piece. Inputs are SIMULATED (synthetic
 * frames built here, or the SIMULATED fixtures).
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { bunzip2 } from "@/lib/steam/autoimport/bunzip2";

/** Counts every byte the real fzstd decoder emits, including bytes discarded after overflow. */
const emitted = { bytes: 0, decoders: 0 };
vi.mock("fzstd", async (orig) => {
  const m = (await orig()) as typeof import("fzstd");
  class Counting extends m.Decompress {
    constructor(cb: (d: Uint8Array, f?: boolean) => unknown) {
      emitted.decoders += 1;
      super((d, f) => {
        emitted.bytes += d.length;
        return cb(d, f);
      });
    }
  }
  return { ...m, Decompress: Counting };
});

const { normalizeDemo } = await import("../normalizeDemo");
const {
  decodeZstd,
  PIECE_OUTPUT_BUDGET,
  PIECE_COPY_WORK,
  scanZstdFrames,
  scanZstdFramesAsync,
  MAX_ZSTD_FRAMES,
} = await import("../zstdDecode");

const DIR = new URL("../../../test-fixtures/simulated/", import.meta.url);
const FX = JSON.parse(readFileSync(new URL("manifest.json", DIR), "utf8")) as {
  positive: Record<string, string>;
  negative: Record<string, [string, string]>;
};
const file = (name: string) => new Uint8Array(readFileSync(new URL(name, DIR)));
const bunzip = (b: Uint8Array, _p: (f: number) => void, max: number) =>
  bunzip2(b, { maxOutputBytes: max });
const BLOCK_MAX = 128 * 1024;

/**
 * One frame of `n` blocks: type 0 = raw (`size` body bytes), 1 = RLE (1 body byte).
 * `wd` = window descriptor: 0x58 = 2 MiB, 0x00 = 1 KiB (1.1.2: many-block frames use a small
 * window, or the decode-work limit rejects them, as it should).
 */
function frame(n: number, type: 0 | 1, size: number, wd = 0x58): Uint8Array {
  const body = type === 1 ? 1 : size;
  const out = new Uint8Array(6 + n * (3 + body));
  out.set([0x28, 0xb5, 0x2f, 0xfd, 0x00, wd]);
  let o = 6;
  for (let i = 0; i < n; i += 1) {
    const h = (size << 3) | (type << 1) | (i === n - 1 ? 1 : 0);
    out[o] = h & 0xff;
    out[o + 1] = (h >> 8) & 0xff;
    out[o + 2] = (h >> 16) & 0xff;
    o += 3 + body;
  }
  return out;
}

/** `demo` in 1 KiB raw blocks + `empty` empty raw blocks, 1 KiB window (cheap per block). */
function manyBlocks(demo: Uint8Array, empty: number): Uint8Array {
  const parts = Math.ceil(demo.length / 1024);
  const z = new Uint8Array(6 + parts * 3 + demo.length + empty * 3);
  z.set([0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x00]);
  let o = 6;
  for (let i = 0; i < parts; i += 1) {
    const chunk = demo.subarray(i * 1024, (i + 1) * 1024);
    const h = chunk.length << 3;
    z.set([h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], o);
    z.set(chunk, o + 3);
    o += 3 + chunk.length;
  }
  z[z.length - 3] = 1; // last of the empty raw blocks
  return z;
}

beforeEach(() => {
  emitted.bytes = 0;
  emitted.decoders = 0;
});

describe("zstd frame scan is cooperative and cancellable", () => {
  const MANY = 4_000_000; // empty raw blocks: 12 MB of block headers, 244 scan pauses

  it("cancel during the scan stops it at the next pause and never starts the decoder", async () => {
    const ac = new AbortController();
    let pauses = 0;
    let progress = 0;
    const p = decodeZstd(frame(MANY, 0, 0, 0x00), {
      maxOutputBytes: 1e9,
      signal: ac.signal,
      onProgress: () => (progress += 1),
      onScanPause: () => {
        pauses += 1;
        if (pauses === 3) ac.abort();
      },
    });
    await expect(p).rejects.toMatchObject({ code: "DECODE_CANCELLED" });
    expect(pauses).toBe(3); // of ~244: the walk stopped right away
    expect(progress).toBe(0);
    expect(emitted.decoders).toBe(0); // decode never started
  });

  it("normalizeDemo timeout during the scan rejects and no decode follows", async () => {
    const big = frame(MANY, 0, 0, 0x00);
    await expect(normalizeDemo(big, { bunzip, timeoutMs: 1 })).rejects.toMatchObject({
      code: "NORMALIZE_TIMEOUT",
    });
    await new Promise((r) => setTimeout(r, 1000)); // longer than a full uninterrupted scan
    expect(emitted.decoders).toBe(0);
  });

  it("the event loop runs during a long scan", async () => {
    let ticks = 0;
    const iv = setInterval(() => (ticks += 1), 0);
    let pauses = 0;
    let ticksAtLastPause = 0;
    await scanZstdFramesAsync(frame(MANY, 0, 0, 0x00), {
      onPause: () => {
        pauses += 1;
        ticksAtLastPause = ticks;
      },
    });
    clearInterval(iv);
    expect(pauses).toBeGreaterThan(200);
    expect(ticksAtLastPause).toBeGreaterThan(0);
  });

  it("the async scan returns exactly what the sync scan returns (RFC 8878 rules unchanged)", async () => {
    for (const key of [
      "faceit_zst",
      "faceit_zst_checksum",
      "faceit_zst_checksum_multiframe",
      "faceit_zst_partial_checksum",
      "faceit_zst_skippable_prefix",
    ]) {
      const z = file(FX.positive[key]!);
      expect(await scanZstdFramesAsync(z)).toEqual(scanZstdFrames(z));
    }
  });

  it("refuses more than MAX_ZSTD_FRAMES frames (bounded scan memory)", () => {
    const one = frame(1, 0, 0); // 9 bytes
    const many = new Uint8Array(one.length * (MAX_ZSTD_FRAMES + 1));
    for (let i = 0; i <= MAX_ZSTD_FRAMES; i += 1) many.set(one, i * one.length);
    expect(() => scanZstdFrames(many)).toThrow(
      expect.objectContaining({ code: "ZSTD_TOO_MANY_FRAMES" }),
    );
  });

  it("1.1.2: the same 4 M empty blocks with a 2 MiB window exceed the decode-work budget", async () => {
    const ac = new AbortController();
    await expect(
      decodeZstd(frame(MANY, 0, 0, 0x58), { maxOutputBytes: 1e9, signal: ac.signal }),
    ).rejects.toMatchObject({ code: "ZSTD_DECODE_WORK_EXCEEDED" });
    expect(emitted.decoders).toBe(0); // refused by the scan, nothing decoded
  });
});

describe("zstd expansion bound", () => {
  it("RLE bomb: refused from the block headers, the decoder emits nothing", async () => {
    const z = frame(20_000, 1, BLOCK_MAX); // 80 kB → 2.62 GB
    await expect(decodeZstd(z, { maxOutputBytes: z.length * 16 })).rejects.toMatchObject({
      code: "OUTPUT_TOO_LARGE",
    });
    expect(emitted.bytes).toBe(0);
  });

  it("declared Frame_Content_Size above the cap: refused before decoding", async () => {
    const z = file(FX.negative["zst_compressed_bomb_fcs"]![0]);
    await expect(normalizeDemo(z, { bunzip })).rejects.toMatchObject({
      code: "EXPANSION_RATIO_EXCEEDED",
    });
    expect(emitted.bytes).toBe(0);
  });

  it("compressed-block bomb without declared size: output stops within one bounded piece", async () => {
    const z = file(FX.negative["zst_compressed_bomb_no_fcs"]![0]); // 64 MiB of output
    const cap = z.length * 16;
    await expect(normalizeDemo(z, { bunzip })).rejects.toMatchObject({
      code: "EXPANSION_RATIO_EXCEEDED",
    });
    expect(emitted.bytes).toBeGreaterThan(cap); // the cap really was crossed while decoding
    expect(emitted.bytes - cap).toBeLessThanOrEqual(PIECE_OUTPUT_BUDGET + BLOCK_MAX);
    expect(emitted.bytes).toBeLessThan((64 * 1024 * 1024) / 4); // far from the 64 MiB payload
  });

  it("millions of tiny blocks: output buffers stay ~output/1 MiB (no per-block objects)", async () => {
    const demo = new Uint8Array(96 * 1024);
    demo.set([0x50, 0x42, 0x44, 0x45, 0x4d, 0x53, 0x32, 0x00]);
    const empty = 2_000_000;
    const z = manyBlocks(demo, empty);
    const out = await decodeZstd(z, { maxOutputBytes: 1e9 });
    expect(out.chunks.reduce((n, c) => n + c.length, 0)).toBe(demo.length);
    expect(out.chunks.length).toBe(1); // 1.1 returned 2 000 001 arrays here
  });

  it("1.1.2: one push never does more than PIECE_COPY_WORK of window copies", async () => {
    // 600 one-byte raw blocks, 16 MiB window: 4 GiB / 16 MiB = 256 blocks per push → 3 pushes
    const n = 600;
    const z = new Uint8Array(6 + n * 4);
    z.set([0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x70]);
    for (let i = 0; i < n; i += 1) {
      const h = (1 << 3) | (i === n - 1 ? 1 : 0);
      z.set([h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff, i & 0xff], 6 + i * 4);
    }
    const out = await decodeZstd(z, { maxOutputBytes: 1e6 });
    expect(out.chunks.reduce((s2, c) => s2 + c.length, 0)).toBe(n);
    expect(out.slicesDecoded).toBe(Math.ceil(n / (PIECE_COPY_WORK / (16 * 1024 * 1024))));
  });

  it("valid demos still decode with checksum and declared size checks", async () => {
    for (const key of ["faceit_zst_checksum", "faceit_zst_checksum_multiframe", "faceit_zst"]) {
      const out = await normalizeDemo(file(FX.positive[key]!), { bunzip });
      expect(out.sourceFormat).toBe("zstd");
    }
    await expect(
      normalizeDemo(file(FX.negative["zst_checksum_wrong"]![0]), { bunzip }),
    ).rejects.toMatchObject({ code: "CHECKSUM_MISMATCH" });
  });
});
