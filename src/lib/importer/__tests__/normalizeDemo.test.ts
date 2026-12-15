/**
 * HYBRID PARSER INTEGRATION 1.0 — Phase 1 (normalizer) + Phase 2 (SIMULATED platform homologation).
 * Every fixture here is SIMULATED (src/test-fixtures/simulated/): synthetic CS2-shaped
 * bytes wrapped in the real container formats. No real or private demo is used.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { bunzip2 } from "@/lib/steam/autoimport/bunzip2";
import { syntheticDemo } from "@/test-fixtures/syntheticDemo";

import { prepareDemoBytes } from "../demoFile";
import { scanZstdFrames } from "../zstdDecode";
import {
  detectFormat,
  MAX_EXPANSION_RATIO,
  normalizeDemo,
  NormalizeError,
  NORMALIZER_VERSION,
} from "../normalizeDemo";

const DIR = new URL("../../../test-fixtures/simulated/", import.meta.url);
const FX = JSON.parse(readFileSync(new URL("manifest.json", DIR), "utf8")) as {
  size: number;
  sha256: string;
  positive: Record<string, string>;
  negative: Record<string, [string, string]>;
  known_gaps: Record<string, string>;
  mixed: Record<string, string>;
  mixed_sha256: string;
  mixed_size: number;
};
/** Reads a SIMULATED case file named in the manifest. */
const bytes = (file: string) => new Uint8Array(readFileSync(new URL(file, DIR)));
const bunzip = (b: Uint8Array, _p: (f: number) => void, max: number) =>
  bunzip2(b, { maxOutputBytes: max });
const join = (chunks: Uint8Array[]) => Buffer.concat(chunks.map((c) => Buffer.from(c)));

