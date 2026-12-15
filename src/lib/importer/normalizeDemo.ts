/**
 * HYBRID PARSER INTEGRATION 1.0 — UNIVERSAL DEMO NORMALIZER.
 *
 * One entry point that turns whatever a platform hands us (Gamers Club `.dem`, Steam `.dem.bz2`,
 * FACEIT `.dem.zst`, or `.dem.gz`) into a validated CS2 demo, before the EXISTING upload flow
 * (`submitDemo` → SHA-256 → createDemoUpload → bucket → enqueueDemoJob) and before any browser engine.
 *
 * Rules (docs/hybrid-parser/UNIVERSAL_DEMO_NORMALIZER.md):
 *  - the format is decided from the bytes only (magic numbers), never from the URL, MIME or file name;
 *  - ZIP, RAR and 7z are refused explicitly (never opened, never guessed);
 *  - an HTML / JSON / text body (login page, 404, CDN error) is refused with its own code;
 *  - no decoder is duplicated: bzip2 = `steam/autoimport/bunzip2` (injected, worker-backed in the app),
 *    zstd = `fzstd` via `unzstd`, gzip = `DecompressionStream` via `gunzip`, all from `demoFile.ts`;
 *  - bombs are stopped WHILE decoding: the output cap passed to every decoder is
 *    min(maxOutputBytes, compressedBytes × maxExpansionRatio);
 *  - the result must start with `PBDEMS2\0`, be at least MIN_DEMO_SIZE_BYTES, and its header
 *    file-info offset must not point past the end (a provably truncated download);
 *  - SHA-256 is incremental (no second full copy). It is an idempotency key only: integrity is still
 *    proved server-side by re-hashing the stored object.
 *
 * Nothing here talks to the network or the database.
 */
import { MAX_DEMO_SIZE_BYTES, MIN_DEMO_SIZE_BYTES } from "@/config/pipeline";
import { Sha256 } from "@/lib/pipeline/sha256";
import { isCs2DemoHeader } from "@/lib/steam/autoimport/bunzip2";

import { DemoFileError, gunzip } from "./demoFile";
import type { ZstdIntegrity } from "./zstdDecode";
import { decompressZstd } from "./zstdWorker";

/**
 * Version of the code that actually runs (returned in every result; not persisted anywhere).
 * 1.0.0 #642 · 1.1.0 #644 (published) · 1.1.1 = PR #646 review commits (never released) ·
 * 1.1.2 = PR #646 final: 1.1.1 + error categories, Worker "started", zstd window/work limits.
 */
export const NORMALIZER_VERSION = "1.1.2";

/**
 * Compressed inputs above this are refused before decoding. Real CS2 demos barely compress, so a
 * valid compressed demo is never larger than the largest accepted `.dem`.
 */
export const MAX_COMPRESSED_BYTES = MAX_DEMO_SIZE_BYTES;
/**
 * Measured on the public demoparser2 test demo (60.6 MB): bzip2 -9 1.29×, zstd -3 1.25×,
 * zstd -19 1.44×, gzip -9 1.24× (docs/hybrid-parser/UNIVERSAL_DEMO_NORMALIZER.md). 16× leaves an
 * order of magnitude of headroom and still stops zero-filled bombs after a few MiB of output.
 */
export const MAX_EXPANSION_RATIO = 16;
export const NORMALIZE_TIMEOUT_MS = 180_000;

export type SourceFormat = "dem" | "bzip2" | "zstd" | "gzip";
export type DetectedFormat = SourceFormat | "zip" | "rar" | "7z" | "html" | "empty" | "unknown";

