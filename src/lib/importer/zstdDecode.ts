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
  | "ZSTD_TOO_MANY_FRAMES"
  | "ZSTD_WINDOW_TOO_LARGE"
  | "ZSTD_DECODE_WORK_EXCEEDED"
  | "ZSTD_CHECKSUM_MISMATCH"
  | "ZSTD_CONTENT_SIZE_MISMATCH"
  | "OUTPUT_TOO_LARGE"
  | "DECOMPRESSION_FAILED"
  | "DECODE_CANCELLED"
  | "DECODE_TIMEOUT";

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
  /** First block header (data frames). */
  blocksStart: number;
  /** Output the raw + RLE blocks will produce (exact, known without decoding). */
  minOutput: number;
  /** Window_Size (RFC 8878 §3.1.1.1.2; = Frame_Content_Size for single-segment frames). */
  windowSize: number;
}

const MAGIC = 0xfd2fb528;
const BLOCK_MAX = 128 * 1024;
/** Frames per input; pzstd writes one per few MiB, real CS2 demos need far fewer. */
export const MAX_ZSTD_FRAMES = 65_536;
/** Block headers walked between two cooperative pause points (≈ 0.1–0.2 ms of work). */
export const SCAN_PAUSE_BLOCKS = 16_384;
/** Max possible output of one push to the decoder (NORMALIZER 1.1.1 overflow bound). */
export const PIECE_OUTPUT_BUDGET = 4 * 1024 * 1024;
/**
 * NORMALIZER 1.1.2 — fzstd's streaming decoder shifts its whole window after EVERY block
 * (node_modules/fzstd/lib/index.js: `cpw(this.s.w, 0, blk.length)` = copyWithin over the window),
 * so a block costs O(window), whatever its size. Measured in Node: 50 µs per block with a 2 MiB
 * window, 348 µs with 8 MiB; a physical Edge 159 run of 16 M empty blocks did not finish in 180 s.
 * And the window buffer is allocated from the header alone (up to ~2 GB).
 *  - MAX_ZSTD_WINDOW: 128 MiB = the reference zstd decoder's default limit (ZSTD_WINDOWLOG_LIMIT
 *    _DEFAULT 27); larger windows need `--long` on the reference decoder too.
 *  - MAX_ZSTD_COPY_WORK: Σ blocks × window ≤ 256 GiB (~11 s at the measured 24 GB/s). A 1.5 GB
 *    demo in 128 KiB blocks stays under it up to a 16 MiB window (zstd level 3 uses 2 MiB).
 *  - PIECE_COPY_WORK: a single push to the decoder does at most 4 GiB of window copies
 *    (~0.2 s), so a cancel or Worker termination takes effect quickly even with tiny blocks.
 */
export const MAX_ZSTD_WINDOW = 128 * 1024 * 1024;
export const MAX_ZSTD_COPY_WORK = 256 * 1024 ** 3;
export const PIECE_COPY_WORK = 4 * 1024 ** 3;

