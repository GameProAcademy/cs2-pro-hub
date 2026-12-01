/**
 * Pure-TypeScript bzip2 decoder for Valve replay files (`.dem.bz2`), browser and Node.
 *
 * Port of seek-bzip 2.0.0 (MIT) — Copyright (c) 2013-2015 C. Scott Ananian, (c) 2012-2015 Eli
 * Skeggs, (c) 2011 Kevin Kwok; based on micro-bunzip by Rob Landley and bzip2 by Julian Seward;
 * CRC32 port of jbzip2, (c) 2011 Matthew Francis (MIT). Full license: THIRD_PARTY_NOTICES in
 * docs/steam-auto-import/ACQUISITION.md.
 *
 * Changes from upstream: no Node `Buffer`; output goes to fixed-size chunks (no doubling of one
 * giant array); a hard output cap (decompression-bomb guard); block and stream CRCs are always
 * verified; errors carry stable codes; a per-block callback lets callers yield / report progress.
 */

export type Bunzip2ErrorCode =
  | "NOT_BZIP_DATA"
  | "UNEXPECTED_INPUT_EOF"
  | "DATA_ERROR"
  | "CRC_MISMATCH"
  | "OUTPUT_TOO_LARGE"
  | "OBSOLETE_INPUT";

export class Bunzip2Error extends Error {
  constructor(readonly code: Bunzip2ErrorCode) {
    super(code);
    this.name = "Bunzip2Error";
  }
}

const MAX_HUFCODE_BITS = 20;
const MAX_SYMBOLS = 258;
const SYMBOL_RUNA = 0;
const SYMBOL_RUNB = 1;
const MIN_GROUPS = 2;
const MAX_GROUPS = 6;
const GROUP_SIZE = 50;
const BLOCK_MAGIC_HI = 0x314159;
const BLOCK_MAGIC_LO = 0x265359;
const EOS_MAGIC_HI = 0x177245;
const EOS_MAGIC_LO = 0x385090;
const CHUNK = 4 * 1024 * 1024;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i << 24;
    for (let k = 0; k < 8; k += 1) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
    t[i] = c >>> 0;
  }
  return t;
})();

class BitReader {
  private pos = 0;
  private bitOffset = 0;
  private curByte = 0;
  private hasByte = false;
  constructor(private readonly data: Uint8Array) {}

  private ensureByte(): void {
    if (!this.hasByte) {
      if (this.pos >= this.data.length) throw new Bunzip2Error("UNEXPECTED_INPUT_EOF");
      this.curByte = this.data[this.pos++]!;
      this.hasByte = true;
    }
  }

  read(bits: number): number {
    let result = 0;
    while (bits > 0) {
      this.ensureByte();
      const remaining = 8 - this.bitOffset;
      if (bits >= remaining) {
        result = (result << remaining) | (this.curByte & ((1 << remaining) - 1));
        this.hasByte = false;
        this.bitOffset = 0;
        bits -= remaining;
      } else {
        const shift = remaining - bits;
        result = (result << bits) | ((this.curByte >> shift) & ((1 << bits) - 1));
        this.bitOffset += bits;
        bits = 0;
      }
    }
    return result >>> 0;
  }

  /** Byte-align (between concatenated streams). */
  align(): void {
    if (this.bitOffset !== 0) {
      this.hasByte = false;
      this.bitOffset = 0;
    }
  }

  atEnd(): boolean {
    return !this.hasByte && this.pos >= this.data.length;
  }

  get bytePos(): number {
    return this.pos;
  }
}

class ChunkWriter {
  readonly chunks: Uint8Array[] = [];
  private cur = new Uint8Array(CHUNK);
  private n = 0;
  total = 0;
  constructor(private readonly max: number) {}

  byte(b: number): void {
    if (this.n === CHUNK) {
      this.chunks.push(this.cur);
      this.cur = new Uint8Array(CHUNK);
      this.n = 0;
    }
    this.cur[this.n++] = b;
    this.total += 1;
    if (this.total > this.max) throw new Bunzip2Error("OUTPUT_TOO_LARGE");
  }

  finish(): Uint8Array[] {
    if (this.n > 0) this.chunks.push(this.cur.slice(0, this.n));
    return this.chunks;
  }
}

interface HufGroup {
  permute: Uint16Array;
  limit: Int32Array;
  base: Int32Array;
  minLen: number;
  maxLen: number;
}

function mtf(array: Uint8Array, index: number): number {
  const src = array[index]!;
  for (let i = index; i > 0; i -= 1) array[i] = array[i - 1]!;
  array[0] = src;
  return src;
}

