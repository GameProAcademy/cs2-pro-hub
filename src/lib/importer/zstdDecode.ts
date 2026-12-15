/**
 * NORMALIZER 1.1 — Zstandard decoding with integrity checks and real cancellation.
 *
 * fzstd 0.1.1 decodes frames but skips the optional content checksum
 * (node_modules/fzstd/lib/index.js: `bt = st.b + (st.c * 4)`), and its synchronous `push`
 * blocks the thread. This module adds, around the same decoder:
 *
 *  1. a frame walker (RFC 8878 §3.1) that splits the input into frames WITHOUT decoding: frame
 *     header, block headers (raw / RLE / compressed sizes are explicit), skippable frames, the
 *     optional 4-byte checksum. A walk that runs past the end is a truncated download;
 *  2. per-frame decoding with XXH64 of the output; when the frame has the checksum flag, the low
 *     32 bits must equal the stored value, else ZSTD_CHECKSUM_MISMATCH;
 *  3. the Frame_Content_Size check when the header declares it (catches size-changing damage
 *     even in frames without a checksum);
 *  4. cooperative cancellation: input is pushed in 1 MiB slices; between slices the async path
 *     yields a task boundary and stops at once when the signal is aborted (no further slice is
 *     decoded). In the app the whole decode runs in a Worker that is terminated on abort
 *     (zstd.worker.ts + decompressZstd in zstdWorker.ts); the Worker yields too, because
 *     Chromium only stops a terminated Worker between tasks.
 *
 * Frames WITHOUT a checksum cannot prove their content; the result says so explicitly
 * (`integrity: "UNVERIFIED"`) instead of pretending. The Server Parser remains the authority.
 */
import { Decompress } from "fzstd";

import { Xxh64 } from "./xxh64";
import { yieldTask } from "./yieldTask";

export type ZstdErrorCode =
  | "NOT_ZSTD_DATA"
  | "UNEXPECTED_INPUT_EOF"
  | "ZSTD_RESERVED_BIT"
  | "ZSTD_RESERVED_BLOCK"
  | "ZSTD_BLOCK_TOO_LARGE"
  | "ZSTD_CHECKSUM_MISMATCH"
  | "ZSTD_CONTENT_SIZE_MISMATCH"
  | "OUTPUT_TOO_LARGE"
  | "DECOMPRESSION_FAILED"
  | "DECODE_CANCELLED";

export class ZstdDecodeError extends Error {
  constructor(readonly code: ZstdErrorCode) {
    super(code);
    this.name = "ZstdDecodeError";
  }
}

export interface ZstdFrame {
  start: number;
  /** Exclusive; includes the checksum when present. */
  end: number;
  skippable: boolean;
  checksumFlag: boolean;
  /** Stored low 32 bits of XXH64, or null. */
  checksum: number | null;
  /** Frame_Content_Size when declared, else null. */
  contentSize: number | null;
  blocks: { raw: number; rle: number; compressed: number };
}

const MAGIC = 0xfd2fb528;
const BLOCK_MAX = 128 * 1024;