const u32 = (b: Uint8Array, o: number) =>
  (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;

interface BlockHeader {
  /** Exclusive end of the block body. */
  end: number;
  type: 0 | 1 | 2;
  size: number;
  last: boolean;
}

function readBlock(input: Uint8Array, p: number): BlockHeader {
  if (p + 3 > input.length) throw new ZstdDecodeError("UNEXPECTED_INPUT_EOF");
  const h = input[p]! | (input[p + 1]! << 8) | (input[p + 2]! << 16);
  const type = (h >> 1) & 3;
  const size = h >>> 3;
  if (type === 3) throw new ZstdDecodeError("ZSTD_RESERVED_BLOCK");
  if (size > BLOCK_MAX) throw new ZstdDecodeError("ZSTD_BLOCK_TOO_LARGE");
  const end = p + 3 + (type === 1 ? 1 : size);
  if (end > input.length) throw new ZstdDecodeError("UNEXPECTED_INPUT_EOF");
  return { end, type: type as 0 | 1 | 2, size, last: (h & 1) === 1 };
}

/**
 * The frame walker as a generator: it yields (a pause point) every SCAN_PAUSE_BLOCKS block
 * headers, so the async scan can check the AbortSignal and give the event loop a task boundary.
 * NORMALIZER 1.1.1: in 1.1 the walk was one synchronous loop (≈9.6 ns per block header, i.e.
 * several seconds for a 1.5 GB input made of tiny blocks) that no cancel could interrupt.
 */
function* walkFrames(input: Uint8Array): Generator<void, ZstdFrame[], void> {
  const frames: ZstdFrame[] = [];
  let p = 0;
  let sincePause = 0;
  let copyWork = 0;
  const need = (n: number) => {
    if (p + n > input.length) throw new ZstdDecodeError("UNEXPECTED_INPUT_EOF");
  };
  while (p < input.length) {
    if (frames.length >= MAX_ZSTD_FRAMES) throw new ZstdDecodeError("ZSTD_TOO_MANY_FRAMES");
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
        blocksStart: p,
        minOutput: 0,
        windowSize: 0,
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
    let windowSize = 0;
    if (!single) {
      need(1);
      const wd = input[p++]!;
      const base = 2 ** (10 + (wd >> 3));
      windowSize = base + (base / 8) * (wd & 7);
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
    if (single) windowSize = contentSize ?? 0;
    if (windowSize > MAX_ZSTD_WINDOW) throw new ZstdDecodeError("ZSTD_WINDOW_TOO_LARGE");
    const blockMax = Math.min(windowSize, BLOCK_MAX);
    const blocksStart = p;
    const blocks = { raw: 0, rle: 0, compressed: 0 };
    let minOutput = 0;
    for (;;) {
      const b = readBlock(input, p);
      p = b.end;
      if (b.size > blockMax) throw new ZstdDecodeError("ZSTD_BLOCK_TOO_LARGE");
      copyWork += windowSize;
      if (copyWork > MAX_ZSTD_COPY_WORK) throw new ZstdDecodeError("ZSTD_DECODE_WORK_EXCEEDED");
      if (b.type === 0) blocks.raw += 1;
      else if (b.type === 1) blocks.rle += 1;
      else blocks.compressed += 1;
      if (b.type !== 2) minOutput += b.size;
      if (++sincePause >= SCAN_PAUSE_BLOCKS) {
        sincePause = 0;
        yield;
      }
      if (b.last) break;
    }
    let checksum: number | null = null;
    if (checksumFlag) {
      need(4);
      checksum = u32(input, p);
      p += 4;
    }
    frames.push({
      start,
      end: p,
      skippable: false,
      checksumFlag,
      checksum,
      contentSize,
      blocks,
      blocksStart,
      minOutput,
      windowSize,
    });
  }
  if (!frames.some((f) => !f.skippable)) throw new ZstdDecodeError("NOT_ZSTD_DATA");
  return frames;
}

/** Walks every frame of `input` (no decoding), synchronously. Throws ZstdDecodeError. */
export function scanZstdFrames(input: Uint8Array): ZstdFrame[] {
  const it = walkFrames(input);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/**
 * Cooperative scan: a task boundary every SCAN_PAUSE_BLOCKS block headers; stops with
 * DECODE_CANCELLED as soon as the signal is aborted. `onPause` is a test/evidence seam.
 */
export async function scanZstdFramesAsync(
  input: Uint8Array,
  opts: { signal?: AbortSignal; onPause?: () => void; deadline?: number } = {},
): Promise<ZstdFrame[]> {
  if (opts.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
  const late = () => opts.deadline !== undefined && performance.now() > opts.deadline;
  const it = walkFrames(input);
  let r = it.next();
  while (!r.done) {
    opts.onPause?.();
    await yieldTask();
    if (opts.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
    if (late()) throw new ZstdDecodeError("DECODE_TIMEOUT");
    r = it.next();
  }
  return r.value;
}

/**
 * Copies decoder output into 1 MiB buffers. NORMALIZER 1.1.1: in 1.1 every emitted block became
 * its own Uint8Array (a private copy), so a frame of millions of tiny or empty blocks created
 * millions of objects (a headless Chromium tab was killed for memory on 16 M empty blocks).
 * Now the number of buffers is output / 1 MiB, whatever the block structure, and fzstd's
 * possibly-shared buffers are still never retained.
 */
class ChunkSink {
  private readonly done: Uint8Array[] = [];
  private cur = new Uint8Array(0);
  private used = 0;
  write(chunk: Uint8Array): void {
    let off = 0;
    while (off < chunk.length) {
      if (this.used === this.cur.length) {
        if (this.cur.length) this.done.push(this.cur);
        this.cur = new Uint8Array(Math.max(1 << 20, Math.min(chunk.length - off, 8 << 20)));
        this.used = 0;
      }
      const n = Math.min(chunk.length - off, this.cur.length - this.used);
      this.cur.set(chunk.subarray(off, off + n), this.used);
      this.used += n;
      off += n;
    }
  }
  finish(): Uint8Array[] {
    if (this.used) this.done.push(this.cur.subarray(0, this.used));
    this.cur = new Uint8Array(0);
    this.used = 0;
    return this.done;
  }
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
  /** Evidence seam: called at every cooperative pause of the frame scan. */
  onScanPause?: () => void;
  /**
   * NORMALIZER 1.1.2 — wall-clock budget enforced BY THE DECODER (inside the Worker in the app),
   * checked at every scan pause and every piece with `performance.now()`. Page timers can be
   * throttled for a long time (physical Edge 159: a 150 ms timeout fired after 37 s); this check
   * does not depend on them. Exceeding it throws DECODE_TIMEOUT.
   */
  budgetMs?: number;
}

export interface ZstdDecodeResult {
  chunks: Uint8Array[];
  integrity: ZstdIntegrity;
  frames: number;
  checksummedFrames: number;
  /** Pieces actually pushed to the decoder (block-aligned; cancellation evidence). */
  slicesDecoded: number;
}

export async function decodeZstd(
  input: Uint8Array,
  options: ZstdDecodeOptions,
): Promise<ZstdDecodeResult> {
  const doYield = options.yieldBetweenSlices !== false;
  const deadline =
    options.budgetMs !== undefined ? performance.now() + options.budgetMs : undefined;
  const checkDeadline = () => {
    if (deadline !== undefined && performance.now() > deadline)
      throw new ZstdDecodeError("DECODE_TIMEOUT");
  };
  const frames = doYield
    ? await scanZstdFramesAsync(input, {
        ...(options.signal ? { signal: options.signal } : {}),
        ...(options.onScanPause ? { onPause: options.onScanPause } : {}),
        ...(deadline !== undefined ? { deadline } : {}),
      })
    : scanZstdFrames(input);
  if (options.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
  checkDeadline();
  const cap = options.maxOutputBytes;
  // Refuse before decoding anything when the frame headers already prove the cap is exceeded:
  // declared content sizes, or the exact output of raw + RLE blocks (an RLE bomb costs 4 input
  // bytes per 128 KiB of output).
  let declared = 0;
  let minimum = 0;
  for (const f of frames) {
    declared += f.contentSize ?? 0;
    minimum += f.minOutput;
  }
  if (declared > cap || minimum > cap) throw new ZstdDecodeError("OUTPUT_TOO_LARGE");

  const SLICE = options.sliceBytes ?? 1 << 20;
  const out = new ChunkSink();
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
      if (total > cap) {
        overflow = true;
        return;
      }
      hash.update(chunk);
      out.write(chunk);
    });
    // Push the frame in pieces that end on block boundaries and whose WORST-CASE output is at
    // most PIECE_OUTPUT_BUDGET (+ one block), so after the cap is crossed the decoder stops at
    // the next piece instead of finishing a whole 1 MiB input slice (which in 1.1 could expand
    // to tens of GB of discarded output).
    let pieceStart = f.start;
    let pieceBound = 0;
    let pieceExact = 0;
    let pieceWork = 0;
    let p = f.blocksStart;
    let sincePause = 0;
    for (;;) {
      const b = readBlock(input, p);
      p = b.end;
      pieceBound += b.type === 2 ? BLOCK_MAX : b.size;
      if (b.type !== 2) pieceExact += b.size;
      pieceWork += f.windowSize;
      const pieceEnd = b.last ? f.end : b.end;
      if (
        b.last ||
        pieceEnd - pieceStart >= SLICE ||
        pieceBound >= PIECE_OUTPUT_BUDGET ||
        pieceWork >= PIECE_COPY_WORK
      ) {
        if (options.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
        checkDeadline();
        if (total + pieceExact > cap) throw new ZstdDecodeError("OUTPUT_TOO_LARGE");
        try {
          dec.push(input.subarray(pieceStart, pieceEnd), b.last);
        } catch {
          throw new ZstdDecodeError("DECOMPRESSION_FAILED");
        }
        slices += 1;
        if (overflow) throw new ZstdDecodeError("OUTPUT_TOO_LARGE");
        options.onProgress?.(pieceEnd / input.length);
        pieceStart = pieceEnd;
        pieceBound = 0;
        pieceExact = 0;
        pieceWork = 0;
        sincePause = 0;
        if (doYield) {
          await yieldTask();
          if (options.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
        }
      } else if (++sincePause >= SCAN_PAUSE_BLOCKS && doYield) {
        // Many tiny blocks inside one piece: still give the event loop a turn.
        sincePause = 0;
        await yieldTask();
        if (options.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
      }
      if (b.last) break;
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
    chunks: out.finish(),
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