export type NormalizeErrorCode =
  | "EMPTY_FILE"
  | "UNSUPPORTED_ARCHIVE"
  | "HTML_RESPONSE"
  | "NOT_A_CS2_DEMO"
  | "INPUT_TOO_LARGE"
  | "OUTPUT_TOO_LARGE"
  | "EXPANSION_RATIO_EXCEEDED"
  | "DEMO_TOO_SMALL"
  | "TRUNCATED_DEMO"
  | "CRC_MISMATCH"
  | "CHECKSUM_MISMATCH"
  | "CONTENT_SIZE_MISMATCH"
  | "DECOMPRESSION_FAILED"
  | "NORMALIZE_TIMEOUT"
  | "NORMALIZE_CANCELLED"
  /** zstd structure beyond a safety limit: frames, window size or decode work (detail says which). */
  | "ZSTD_LIMIT_EXCEEDED";

export type NormalizeStage = "detect" | "decompress" | "validate" | "hash";

export class NormalizeError extends Error {
  constructor(
    readonly code: NormalizeErrorCode,
    readonly stage: NormalizeStage,
    readonly format: DetectedFormat,
    /** Decoder code when the decoder raised one (e.g. bzip2 UNEXPECTED_INPUT_EOF). Never user data. */
    readonly detail?: string,
  ) {
    super(code);
    this.name = "NormalizeError";
  }
}

export interface NormalizeOptions {
  /** bzip2 decoder (worker-backed `decompressReplay` in the app, `bunzip2` in tests). */
  bunzip: (
    bytes: Uint8Array,
    onProgress: (fraction: number) => void,
    maxOutputBytes: number,
    signal?: AbortSignal,
    budgetMs?: number,
  ) => Promise<Uint8Array[]>;
  /** zstd decoder; default: Worker-backed `decompressZstd` (cooperative in-thread fallback). */
  zstd?: (
    bytes: Uint8Array,
    call: {
      maxOutputBytes: number;
      signal: AbortSignal;
      onProgress?: (fraction: number) => void;
      budgetMs?: number;
    },
  ) => Promise<{ chunks: Uint8Array[]; integrity: ZstdIntegrity }>;
  onProgress?: (fraction: number) => void;
  maxCompressedBytes?: number;
  maxOutputBytes?: number;
  minOutputBytes?: number;
  maxExpansionRatio?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Skip SHA-256 when the caller hashes anyway (submitDemo does). Default: hash. */
  hash?: boolean;
  now?: () => number;
}

export interface NormalizedDemo {
  chunks: Uint8Array[];
  sourceFormat: SourceFormat;
  compressedBytes: number;
  normalizedBytes: number;
  /** Lower-case hex of the normalized `.dem`; null when `hash: false`. */
  sha256: string | null;
  normalizerVersion: string;
  durationMs: number;
  /**
   * What the container itself proved about the bytes: bzip2 block + stream CRC; gzip trailer
   * (CRC-32/ISIZE, checked by the platform); zstd XXH64 per frame when the frame carries it.
   * "UNVERIFIED" = zstd frames without a checksum: accepted, but not proven by the container.
   */
  containerIntegrity: "NONE" | "CRC_VERIFIED" | "TRAILER_VERIFIED" | ZstdIntegrity;
  validation: {
    header: "PBDEMS2";
    fileInfoOffset: number;
    spawnGroupsOffset: number;
    /** false when the header offsets are 0 (demo written without its trailer); still accepted. */
    trailerPresent: boolean;
  };
}

const startsWith = (b: Uint8Array, sig: number[]) =>
  b.length >= sig.length && sig.every((v, i) => b[i] === v);

