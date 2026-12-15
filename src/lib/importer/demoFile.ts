/**
 * MATCH IMPORTER — shared demo-file preparation for every platform adapter.
 *
 * Input: the bytes the browser extension obtained. Output: the chunks of a validated CS2 demo, ready to
 * become a `File` for the EXISTING upload flow (`submitDemo`: SHA-256 → createDemoUpload → bucket →
 * enqueueDemoJob). Format is detected from the bytes, never from the URL or file name:
 *   PBDEMS2\0 → CS2 demo as is (Gamers Club serves plain .dem)
 *   BZh       → bzip2 (Valve replays .dem.bz2), CRC-verified, size-capped
 *   1f 8b     → gzip, size-capped
 *   28 b5 2f fd → Zstandard (FACEIT .dem.zst), streamed, size-capped
 * Anything else, or a decompressed payload that is not a CS2 demo, is refused.
 */
import { MAX_DEMO_SIZE_BYTES } from "@/config/pipeline";

import { isCs2DemoHeader } from "@/lib/steam/autoimport/bunzip2";

import { normalizeDemo, NormalizeError, toDemoFileError } from "./normalizeDemo";

export type DemoFileErrorCode =
  | "EMPTY_FILE"
  | "NOT_A_CS2_DEMO"
  | "UNSUPPORTED_ARCHIVE"
  | "OUTPUT_TOO_LARGE"
  /** A safety limit other than size: zstd frames, window size or decode work. */
  | "LIMIT_EXCEEDED"
  /** 1.1.2: truncated, checksum/CRC/content-size mismatch, undecodable container. */
  | "DEMO_CORRUPTED"
  /** Kept for compatibility; normalizeDemo reports corruption as DEMO_CORRUPTED since 1.1.2. */
  | "DECOMPRESSION_FAILED"
  | "DECODE_CANCELLED"
  /** 1.1.2: the normalizer time budget ran out (was DECOMPRESSION_FAILED). */
  | "DEMO_TIMEOUT";

export class DemoFileError extends Error {
  constructor(
    readonly code: DemoFileErrorCode,
    /** Internal normalizer/decoder code for diagnostics (e.g. "CHECKSUM_MISMATCH:ZSTD_CHECKSUM_MISMATCH"). */
    readonly detail?: string,
  ) {
    super(code);
    this.name = "DemoFileError";
  }
}

export type DemoErrorCategory = "corrupted" | "unsupported" | "limit" | "cancelled" | "timeout";

/**
 * User-facing category of an import failure code (any code an adapter may report), or null when
 * the code is not a demo-file problem (network, extension, account…). Pure; used by the import UIs.
 */
export function demoErrorCategory(code: string): DemoErrorCategory | null {
  switch (code) {
    case "DEMO_CORRUPTED":
    case "DECOMPRESSION_FAILED":
      return "corrupted";
    case "NOT_A_CS2_DEMO":
    case "UNSUPPORTED_ARCHIVE":
    case "EMPTY_FILE":
      return "unsupported";
    case "OUTPUT_TOO_LARGE":
    case "LIMIT_EXCEEDED":
      return "limit";
    case "DECODE_CANCELLED":
      return "cancelled";
    case "DEMO_TIMEOUT":
      return "timeout";
    default:
      return null;
  }
}

export type DemoContainer = "dem" | "bzip2" | "gzip" | "zstd" | "zip" | "unknown";

export function detectContainer(head: Uint8Array): DemoContainer {
  if (isCs2DemoHeader(head)) return "dem";
  if (head[0] === 0x42 && head[1] === 0x5a && head[2] === 0x68) return "bzip2";
  if (head[0] === 0x1f && head[1] === 0x8b) return "gzip";
  if (head[0] === 0x28 && head[1] === 0xb5 && head[2] === 0x2f && head[3] === 0xfd) return "zstd";
  if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) return "zip";
  return "unknown";
}

/**
 * gzip via the platform `DecompressionStream` (native, async: the event loop stays free; the
 * gzip trailer CRC-32 / ISIZE is verified by the platform). NORMALIZER 1.1: on cap overflow,
 * failure or abort the reader is CANCELLED, which tears down the decompression pipe instead of
 * leaving it running behind a rejected promise.
 */
export async function gunzip(
  bytes: Uint8Array,
  max: number,
  opts: {
    signal?: AbortSignal;
    onProgress?: (fraction: number) => void;
    onRead?: () => void;
    /** 1.1.2: wall-clock budget checked after every read (DECODE_TIMEOUT), independent of timers. */
    budgetMs?: number;
  } = {},
): Promise<Uint8Array[]> {
  const deadline = opts.budgetMs !== undefined ? performance.now() + opts.budgetMs : Infinity;
  if (typeof DecompressionStream === "undefined") throw new DemoFileError("UNSUPPORTED_ARCHIVE");
  if (opts.signal?.aborted) throw new DemoFileError("DECODE_CANCELLED");
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let done = false;
  let cancelled = false;
  const onAbort = () => {
    cancelled = true;
    void reader.cancel().catch(() => undefined);
  };
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    for (;;) {
      const step = await reader.read();
      if (cancelled) throw new DemoFileError("DECODE_CANCELLED");
      if (step.done) {
        done = true;
        break;
      }
      opts.onRead?.();
      if (performance.now() > deadline) throw new DemoFileError("DEMO_TIMEOUT");
      total += step.value.length;
      if (total > max) throw new DemoFileError("OUTPUT_TOO_LARGE");
      chunks.push(step.value);
    }
  } catch (error) {
    if (cancelled) throw new DemoFileError("DECODE_CANCELLED");
    if (error instanceof DemoFileError) throw error;
    throw new DemoFileError("DECOMPRESSION_FAILED");
  } finally {
    opts.signal?.removeEventListener("abort", onAbort);
    if (!done && !cancelled) await reader.cancel().catch(() => undefined);
  }
  return chunks;
}

export interface PrepareOptions {
  /** bzip2 decoder (worker-backed in the app, direct in tests). The cap is the streaming output limit. */
  bunzip: (
    bytes: Uint8Array,
    onProgress: (fraction: number) => void,
    maxOutputBytes: number,
    signal?: AbortSignal,
    budgetMs?: number,
  ) => Promise<Uint8Array[]>;
  onProgress?: (fraction: number) => void;
  maxOutputBytes?: number;
  signal?: AbortSignal;
  /** Lower bound on the decompressed demo; defaults to MIN_DEMO_SIZE_BYTES (adapters keep it). */
  minOutputBytes?: number;
}

/**
 * Returns validated CS2 demo chunks; throws DemoFileError. Thin compatibility wrapper over the
 * Universal Demo Normalizer (normalizeDemo.ts) so every adapter shares ONE decode/validate path.
 */
export async function prepareDemoBytes(
  bytes: Uint8Array,
  options: PrepareOptions,
): Promise<{ chunks: Uint8Array[]; container: DemoContainer }> {
  try {
    const out = await normalizeDemo(bytes, {
      bunzip: options.bunzip,
      maxOutputBytes: options.maxOutputBytes ?? MAX_DEMO_SIZE_BYTES,
      hash: false,
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.minOutputBytes !== undefined ? { minOutputBytes: options.minOutputBytes } : {}),
    });
    return { chunks: out.chunks, container: out.sourceFormat };
  } catch (error) {
    if (error instanceof NormalizeError) throw toDemoFileError(error);
    throw error;
  }
}
