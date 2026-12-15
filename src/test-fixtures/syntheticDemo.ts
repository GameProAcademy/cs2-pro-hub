/**
 * SIMULATED fixture (HYBRID PARSER INTEGRATION 1.0, Phase 2): NOT a real CS2 match.
 *
 * Bytes shaped like a CS2 demo container — `PBDEMS2\0`, two little-endian int32 trailer offsets that
 * point inside the file, then a deterministic pseudo-random body — so the Universal Demo Normalizer's
 * signature, size and truncation rules can be exercised without any private or real demo.
 * It cannot be parsed by any engine and must never be presented as platform evidence.
 */
export const SIMULATED_DEMO_DEFAULT_BYTES = 96 * 1024;

export function syntheticDemo(size = SIMULATED_DEMO_DEFAULT_BYTES, seed = 1): Uint8Array {
  if (size < 32) throw new Error("syntheticDemo: size < 32");
  const out = new Uint8Array(size);
  out.set([0x50, 0x42, 0x44, 0x45, 0x4d, 0x53, 0x32, 0x00]);
  const view = new DataView(out.buffer);
  view.setInt32(8, size - 18, true); // file-info offset (as in real demos: near the end)
  view.setInt32(12, size - 23, true); // spawn-groups offset
  let x = seed >>> 0 || 1;
  for (let i = 16; i < size; i += 1) {
    // xorshift32, deterministic; low-entropy enough that gzip/zstd still shrink it a little
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = (x & 0x0f) + 0x20;
  }
  return out;
}
