// ../../../src/lib/importer/yieldTask.ts
function yieldTask() {
  if (typeof MessageChannel === "undefined") return new Promise((r) => setTimeout(r, 0));
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      resolve();
    };
    ch.port2.postMessage(0);
  });
}

// ../../../src/lib/steam/autoimport/bunzip2.ts
var Bunzip2Error = class extends Error {
  constructor(code) {
    super(code);
    this.code = code;
    this.name = "Bunzip2Error";
  }
  code;
};
var MAX_HUFCODE_BITS = 20;
var MAX_SYMBOLS = 258;
var SYMBOL_RUNA = 0;
var SYMBOL_RUNB = 1;
var MIN_GROUPS = 2;
var MAX_GROUPS = 6;
var GROUP_SIZE = 50;
var BLOCK_MAGIC_HI = 3227993;
var BLOCK_MAGIC_LO = 2511705;
var EOS_MAGIC_HI = 1536581;
var EOS_MAGIC_LO = 3690640;
var CHUNK = 4 * 1024 * 1024;
var CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i << 24;
    for (let k = 0; k < 8; k += 1) c = c & 2147483648 ? (c << 1) ^ 79764919 : c << 1;
    t[i] = c >>> 0;
  }
  return t;
})();
var BitReader = class {
  constructor(data) {
    this.data = data;
  }
  data;
  pos = 0;
  bitOffset = 0;
  curByte = 0;
  hasByte = false;
  ensureByte() {
    if (!this.hasByte) {
      if (this.pos >= this.data.length) throw new Bunzip2Error("UNEXPECTED_INPUT_EOF");
      this.curByte = this.data[this.pos++];
      this.hasByte = true;
    }
  }
  read(bits) {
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
  align() {
    if (this.bitOffset !== 0) {
      this.hasByte = false;
      this.bitOffset = 0;
    }
  }
  atEnd() {
    return !this.hasByte && this.pos >= this.data.length;
  }
  get bytePos() {
    return this.pos;
  }
};
var ChunkWriter = class {
  constructor(max) {
    this.max = max;
  }
  max;
  chunks = [];
  cur = new Uint8Array(CHUNK);
  n = 0;
  total = 0;
  byte(b) {
    if (this.n === CHUNK) {
      this.chunks.push(this.cur);
      this.cur = new Uint8Array(CHUNK);
      this.n = 0;
    }
    this.cur[this.n++] = b;
    this.total += 1;
    if (this.total > this.max) throw new Bunzip2Error("OUTPUT_TOO_LARGE");
  }
  finish() {
    if (this.n > 0) this.chunks.push(this.cur.slice(0, this.n));
    return this.chunks;
  }
};
function mtf(array, index) {
  const src = array[index];
  for (let i = index; i > 0; i -= 1) array[i] = array[i - 1];
  array[0] = src;
  return src;
}
function decodeBlock(reader, dbufSize, out, stream) {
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
    if (t & (1 << (15 - i))) {
      const o = i * 16;
      const k = reader.read(16);
      for (let j = 0; j < 16; j += 1) if (k & (1 << (15 - j))) symToByte[symTotal++] = o + j;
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
  const groups = [];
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
    let minLen = length[0];
    let maxLen = length[0];
    for (let i = 1; i < symCount; i += 1) {
      if (length[i] > maxLen) maxLen = length[i];
      else if (length[i] < minLen) minLen = length[i];
    }
    const group2 = {
      permute: new Uint16Array(MAX_SYMBOLS),
      limit: new Int32Array(MAX_HUFCODE_BITS + 2),
      base: new Int32Array(MAX_HUFCODE_BITS + 1),
      minLen,
      maxLen,
    };
    let pp = 0;
    for (let i = minLen; i <= maxLen; i += 1) {
      temp[i] = 0;
      group2.limit[i] = 0;
      for (let s = 0; s < symCount; s += 1) if (length[s] === i) group2.permute[pp++] = s;
    }
    for (let i = 0; i < symCount; i += 1) temp[length[i]] += 1;
    pp = 0;
    let cum = 0;
    for (let i = minLen; i < maxLen; i += 1) {
      pp += temp[i];
      group2.limit[i] = pp - 1;
      pp <<= 1;
      cum += temp[i];
      group2.base[i + 1] = pp - cum;
    }
    group2.limit[maxLen + 1] = 2147483647;
    group2.limit[maxLen] = pp + temp[maxLen] - 1;
    group2.base[minLen] = 0;
    groups.push(group2);
  }
  const byteCount = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) mtfSymbol[i] = i;
  let runPos = 0;
  let dbufCount = 0;
  let selector = 0;
  let run = 0;
  const dbuf = new Uint32Array(dbufSize);
  symCount = 0;
  let group = groups[0];
  for (;;) {
    if (!symCount--) {
      symCount = GROUP_SIZE - 1;
      if (selector >= nSelectors) throw new Bunzip2Error("DATA_ERROR");
      group = groups[selectors[selector++]];
    }
    let i = group.minLen;
    let j = reader.read(i);
    for (; ; i += 1) {
      if (i > group.maxLen) throw new Bunzip2Error("DATA_ERROR");
      if (j <= group.limit[i]) break;
      j = (j << 1) | reader.read(1);
    }
    j -= group.base[i];
    if (j < 0 || j >= MAX_SYMBOLS) throw new Bunzip2Error("DATA_ERROR");
    const nextSym = group.permute[j];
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
      const uc2 = symToByte[mtfSymbol[0]];
      byteCount[uc2] += run;
      while (run--) dbuf[dbufCount++] = uc2;
    }
    if (nextSym > symTotal) break;
    if (dbufCount >= dbufSize) throw new Bunzip2Error("DATA_ERROR");
    const uc = symToByte[mtf(mtfSymbol, nextSym - 1)];
    byteCount[uc] += 1;
    dbuf[dbufCount++] = uc;
  }
  if (origPointer >= dbufCount) throw new Bunzip2Error("DATA_ERROR");
  let acc = 0;
  for (let i = 0; i < 256; i += 1) {
    const k = acc + byteCount[i];
    byteCount[i] = acc;
    acc = k;
  }
  for (let i = 0; i < dbufCount; i += 1) {
    const uc = dbuf[i] & 255;
    dbuf[byteCount[uc]] |= i << 8;
    byteCount[uc] += 1;
  }
  let crc = 4294967295;
  let pos = dbuf[origPointer];
  let current = pos & 255;
  pos >>>= 8;
  let rle = -1;
  let count = dbufCount;
  while (count) {
    count -= 1;
    const previous = current;
    pos = dbuf[pos];
    current = pos & 255;
    pos >>>= 8;
    let copies;
    let outbyte;
    if (rle++ === 3) {
      copies = current;
      outbyte = previous;
      current = -1;
    } else {
      copies = 1;
      outbyte = current;
    }
    while (copies--) {
      crc = (crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ outbyte) & 255];
      out.byte(outbyte);
    }
    if (current !== previous) rle = 0;
  }
  if (~crc >>> 0 !== targetBlockCRC) throw new Bunzip2Error("CRC_MISMATCH");
  return true;
}
async function bunzip2(input, options) {
  const reader = new BitReader(input);
  const out = new ChunkWriter(options.maxOutputBytes);
  let streams = 0;
  while (!reader.atEnd()) {
    const b = reader.read(8);
    const z = reader.read(8);
    const h = reader.read(8);
    const level = reader.read(8) - 48;
    if (b !== 66 || z !== 90 || h !== 104 || level < 1 || level > 9) {
      if (streams > 0) break;
      throw new Bunzip2Error("NOT_BZIP_DATA");
    }
    streams += 1;
    const stream = { crc: 0 };
    while (decodeBlock(reader, level * 1e5, out, stream)) {
      await options.onBlock?.({ inputBytes: reader.bytePos, outputBytes: out.total });
    }
    reader.align();
  }
  if (streams === 0) throw new Bunzip2Error("NOT_BZIP_DATA");
  return out.finish();
}

// ../../../src/lib/steam/autoimport/bunzip2.worker.ts
var DecodeTimeout = class extends Error {};
self.onmessage = async (event) => {
  const total = event.data.input.byteLength || 1;
  const deadline =
    event.data.budgetMs !== void 0 ? performance.now() + event.data.budgetMs : Infinity;
  self.postMessage({ type: "started" });
  try {
    const chunks = await bunzip2(new Uint8Array(event.data.input), {
      maxOutputBytes: event.data.maxOutputBytes,
      onBlock: async ({ inputBytes }) => {
        self.postMessage({ type: "progress", fraction: inputBytes / total });
        await yieldTask();
        if (performance.now() > deadline) throw new DecodeTimeout();
      },
    });
    self.postMessage(
      { type: "done", chunks },
      chunks.map((c) => c.buffer),
    );
  } catch (error) {
    self.postMessage({
      type: "error",
      code:
        error instanceof DecodeTimeout
          ? "DECODE_TIMEOUT"
          : error instanceof Bunzip2Error
            ? error.code
            : "DATA_ERROR",
    });
  }
};
