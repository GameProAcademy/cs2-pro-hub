/**
 * XXH64 (seed 0), streaming, pure TypeScript — for the Zstandard content checksum (RFC 8878 §3.1.1:
 * the low 32 bits of XXH64 of the decompressed frame content, little-endian).
 *
 * 64-bit words are kept as two unsigned 32-bit halves; 32×32→64 products are split into 16-bit
 * limbs so every intermediate stays an exact double (< 2^53). No BigInt (≈20× slower in V8).
 * Verified against the reference `xxhash` (Python, 4.1.0) in xxh64.test.ts.
 */

type U64 = [hi: number, lo: number];

const P1: U64 = [0x9e3779b1, 0x85ebca87];
const P2: U64 = [0xc2b2ae3d, 0x27d4eb4f];
const P3: U64 = [0x165667b1, 0x9e3779f9];
const P4: U64 = [0x85ebca77, 0xc2b2ae63];
const P5: U64 = [0x27d4eb2f, 0x165667c5];
const TWO32 = 4294967296;

function mul32(a: number, b: number): U64 {
  const a0 = a & 0xffff;
  const a1 = a >>> 16;
  const b0 = b & 0xffff;
  const b1 = b >>> 16;
  const mid = a1 * b0 + a0 * b1; // < 2^33
  const low = a0 * b0 + (mid % 65536) * 65536; // < 2^33
  const hi = a1 * b1 + Math.floor(mid / 65536) + Math.floor(low / TWO32);
  return [(hi % TWO32) >>> 0, (low % TWO32) >>> 0];
}

function mul(a: U64, b: U64): U64 {
  const [h, l] = mul32(a[1], b[1]);
  return [(h + Math.imul(a[0], b[1]) + Math.imul(a[1], b[0])) >>> 0, l];
}

function add(a: U64, b: U64): U64 {
  const lo = a[1] + b[1];
  return [(a[0] + b[0] + (lo >= TWO32 ? 1 : 0)) >>> 0, lo >>> 0];
}

function xor(a: U64, b: U64): U64 {
  return [(a[0] ^ b[0]) >>> 0, (a[1] ^ b[1]) >>> 0];
}

function rotl(a: U64, r: number): U64 {
  let [h, l] = a;
  if (r >= 32) {
    [h, l] = [l, h];
    r -= 32;
  }
  if (r === 0) return [h, l];
  return [((h << r) | (l >>> (32 - r))) >>> 0, ((l << r) | (h >>> (32 - r))) >>> 0];
}

function shr(a: U64, s: number): U64 {
  if (s >= 32) return [0, a[0] >>> (s - 32)];
  return [a[0] >>> s, ((a[1] >>> s) | (a[0] << (32 - s))) >>> 0];
}

function round(acc: U64, input: U64): U64 {
  return mul(rotl(add(acc, mul(input, P2)), 31), P1);
}

function mergeRound(acc: U64, val: U64): U64 {
  return add(mul(xor(acc, round([0, 0], val)), P1), P4);
}

const u32 = (b: Uint8Array, o: number) =>
  (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
const u64 = (b: Uint8Array, o: number): U64 => [u32(b, o + 4), u32(b, o)];

export class Xxh64 {
  private v1: U64 = add(P1, P2);
  private v2: U64 = [P2[0], P2[1]];
  private v3: U64 = [0, 0];
  private v4: U64 = [0x61c8864e, 0x7a143579]; // 0 - P1 (mod 2^64)
  private readonly buf = new Uint8Array(32);
  private bufLen = 0;
  private total = 0;

  update(data: Uint8Array): this {
    this.total += data.length;
    let i = 0;
    if (this.bufLen) {
      const take = Math.min(32 - this.bufLen, data.length);
      this.buf.set(data.subarray(0, take), this.bufLen);
      this.bufLen += take;
      i = take;
      if (this.bufLen < 32) return this;
      this.stripe(this.buf, 0);
      this.bufLen = 0;
    }
    for (; i + 32 <= data.length; i += 32) this.stripe(data, i);
    if (i < data.length) {
      this.buf.set(data.subarray(i), 0);
      this.bufLen = data.length - i;
    }
    return this;
  }

  private stripe(b: Uint8Array, o: number): void {
    this.v1 = round(this.v1, u64(b, o));
    this.v2 = round(this.v2, u64(b, o + 8));
    this.v3 = round(this.v3, u64(b, o + 16));
    this.v4 = round(this.v4, u64(b, o + 24));
  }

  /** Full 64-bit digest as [hi, lo]. */
  digest(): U64 {
    let h: U64;
    if (this.total >= 32) {
      h = add(add(rotl(this.v1, 1), rotl(this.v2, 7)), add(rotl(this.v3, 12), rotl(this.v4, 18)));
      h = mergeRound(h, this.v1);
      h = mergeRound(h, this.v2);
      h = mergeRound(h, this.v3);
      h = mergeRound(h, this.v4);
    } else {
      h = [P5[0], P5[1]];
    }
    h = add(h, [Math.floor(this.total / TWO32) >>> 0, this.total >>> 0]);
    const b = this.buf;
    let i = 0;
    for (; i + 8 <= this.bufLen; i += 8) {
      h = xor(h, round([0, 0], u64(b, i)));
      h = add(mul(rotl(h, 27), P1), P4);
    }
    if (i + 4 <= this.bufLen) {
      h = xor(h, mul([0, u32(b, i)], P1));
      h = add(mul(rotl(h, 23), P2), P3);
      i += 4;
    }
    for (; i < this.bufLen; i += 1) {
      h = xor(h, mul([0, b[i]!], P5));
      h = mul(rotl(h, 11), P1);
    }
    h = mul(xor(h, shr(h, 33)), P2);
    h = mul(xor(h, shr(h, 29)), P3);
    return xor(h, shr(h, 32));
  }

  /** Low 32 bits, the value a Zstandard frame stores as its content checksum. */
  low32(): number {
    return this.digest()[1];
  }

  hex(): string {
    const [hi, lo] = this.digest();
    return hi.toString(16).padStart(8, "0") + lo.toString(16).padStart(8, "0");
  }
}