const u32 = (b: Uint8Array, o: number) =>
  (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;

/** Walks every frame of `input` (no decoding). Throws ZstdDecodeError. */
export function scanZstdFrames(input: Uint8Array): ZstdFrame[] {
  const frames: ZstdFrame[] = [];
  let p = 0;
  const need = (n: number) => {
    if (p + n > input.length) throw new ZstdDecodeError("UNEXPECTED_INPUT_EOF");
  };
  while (p < input.length) {
    const start = p;
    need(4);
    const magic = u32(input, p);
    p += 4;
    if ((magic & 0xfffffff0) >>> 0 === 0x184d2a50) {
      need(4);
      const size = u32(input, p);
      p += 4;
      need(size);
      p += size;
      frames.push({
        start,
        end: p,
        skippable: true,
        checksumFlag: false,
        checksum: null,
        contentSize: null,
        blocks: { raw: 0, rle: 0, compressed: 0 },
      });
      continue;
    }
    if (magic !== MAGIC) {
      if (frames.length === 0) throw new ZstdDecodeError("NOT_ZSTD_DATA");
      throw new ZstdDecodeError("DECOMPRESSION_FAILED"); // garbage after a valid frame
    }
    need(1);
    const fhd = input[p++]!;
    if (fhd & 0x08) throw new ZstdDecodeError("ZSTD_RESERVED_BIT");
    const fcsFlag = fhd >> 6;
    const single = (fhd >> 5) & 1;
    const checksumFlag = ((fhd >> 2) & 1) === 1;
    const dictBytes = [0, 1, 2, 4][fhd & 3]!;
    if (!single) {
      need(1);
      p += 1; // window descriptor
    }
    need(dictBytes);
    p += dictBytes;
    const fcsBytes = fcsFlag === 0 ? single : 1 << fcsFlag;
    need(fcsBytes);
    let contentSize: number | null = null;
    if (fcsBytes) {
      let v = 0;
      for (let i = fcsBytes - 1; i >= 0; i -= 1) v = v * 256 + input[p + i]!;
      contentSize = fcsBytes === 2 ? v + 256 : v;
    }
    p += fcsBytes;
    const blocks = { raw: 0, rle: 0, compressed: 0 };
    for (;;) {
      need(3);
      const h = input[p]! | (input[p + 1]! << 8) | (input[p + 2]! << 16);
      p += 3;
      const last = h & 1;
      const type = (h >> 1) & 3;
      const size = h >>> 3;
      if (type === 3) throw new ZstdDecodeError("ZSTD_RESERVED_BLOCK");
      if (size > BLOCK_MAX) throw new ZstdDecodeError("ZSTD_BLOCK_TOO_LARGE");
      const body = type === 1 ? 1 : size;
      need(body);
      p += body;
      if (type === 0) blocks.raw += 1;
      else if (type === 1) blocks.rle += 1;
      else blocks.compressed += 1;
      if (last) break;
    }
    let checksum: number | null = null;
    if (checksumFlag) {
      need(4);
      checksum = u32(input, p);
      p += 4;
    }
    frames.push({ start, end: p, skippable: false, checksumFlag, checksum, contentSize, blocks });
  }
  if (!frames.some((f) => !f.skippable)) throw new ZstdDecodeError("NOT_ZSTD_DATA");
  return frames;
}

export type ZstdIntegrity = "CHECKSUM_VERIFIED" | "PARTIALLY_VERIFIED" | "UNVERIFIED";

export interface ZstdDecodeOptions {
  maxOutputBytes: number;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
  /**
   * Yield a task boundary between 1 MiB input slices. Default true, ALSO inside the Worker:
   * Chromium only stops a terminated Worker between tasks (see yieldTask.ts).
   */
  yieldBetweenSlices?: boolean;
  sliceBytes?: number;
}

export interface ZstdDecodeResult {
  chunks: Uint8Array[];
  integrity: ZstdIntegrity;
  frames: number;
  checksummedFrames: number;
  /** Input slices actually pushed to the decoder (cancellation evidence). */
  slicesDecoded: number;
}

export async function decodeZstd(
  input: Uint8Array,
  options: ZstdDecodeOptions,
): Promise<ZstdDecodeResult> {
  const frames = scanZstdFrames(input);
  const SLICE = options.sliceBytes ?? 1 << 20;
  const doYield = options.yieldBetweenSlices !== false;
  const chunks: Uint8Array[] = [];
  let total = 0;
  let slices = 0;
  let checksummed = 0;
  let data = 0;
  for (const f of frames) {
    if (f.skippable) continue;
    data += 1;
    const hash = new Xxh64();
    let frameOut = 0;
    let overflow = false;
    const dec = new Decompress((chunk) => {
      if (overflow) return;
      total += chunk.length;
      frameOut += chunk.length;
      if (total > options.maxOutputBytes) {
        overflow = true;
        return;
      }
      // fzstd may hand out views of its working buffer: keep a private copy.
      const own = chunk.slice();
      hash.update(own);
      chunks.push(own);
    });
    for (let off = f.start; off < f.end; off += SLICE) {
      if (options.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
      const end = Math.min(off + SLICE, f.end);
      try {
        dec.push(input.subarray(off, end), end === f.end);
      } catch {
        throw new ZstdDecodeError("DECOMPRESSION_FAILED");
      }
      slices += 1;
      if (overflow) throw new ZstdDecodeError("OUTPUT_TOO_LARGE");
      options.onProgress?.(end / input.length);
      if (doYield) {
        await yieldTask();
        if (options.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
      }
    }
    if (f.contentSize !== null && f.contentSize !== frameOut)
      throw new ZstdDecodeError("ZSTD_CONTENT_SIZE_MISMATCH");
    if (f.checksumFlag) {
      if (hash.low32() !== f.checksum) throw new ZstdDecodeError("ZSTD_CHECKSUM_MISMATCH");
      checksummed += 1;
    }
  }
  if (!total) throw new ZstdDecodeError("DECOMPRESSION_FAILED");
  return {
    chunks,
    integrity:
      checksummed === data
        ? "CHECKSUM_VERIFIED"
        : checksummed
          ? "PARTIALLY_VERIFIED"
          : "UNVERIFIED",
    frames: data,
    checksummedFrames: checksummed,
    slicesDecoded: slices,
  };
}