describe("Universal Demo Normalizer — SIMULATED fixtures", () => {
  it("the TS and Python synthetic generators agree byte-for-byte", async () => {
    const out = await normalizeDemo(syntheticDemo(FX.size), { bunzip });
    expect(out.sha256).toBe(FX.sha256);
  });

  it.each([
    ["gamersclub_dem", "dem"],
    ["steam_bz2", "bzip2"],
    ["faceit_zst", "zstd"],
    ["gzip", "gzip"],
    ["steam_bz2_multistream", "bzip2"],
    ["faceit_zst_multiframe", "zstd"],
    ["faceit_zst_checksum", "zstd"],
    ["faceit_zst_checksum_multiframe", "zstd"],
    ["faceit_zst_partial_checksum", "zstd"],
    ["faceit_zst_no_content_size", "zstd"],
    ["faceit_zst_skippable_prefix", "zstd"],
  ])("%s → same normalized demo and SHA-256 (%s)", async (key, format) => {
    const input = bytes(FX.positive[key]!);
    const out = await normalizeDemo(input, { bunzip });
    expect(out.sourceFormat).toBe(format);
    expect(out.sha256).toBe(FX.sha256);
    expect(out.normalizedBytes).toBe(FX.size);
    expect(out.compressedBytes).toBe(input.length);
    expect(out.normalizerVersion).toBe(NORMALIZER_VERSION);
    expect(NORMALIZER_VERSION).toBe("1.1.1");
    expect(out.validation).toEqual({
      header: "PBDEMS2",
      fileInfoOffset: FX.size - 18,
      spawnGroupsOffset: FX.size - 23,
      trailerPresent: true,
    });
    expect(join(out.chunks)).toEqual(Buffer.from(syntheticDemo(FX.size)));
  });

  it.each(Object.entries(FX.negative))(
    "refuses %s with a typed error",
    async (_key, [file, codes]) => {
      const err = await normalizeDemo(bytes(file), { bunzip }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(NormalizeError);
      expect(codes.split("|")).toContain((err as NormalizeError).code);
      // Structured, never carries the payload.
      expect((err as NormalizeError).message).toBe((err as NormalizeError).code);
    },
  );

  it.each([
    ["gamersclub_dem", "NONE"],
    ["steam_bz2", "CRC_VERIFIED"],
    ["gzip", "TRAILER_VERIFIED"],
    ["faceit_zst", "UNVERIFIED"],
    ["faceit_zst_multiframe", "UNVERIFIED"],
    ["faceit_zst_checksum", "CHECKSUM_VERIFIED"],
    ["faceit_zst_checksum_multiframe", "CHECKSUM_VERIFIED"],
    ["faceit_zst_partial_checksum", "PARTIALLY_VERIFIED"],
    ["faceit_zst_skippable_prefix", "CHECKSUM_VERIFIED"],
  ])("%s reports container integrity %s", async (key, integrity) => {
    const out = await normalizeDemo(bytes(FX.positive[key]!), { bunzip });
    expect(out.containerIntegrity).toBe(integrity);
  });

  it("zstd frame with raw, RLE and compressed blocks + checksum decodes exactly", async () => {
    const z = bytes(FX.mixed["zst_checksum"]!);
    const frames = scanZstdFrames(z);
    const blocks = frames.reduce(
      (t, f) => ({
        raw: t.raw + f.blocks.raw,
        rle: t.rle + f.blocks.rle,
        compressed: t.compressed + f.blocks.compressed,
      }),
      { raw: 0, rle: 0, compressed: 0 },
    );
    expect(blocks.raw).toBeGreaterThan(0);
    expect(blocks.rle).toBeGreaterThan(0);
    expect(blocks.compressed).toBeGreaterThan(0);
    const out = await normalizeDemo(z, { bunzip });
    expect(out.sha256).toBe(FX.mixed_sha256);
    expect(out.normalizedBytes).toBe(FX.mixed_size);
    expect(out.containerIntegrity).toBe("CHECKSUM_VERIFIED");
  });

  it("a corrupted zstd frame WITHOUT checksum is never silent: flagged UNVERIFIED", async () => {
    const out = await normalizeDemo(bytes(FX.known_gaps["zst_corrupt_payload_undetected"]!), {
      bunzip,
    });
    // RFC 8878 makes the checksum optional: the container cannot prove these bytes.
    expect(out.sha256).not.toBe(FX.sha256);
    expect(out.containerIntegrity).toBe("UNVERIFIED");
  });

  it("distinguishes the absolute size cap from the expansion-ratio cap", async () => {
    const z = bytes(FX.positive["faceit_zst"]!);
    await expect(normalizeDemo(z, { bunzip, maxOutputBytes: 10_000 })).rejects.toMatchObject({
      code: "OUTPUT_TOO_LARGE",
    });
    await expect(normalizeDemo(z, { bunzip, maxExpansionRatio: 1 })).rejects.toMatchObject({
      code: "EXPANSION_RATIO_EXCEEDED",
      stage: "decompress",
      format: "zstd",
    });
    await expect(
      normalizeDemo(bytes(FX.positive["steam_bz2"]!), { bunzip, maxCompressedBytes: 100 }),
    ).rejects.toMatchObject({ code: "INPUT_TOO_LARGE", stage: "detect" });
  });

  it("passes the streaming cap to the injected bzip2 decoder (bomb stops while decoding)", async () => {
    const seen: number[] = [];
    const bomb = bytes(FX.negative["bz2_bomb"]![0]);
    await expect(
      normalizeDemo(bomb, {
        bunzip: (b, p, max) => {
          seen.push(max);
          return bunzip(b, p, max);
        },
      }),
    ).rejects.toMatchObject({ code: "EXPANSION_RATIO_EXCEEDED" });
    expect(seen).toEqual([bomb.length * MAX_EXPANSION_RATIO]);
  });

  it("times out and cancels with typed errors", async () => {
    const never = () => new Promise<Uint8Array[]>(() => undefined);
    const bz = bytes(FX.positive["steam_bz2"]!);
    await expect(normalizeDemo(bz, { bunzip: never, timeoutMs: 20 })).rejects.toMatchObject({
      code: "NORMALIZE_TIMEOUT",
    });
    const ac = new AbortController();
    const p = normalizeDemo(bz, { bunzip: never, signal: ac.signal, timeoutMs: 10_000 });
    ac.abort();
    await expect(p).rejects.toMatchObject({ code: "NORMALIZE_CANCELLED" });
    await expect(normalizeDemo(bz, { bunzip, signal: ac.signal })).rejects.toMatchObject({
      code: "NORMALIZE_CANCELLED",
      stage: "detect",
    });
  });

  it("accepts a demo written without its trailer offsets, and flags it", async () => {
    const d = syntheticDemo(FX.size);
    d.fill(0, 8, 16);
    const out = await normalizeDemo(d, { bunzip });
    expect(out.validation.trailerPresent).toBe(false);
  });

  it("hash:false skips SHA-256 (callers that hash anyway)", async () => {
    const out = await normalizeDemo(syntheticDemo(FX.size), { bunzip, hash: false });
    expect(out.sha256).toBeNull();
  });

  it("detects formats from bytes only", () => {
    expect(detectFormat(new Uint8Array())).toBe("empty");
    expect(detectFormat(bytes(FX.positive["steam_bz2"]!))).toBe("bzip2");
    expect(detectFormat(bytes(FX.positive["faceit_zst"]!))).toBe("zstd");
    expect(detectFormat(bytes(FX.positive["gzip"]!))).toBe("gzip");
    expect(detectFormat(new TextEncoder().encode("  [1,2]"))).toBe("html");
  });

  it("the adapter wrapper keeps its legacy codes", async () => {
    const legacy = async (key: string) =>
      prepareDemoBytes(bytes(FX.negative[key]![0]), { bunzip }).catch(
        (e: { code: string }) => e.code,
      );
    expect(await legacy("html_login")).toBe("NOT_A_CS2_DEMO");
    expect(await legacy("rar")).toBe("UNSUPPORTED_ARCHIVE");
    expect(await legacy("zst_bomb")).toBe("OUTPUT_TOO_LARGE");
    expect(await legacy("empty")).toBe("EMPTY_FILE");
    // 1.1.1: a truncated demo is reported as corrupted, no longer as "not a CS2 demo".
    expect(await legacy("dem_truncated")).toBe("DEMO_CORRUPTED");
    expect(await legacy("zst_checksum_wrong")).toBe("DEMO_CORRUPTED");
  });
});