/** Decodes one block into `out`; returns false at the end-of-stream marker. */
function decodeBlock(
  reader: BitReader,
  dbufSize: number,
  out: ChunkWriter,
  stream: { crc: number },
): boolean {
  const hi = reader.read(24);
  const lo = reader.read(24);
  if (hi === EOS_MAGIC_HI && lo === EOS_MAGIC_LO) {
    const target = reader.read(32) >>> 0;
    if (target !== stream.crc) throw new Bunzip2Error("CRC_MISMATCH");
    return false;
  }
  if (hi !== BLOCK_MAGIC_HI || lo !== BLOCK_MAGIC_LO) throw new Bunzip2Error("NOT_BZIP_DATA");
  const targetBlockCRC = reader.read(32) >>> 0;
  stream.crc = (targetBlockCRC ^ ((stream.crc << 1) | (stream.crc >>> 31))) >>> 0;
  if (reader.read(1)) throw new Bunzip2Error("OBSOLETE_INPUT");
  const origPointer = reader.read(24);
  if (origPointer > dbufSize) throw new Bunzip2Error("DATA_ERROR");

  let t = reader.read(16);
  const symToByte = new Uint8Array(256);
  let symTotal = 0;
  for (let i = 0; i < 16; i += 1) {
    if (t & (1 << (0xf - i))) {
      const o = i * 16;
      const k = reader.read(16);
      for (let j = 0; j < 16; j += 1) if (k & (1 << (0xf - j))) symToByte[symTotal++] = o + j;
    }
  }

  const groupCount = reader.read(3);
  if (groupCount < MIN_GROUPS || groupCount > MAX_GROUPS) throw new Bunzip2Error("DATA_ERROR");
  const nSelectors = reader.read(15);
  if (nSelectors === 0) throw new Bunzip2Error("DATA_ERROR");
  const mtfSymbol = new Uint8Array(256);
  for (let i = 0; i < groupCount; i += 1) mtfSymbol[i] = i;
  const selectors = new Uint8Array(nSelectors);
  for (let i = 0; i < nSelectors; i += 1) {
    let j = 0;
    for (; reader.read(1); j += 1) if (j >= groupCount) throw new Bunzip2Error("DATA_ERROR");
    selectors[i] = mtf(mtfSymbol, j);
  }

  let symCount = symTotal + 2;
  const groups: HufGroup[] = [];
  for (let g = 0; g < groupCount; g += 1) {
    const length = new Uint8Array(symCount);
    const temp = new Uint16Array(MAX_HUFCODE_BITS + 1);
    t = reader.read(5);
    for (let i = 0; i < symCount; i += 1) {
      for (;;) {
        if (t < 1 || t > MAX_HUFCODE_BITS) throw new Bunzip2Error("DATA_ERROR");
        if (!reader.read(1)) break;
        if (!reader.read(1)) t += 1;
        else t -= 1;
      }
      length[i] = t;
    }
    let minLen = length[0]!;
    let maxLen = length[0]!;
    for (let i = 1; i < symCount; i += 1) {
      if (length[i]! > maxLen) maxLen = length[i]!;
      else if (length[i]! < minLen) minLen = length[i]!;
    }
    const group: HufGroup = {
      permute: new Uint16Array(MAX_SYMBOLS),
      limit: new Int32Array(MAX_HUFCODE_BITS + 2),
      base: new Int32Array(MAX_HUFCODE_BITS + 1),
      minLen,
      maxLen,
    };
    let pp = 0;
    for (let i = minLen; i <= maxLen; i += 1) {
      temp[i] = 0;
      group.limit[i] = 0;
      for (let s = 0; s < symCount; s += 1) if (length[s] === i) group.permute[pp++] = s;
    }
    for (let i = 0; i < symCount; i += 1) temp[length[i]!]! += 1;
    pp = 0;
    let cum = 0;
    for (let i = minLen; i < maxLen; i += 1) {
      pp += temp[i]!;
      group.limit[i] = pp - 1;
      pp <<= 1;
      cum += temp[i]!;
      group.base[i + 1] = pp - cum;
    }
    group.limit[maxLen + 1] = 0x7fffffff;
    group.limit[maxLen] = pp + temp[maxLen]! - 1;
    group.base[minLen] = 0;
    groups.push(group);
  }

  const byteCount = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) mtfSymbol[i] = i;
  let runPos = 0;
  let dbufCount = 0;
  let selector = 0;
  let run = 0;
  const dbuf = new Uint32Array(dbufSize);
  symCount = 0;
  let group = groups[0]!;
  for (;;) {
    if (!symCount--) {
      symCount = GROUP_SIZE - 1;
      if (selector >= nSelectors) throw new Bunzip2Error("DATA_ERROR");
      group = groups[selectors[selector++]!]!;
    }
    let i = group.minLen;
    let j = reader.read(i);
    for (; ; i += 1) {
      if (i > group.maxLen) throw new Bunzip2Error("DATA_ERROR");
      if (j <= group.limit[i]!) break;
      j = (j << 1) | reader.read(1);
    }
    j -= group.base[i]!;
    if (j < 0 || j >= MAX_SYMBOLS) throw new Bunzip2Error("DATA_ERROR");
    const nextSym = group.permute[j]!;
    if (nextSym === SYMBOL_RUNA || nextSym === SYMBOL_RUNB) {
      if (!runPos) {
        runPos = 1;
        run = 0;
      }
      run += nextSym === SYMBOL_RUNA ? runPos : 2 * runPos;
      runPos <<= 1;
      continue;
    }
    if (runPos) {
      runPos = 0;
      if (dbufCount + run > dbufSize) throw new Bunzip2Error("DATA_ERROR");
      const uc = symToByte[mtfSymbol[0]!]!;
      byteCount[uc]! += run;
      while (run--) dbuf[dbufCount++] = uc;
    }
    if (nextSym > symTotal) break;
    if (dbufCount >= dbufSize) throw new Bunzip2Error("DATA_ERROR");
    const uc = symToByte[mtf(mtfSymbol, nextSym - 1)]!;
    byteCount[uc]! += 1;
    dbuf[dbufCount++] = uc;
  }

  if (origPointer >= dbufCount) throw new Bunzip2Error("DATA_ERROR");
  let acc = 0;
  for (let i = 0; i < 256; i += 1) {
    const k = acc + byteCount[i]!;
    byteCount[i] = acc;
    acc = k;
  }
  for (let i = 0; i < dbufCount; i += 1) {
    const uc = dbuf[i]! & 0xff;
    dbuf[byteCount[uc]!]! |= i << 8;
    byteCount[uc]! += 1;
  }

  // Inverse BWT + final RLE, with the block CRC.
  let crc = 0xffffffff;
  let pos = dbuf[origPointer]!;
  let current = pos & 0xff;
  pos >>>= 8;
  let rle = -1;
  let count = dbufCount;
  while (count) {
    count -= 1;
    const previous = current;
    pos = dbuf[pos]!;
    current = pos & 0xff;
    pos >>>= 8;
    let copies: number;
    let outbyte: number;
    if (rle++ === 3) {
      copies = current;
      outbyte = previous;
      current = -1;
    } else {
      copies = 1;
      outbyte = current;
    }
    while (copies--) {
      crc = (crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ outbyte) & 0xff]!;
      out.byte(outbyte);
    }
    if (current !== previous) rle = 0;
  }
  if (~crc >>> 0 !== targetBlockCRC) throw new Bunzip2Error("CRC_MISMATCH");
  return true;
}

