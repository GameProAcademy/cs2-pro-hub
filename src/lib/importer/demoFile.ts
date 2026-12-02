/**
 * MATCH IMPORTER — shared demo-file preparation for every platform adapter.
 *
 * Input: the bytes the browser extension obtained. Output: the chunks of a validated CS2 demo, ready to
 * become a `File` for the EXISTING upload flow (`submitDemo`: SHA-256 → createDemoUpload → bucket →
 * enqueueDemoJob). Format is detected from the bytes, never from the URL or file name:
 *   PBDEMS2\0 → CS2 demo as is (Gamers Club serves plain .dem)
 *   BZh       → bzip2 (Valve replays .dem.bz2), CRC-verified, size-capped
 *   1f 8b     → gzip, size-capped
 * Anything else, or a decompressed payload that is not a CS2 demo, is refused.
 */
import { MAX_DEMO_SIZE_BYTES } from "@/config/pipeline";

import { isCs2DemoHeader } from "@/lib/steam/autoimport/bunzip2";

export type DemoFileErrorCode =
  | "EMPTY_FILE"
  | "NOT_A_CS2_DEMO"
  | "UNSUPPORTED_ARCHIVE"
  | "OUTPUT_TOO_LARGE"
  | "DECOMPRESSION_FAILED";

export class DemoFileError extends Error {
  constructor(readonly code: DemoFileErrorCode) {
    super(code);
    this.name = "DemoFileError";
  }
}

export type DemoContainer = "dem" | "bzip2" | "gzip" | "zip" | "unknown";

export function detectContainer(head: Uint8Array): DemoContainer {
  if (isCs2DemoHeader(head)) return "dem";
  if (head[0] === 0x42 && head[1] === 0x5a && head[2] === 0x68) return "bzip2";
  if (head[0] === 0x1f && head[1] === 0x8b) return "gzip";
  if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) return "zip";
  return "unknown";
}

async function gunzip(bytes: Uint8Array, max: number): Promise<Uint8Array[]> {
  if (typeof DecompressionStream === "undefined") throw new DemoFileError("UNSUPPORTED_ARCHIVE");
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const step = await reader.read();
      if (step.done) break;
      total += step.value.length;
      if (total > max) throw new DemoFileError("OUTPUT_TOO_LARGE");
      chunks.push(step.value);
    }
  } catch (error) {
    if (error instanceof DemoFileError) throw error;
    throw new DemoFileError("DECOMPRESSION_FAILED");
  }
  return chunks;
}

export interface PrepareOptions {
  /** bzip2 decoder (worker-backed in the app, direct in tests). */
  bunzip: (bytes: Uint8Array, onProgress: (fraction: number) => void) => Promise<Uint8Array[]>;
  onProgress?: (fraction: number) => void;
  maxOutputBytes?: number;
}

/** Returns validated CS2 demo chunks; throws DemoFileError (or the bzip2 decoder's coded error). */
export async function prepareDemoBytes(
  bytes: Uint8Array,
  options: PrepareOptions,
): Promise<{ chunks: Uint8Array[]; container: DemoContainer }> {
  if (!bytes.length) throw new DemoFileError("EMPTY_FILE");
  const max = options.maxOutputBytes ?? MAX_DEMO_SIZE_BYTES;
  const container = detectContainer(bytes.subarray(0, 8));
  let chunks: Uint8Array[];
  switch (container) {
    case "dem":
      if (bytes.length > max) throw new DemoFileError("OUTPUT_TOO_LARGE");
      chunks = [bytes];
      break;
    case "bzip2":
      chunks = await options.bunzip(bytes, options.onProgress ?? (() => undefined));
      break;
    case "gzip":
      chunks = await gunzip(bytes, max);
      break;
    case "zip":
      // Not observed on Steam or Gamers Club; refused rather than guessed.
      throw new DemoFileError("UNSUPPORTED_ARCHIVE");
    default:
      throw new DemoFileError("NOT_A_CS2_DEMO");
  }
  const first = chunks.find((c) => c.length > 0);
  const head = first && first.length >= 8 ? first : concatHead(chunks, 8);
  if (!isCs2DemoHeader(head)) throw new DemoFileError("NOT_A_CS2_DEMO");
  return { chunks, container };
}

function concatHead(chunks: Uint8Array[], n: number): Uint8Array {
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