/** Format from the first bytes only. */
export function detectFormat(head: Uint8Array): DetectedFormat {
  if (!head.length) return "empty";
  if (isCs2DemoHeader(head)) return "dem";
  if (startsWith(head, [0x42, 0x5a, 0x68])) return "bzip2";
  if (startsWith(head, [0x28, 0xb5, 0x2f, 0xfd])) return "zstd";
  // zstd skippable frame first (e.g. pzstd output): 0x184D2A5? little-endian
  if (
    head.length >= 4 &&
    (head[0]! & 0xf0) === 0x50 &&
    head[1] === 0x2a &&
    head[2] === 0x4d &&
    head[3] === 0x18
  )
    return "zstd";
  if (startsWith(head, [0x1f, 0x8b])) return "gzip";
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04]) || startsWith(head, [0x50, 0x4b, 0x05, 0x06]))
    return "zip";
  if (startsWith(head, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) return "rar";
  if (startsWith(head, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return "7z";
  if (looksLikeText(head)) return "html";
  return "unknown";
}

/** An HTML/JSON/XML/plain-text body: optional BOM + whitespace, then `<`, `{` or `[`. */
function looksLikeText(head: Uint8Array): boolean {
  let i = startsWith(head, [0xef, 0xbb, 0xbf]) ? 3 : 0;
  while (
    i < head.length &&
    (head[i] === 0x20 || head[i] === 0x09 || head[i] === 0x0a || head[i] === 0x0d)
  )
    i += 1;
  const c = head[i];
  return c === 0x3c || c === 0x7b || c === 0x5b;
}

function readI32(chunks: Uint8Array[], offset: number): number {
  const b = new Uint8Array(4);
  let pos = 0;
  let filled = 0;
  for (const c of chunks) {
    if (filled === 4) break;
    const end = pos + c.length;
    while (filled < 4 && offset + filled < end) {
      if (offset + filled >= pos) b[filled] = c[offset + filled - pos]!;
      filled += 1;
    }
    pos = end;
  }
  return new DataView(b.buffer).getInt32(0, true);
}

function headOf(chunks: Uint8Array[], n: number): Uint8Array {
  const out = new Uint8Array(n);
  let off = 0;
  for (const c of chunks) {
    const take = Math.min(n - off, c.length);
    out.set(c.subarray(0, take), off);
    off += take;
    if (off >= n) break;
  }
  return out.subarray(0, off);
}

function decoderCode(error: unknown): string | undefined {
  if (error && typeof error === "object" && "code" in error) {
    const c = (error as { code: unknown }).code;
    if (typeof c === "string" && /^[A-Z0-9_]{2,48}$/.test(c)) return c;
  }
  return undefined;
}

export async function normalizeDemo(
  input: Uint8Array,
  options: NormalizeOptions,
): Promise<NormalizedDemo> {
  const now = options.now ?? (() => Date.now());
  const started = now();
  const maxIn = options.maxCompressedBytes ?? MAX_COMPRESSED_BYTES;
  const maxOut = options.maxOutputBytes ?? MAX_DEMO_SIZE_BYTES;
  const minOut = options.minOutputBytes ?? MIN_DEMO_SIZE_BYTES;
  const ratio = options.maxExpansionRatio ?? MAX_EXPANSION_RATIO;
  const timeoutMs = options.timeoutMs ?? NORMALIZE_TIMEOUT_MS;

  const format = detectFormat(input.subarray(0, 16));
  const fail = (code: NormalizeErrorCode, stage: NormalizeStage, detail?: string) =>
    new NormalizeError(code, stage, format, detail);

  if (options.signal?.aborted) throw fail("NORMALIZE_CANCELLED", "detect");
  if (format === "empty") throw fail("EMPTY_FILE", "detect");
  if (format === "zip" || format === "rar" || format === "7z")
    throw fail("UNSUPPORTED_ARCHIVE", "detect");
  if (format === "html") throw fail("HTML_RESPONSE", "detect");
  if (format === "unknown") throw fail("NOT_A_CS2_DEMO", "detect");
  if (format !== "dem" && input.length > maxIn) throw fail("INPUT_TOO_LARGE", "detect");

  // Streaming cap: the decoders stop as soon as output exceeds `cap`.
  const ratioCap = format === "dem" ? Infinity : input.length * ratio;
  const cap = Math.min(maxOut, ratioCap);
  const overCap = () =>
    cap < maxOut
      ? fail("EXPANSION_RATIO_EXCEEDED", "decompress")
      : fail("OUTPUT_TOO_LARGE", "decompress");

  // One internal controller: an external cancel or the timeout ABORTS the decoder itself
  // (Worker terminated, gzip reader cancelled, zstd/bzip2 fallback stops at the next slice/block).
  const ctl = new AbortController();
  let stopReason: "cancel" | "timeout" | null = null;
  const stop = (why: "cancel" | "timeout") => {
    if (stopReason) return;
    stopReason = why;
    ctl.abort();
  };
  const onExternalAbort = () => stop("cancel");
  options.signal?.addEventListener("abort", onExternalAbort, { once: true });
  // Two independent timeouts (1.1.2): this page timer (cancels the decoder, terminates the
  // Worker) and a wall-clock budget the decoder enforces itself (`budget()`), because browsers
  // may throttle page timers (physical Edge 159: 150 ms fired after 37 s).
  const timer = setTimeout(() => stop("timeout"), timeoutMs);
  const deadlineAt = performance.now() + timeoutMs;
  const budget = () => Math.max(0, deadlineAt - performance.now());
  const stopped = () =>
    stopReason === "timeout"
      ? fail("NORMALIZE_TIMEOUT", "decompress")
      : fail("NORMALIZE_CANCELLED", "decompress");

  let integrity: NormalizedDemo["containerIntegrity"] = "NONE";
  const progress = options.onProgress ?? (() => undefined);
  const decode = async (): Promise<Uint8Array[]> => {
    switch (format) {
      case "dem":
        if (input.length > maxOut) throw fail("OUTPUT_TOO_LARGE", "decompress");
        return [input];
      case "zstd": {
        const r = await (options.zstd ?? decompressZstd)(input, {
          maxOutputBytes: cap,
          signal: ctl.signal,
          onProgress: progress,
          budgetMs: budget(),
        });
        integrity = r.integrity;
        return r.chunks;
      }
      case "gzip": {
        const chunks = await gunzip(input, cap, { signal: ctl.signal, budgetMs: budget() });
        integrity = "TRAILER_VERIFIED";
        return chunks;
      }
      case "bzip2": {
        const chunks = await options.bunzip(input, progress, cap, ctl.signal, budget());
        integrity = "CRC_VERIFIED";
        return chunks;
      }
    }
  };

  // Safety net for an injected decoder that ignores the signal: the caller is released anyway.
  const guard = new Promise<never>((_, reject) => {
    ctl.signal.addEventListener("abort", () => reject(stopped()), { once: true });
  });
  guard.catch(() => undefined); // settles after a normal finish too; never an unhandled rejection
  let chunks: Uint8Array[];
  try {
    chunks = await Promise.race([decode(), guard]);
  } catch (error) {
    if (stopReason) throw stopped();
    if (error instanceof NormalizeError) throw error;
    const code = decoderCode(error);
    if (code === "OUTPUT_TOO_LARGE") throw overCap();
    if (code === "CRC_MISMATCH") throw fail("CRC_MISMATCH", "decompress", code);
    if (code === "ZSTD_CHECKSUM_MISMATCH") throw fail("CHECKSUM_MISMATCH", "decompress", code);
    if (code === "ZSTD_CONTENT_SIZE_MISMATCH")
      throw fail("CONTENT_SIZE_MISMATCH", "decompress", code);
    if (code === "UNEXPECTED_INPUT_EOF") throw fail("TRUNCATED_DEMO", "decompress", code);
    // The decoder's own wall-clock deadline (inside the Worker): a timeout even when the page's
    // timer is throttled and has not fired yet.
    if (code === "DECODE_TIMEOUT" || code === "DEMO_TIMEOUT")
      throw fail("NORMALIZE_TIMEOUT", "decompress", code);
    if (
      code === "ZSTD_TOO_MANY_FRAMES" ||
      code === "ZSTD_WINDOW_TOO_LARGE" ||
      code === "ZSTD_DECODE_WORK_EXCEEDED"
    )
      throw fail("ZSTD_LIMIT_EXCEEDED", "decompress", code);
    // A decoder may only report its own cancel when our signal fired (handled above); never
    // let a stray one read as corruption.
    if (code === "DECODE_CANCELLED") throw fail("NORMALIZE_CANCELLED", "decompress", code);
    throw fail("DECOMPRESSION_FAILED", "decompress", code);
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onExternalAbort);
    if (!stopReason) ctl.abort(); // releases the guard listener; decoders are already done
  }
  if (options.signal?.aborted) throw fail("NORMALIZE_CANCELLED", "validate");

  const total = chunks.reduce((n, c) => n + c.length, 0);
  if (!isCs2DemoHeader(headOf(chunks, 8))) throw fail("NOT_A_CS2_DEMO", "validate");
  if (total < minOut) throw fail("DEMO_TOO_SMALL", "validate");
  const fileInfoOffset = readI32(chunks, 8);
  const spawnGroupsOffset = readI32(chunks, 12);
  if (
    fileInfoOffset < 0 ||
    spawnGroupsOffset < 0 ||
    fileInfoOffset >= total ||
    spawnGroupsOffset >= total
  )
    throw fail("TRUNCATED_DEMO", "validate");

  let sha256: string | null = null;
  if (options.hash !== false) {
    const h = new Sha256();
    for (const c of chunks) h.update(c);
    sha256 = h.hex();
  }
  options.onProgress?.(1);
  return {
    chunks,
    sourceFormat: format,
    compressedBytes: input.length,
    normalizedBytes: total,
    sha256,
    normalizerVersion: NORMALIZER_VERSION,
    durationMs: Math.max(0, now() - started),
    containerIntegrity: integrity,
    validation: {
      header: "PBDEMS2",
      fileInfoOffset,
      spawnGroupsOffset,
      trailerPresent: fileInfoOffset > 0 && spawnGroupsOffset > 0,
    },
  };
}

/**
 * Maps a normalizer error to the adapter-facing code (NORMALIZER 1.1.2). Five user-facing
 * categories (see `demoErrorCategory` in demoFile.ts): corrupted, unsupported, safety limit,
 * cancelled, timeout. The precise normalizer code (and the decoder's own code, if any) is kept in
 * `detail` for diagnostics; neither ever carries file content, paths or stack traces.
 * Legacy codes are kept where they already meant the right thing (EMPTY_FILE,
 * UNSUPPORTED_ARCHIVE, NOT_A_CS2_DEMO, OUTPUT_TOO_LARGE).
 */
export function toDemoFileError(error: NormalizeError): DemoFileError {
  const detail = error.detail ? `${error.code}:${error.detail}` : error.code;
  const make = (code: DemoFileError["code"]) => new DemoFileError(code, detail);
  switch (error.code) {
    case "EMPTY_FILE":
      return make("EMPTY_FILE");
    case "UNSUPPORTED_ARCHIVE":
      return make("UNSUPPORTED_ARCHIVE");
    case "HTML_RESPONSE":
    case "NOT_A_CS2_DEMO":
    case "DEMO_TOO_SMALL":
      return make("NOT_A_CS2_DEMO");
    case "OUTPUT_TOO_LARGE":
    case "EXPANSION_RATIO_EXCEEDED":
    case "INPUT_TOO_LARGE":
      return make("OUTPUT_TOO_LARGE");
    case "ZSTD_LIMIT_EXCEEDED":
      return make("LIMIT_EXCEEDED");
    case "TRUNCATED_DEMO":
    case "CRC_MISMATCH":
    case "CHECKSUM_MISMATCH":
    case "CONTENT_SIZE_MISMATCH":
    case "DECOMPRESSION_FAILED":
      return make("DEMO_CORRUPTED");
    case "NORMALIZE_TIMEOUT":
      return make("DEMO_TIMEOUT");
    case "NORMALIZE_CANCELLED":
      return make("DECODE_CANCELLED");
  }
}