export interface Bunzip2Options {
  /** Hard cap on decompressed bytes (decompression-bomb guard). */
  maxOutputBytes: number;
  /** Called after every block (≈ up to 900 KB of output). May return a promise to yield. */
  onBlock?: (info: { inputBytes: number; outputBytes: number }) => void | Promise<void>;
}

/**
 * Decompresses a whole bzip2 file (concatenated streams supported). Returns the output as chunks
 * (join them with `new Blob(chunks)`); throws `Bunzip2Error` on any corruption or CRC mismatch.
 */
export async function bunzip2(input: Uint8Array, options: Bunzip2Options): Promise<Uint8Array[]> {
  const reader = new BitReader(input);
  const out = new ChunkWriter(options.maxOutputBytes);
  let streams = 0;
  while (!reader.atEnd()) {
    const b = reader.read(8);
    const z = reader.read(8);
    const h = reader.read(8);
    const level = reader.read(8) - 0x30;
    if (b !== 0x42 || z !== 0x5a || h !== 0x68 || level < 1 || level > 9) {
      if (streams > 0) break; // trailing garbage after a complete stream is ignored, as bzip2 does
      throw new Bunzip2Error("NOT_BZIP_DATA");
    }
    streams += 1;
    const stream = { crc: 0 };
    while (decodeBlock(reader, level * 100_000, out, stream)) {
      await options.onBlock?.({ inputBytes: reader.bytePos, outputBytes: out.total });
    }
    reader.align();
  }
  if (streams === 0) throw new Bunzip2Error("NOT_BZIP_DATA");
  return out.finish();
}

/** CS2 demos start with "PBDEMS2\0". */
export function isCs2DemoHeader(head: Uint8Array): boolean {
  const magic = [0x50, 0x42, 0x44, 0x45, 0x4d, 0x53, 0x32, 0x00];
  return head.length >= 8 && magic.every((v, i) => head[i] === v);
}
