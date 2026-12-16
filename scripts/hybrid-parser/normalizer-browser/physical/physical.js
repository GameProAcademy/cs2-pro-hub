var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err2) =>
  function __init() {
    if (err2) throw err2[0];
    try {
      return (fn && (res = (0, fn[__getOwnPropNames(fn)[0]])((fn = 0))), res);
    } catch (e) {
      throw ((err2 = [e]), e);
    }
  };
var __export = (target, all) => {
  for (var name in all) __defProp(target, name, { get: all[name], enumerable: true });
};

// ../../../src/config/pipeline.ts
var MAX_DEMO_SIZE_BYTES, MIN_DEMO_SIZE_BYTES, MAX_PARSER_PAYLOAD_BYTES;
var init_pipeline = __esm({
  "../../../src/config/pipeline.ts"() {
    "use strict";
    MAX_DEMO_SIZE_BYTES = 1500 * 1024 * 1024;
    MIN_DEMO_SIZE_BYTES = 64 * 1024;
    MAX_PARSER_PAYLOAD_BYTES = 96 * 1024 * 1024;
  },
});

// ../../../src/lib/pipeline/sha256.ts
var K, rotr, Sha256, HASH_CHUNK_BYTES;
var init_sha256 = __esm({
  "../../../src/lib/pipeline/sha256.ts"() {
    "use strict";
    K = new Uint32Array([
      1116352408, 1899447441, 3049323471, 3921009573, 961987163, 1508970993, 2453635748, 2870763221,
      3624381080, 310598401, 607225278, 1426881987, 1925078388, 2162078206, 2614888103, 3248222580,
      3835390401, 4022224774, 264347078, 604807628, 770255983, 1249150122, 1555081692, 1996064986,
      2554220882, 2821834349, 2952996808, 3210313671, 3336571891, 3584528711, 113926993, 338241895,
      666307205, 773529912, 1294757372, 1396182291, 1695183700, 1986661051, 2177026350, 2456956037,
      2730485921, 2820302411, 3259730800, 3345764771, 3516065817, 3600352804, 4094571909, 275423344,
      430227734, 506948616, 659060556, 883997877, 958139571, 1322822218, 1537002063, 1747873779,
      1955562222, 2024104815, 2227730452, 2361852424, 2428436474, 2756734187, 3204031479,
      3329325298,
    ]);
    rotr = (x, n) => (x >>> n) | (x << (32 - n));
    Sha256 = class {
      h = new Uint32Array([
        1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635,
        1541459225,
      ]);
      buffer = new Uint8Array(64);
      bufferLength = 0;
      byteCount = 0;
      w = new Uint32Array(64);
      update(chunk) {
        this.byteCount += chunk.byteLength;
        let offset = 0;
        if (this.bufferLength > 0) {
          const need = 64 - this.bufferLength;
          const take = Math.min(need, chunk.byteLength);
          this.buffer.set(chunk.subarray(0, take), this.bufferLength);
          this.bufferLength += take;
          offset = take;
          if (this.bufferLength === 64) {
            this.compress(this.buffer, 0);
            this.bufferLength = 0;
          }
        }
        while (chunk.byteLength - offset >= 64) {
          this.compress(chunk, offset);
          offset += 64;
        }
        if (offset < chunk.byteLength) {
          this.buffer.set(chunk.subarray(offset), 0);
          this.bufferLength = chunk.byteLength - offset;
        }
        return this;
      }
      hex() {
        const bitLength = this.byteCount * 8;
        const tail = new Uint8Array(this.bufferLength + 72);
        tail.set(this.buffer.subarray(0, this.bufferLength), 0);
        tail[this.bufferLength] = 128;
        let padded = this.bufferLength + 1;
        while (padded % 64 !== 56) padded += 1;
        const view = new DataView(tail.buffer, tail.byteOffset, padded + 8);
        view.setUint32(padded, Math.floor(bitLength / 4294967296));
        view.setUint32(padded + 4, bitLength >>> 0);
        for (let i = 0; i < padded + 8; i += 64) this.compress(tail, i);
        let out = "";
        for (let i = 0; i < 8; i += 1) out += this.h[i].toString(16).padStart(8, "0");
        return out;
      }
      compress(block, offset) {
        const w = this.w;
        for (let i = 0; i < 16; i += 1) {
          const j = offset + i * 4;
          w[i] =
            ((block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3]) >>> 0;
        }
        for (let i = 16; i < 64; i += 1) {
          const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
          const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
          w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
        }
        let [a, b, c, d, e, f, g, h] = [
          this.h[0],
          this.h[1],
          this.h[2],
          this.h[3],
          this.h[4],
          this.h[5],
          this.h[6],
          this.h[7],
        ];
        for (let i = 0; i < 64; i += 1) {
          const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
          const ch = (e & f) ^ (~e & g);
          const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
          const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
          const maj = (a & b) ^ (a & c) ^ (b & c);
          const temp2 = (S0 + maj) >>> 0;
          h = g;
          g = f;
          f = e;
          e = (d + temp1) >>> 0;
          d = c;
          c = b;
          b = a;
          a = (temp1 + temp2) >>> 0;
        }
        this.h[0] = (this.h[0] + a) >>> 0;
        this.h[1] = (this.h[1] + b) >>> 0;
        this.h[2] = (this.h[2] + c) >>> 0;
        this.h[3] = (this.h[3] + d) >>> 0;
        this.h[4] = (this.h[4] + e) >>> 0;
        this.h[5] = (this.h[5] + f) >>> 0;
        this.h[6] = (this.h[6] + g) >>> 0;
        this.h[7] = (this.h[7] + h) >>> 0;
      }
    };
    HASH_CHUNK_BYTES = 8 * 1024 * 1024;
  },
});

// ../../../src/lib/steam/autoimport/bunzip2.ts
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
  let run2 = 0;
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
        run2 = 0;
      }
      run2 += nextSym === SYMBOL_RUNA ? runPos : 2 * runPos;
      runPos <<= 1;
      continue;
    }
    if (runPos) {
      runPos = 0;
      if (dbufCount + run2 > dbufSize) throw new Bunzip2Error("DATA_ERROR");
      const uc2 = symToByte[mtfSymbol[0]];
      byteCount[uc2] += run2;
      while (run2--) dbuf[dbufCount++] = uc2;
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
function isCs2DemoHeader(head) {
  const magic = [80, 66, 68, 69, 77, 83, 50, 0];
  return head.length >= 8 && magic.every((v, i) => head[i] === v);
}
var Bunzip2Error,
  MAX_HUFCODE_BITS,
  MAX_SYMBOLS,
  SYMBOL_RUNA,
  SYMBOL_RUNB,
  MIN_GROUPS,
  MAX_GROUPS,
  GROUP_SIZE,
  BLOCK_MAGIC_HI,
  BLOCK_MAGIC_LO,
  EOS_MAGIC_HI,
  EOS_MAGIC_LO,
  CHUNK,
  CRC_TABLE,
  BitReader,
  ChunkWriter;
var init_bunzip2 = __esm({
  "../../../src/lib/steam/autoimport/bunzip2.ts"() {
    "use strict";
    Bunzip2Error = class extends Error {
      constructor(code2) {
        super(code2);
        this.code = code2;
        this.name = "Bunzip2Error";
      }
      code;
    };
    MAX_HUFCODE_BITS = 20;
    MAX_SYMBOLS = 258;
    SYMBOL_RUNA = 0;
    SYMBOL_RUNB = 1;
    MIN_GROUPS = 2;
    MAX_GROUPS = 6;
    GROUP_SIZE = 50;
    BLOCK_MAGIC_HI = 3227993;
    BLOCK_MAGIC_LO = 2511705;
    EOS_MAGIC_HI = 1536581;
    EOS_MAGIC_LO = 3690640;
    CHUNK = 4 * 1024 * 1024;
    CRC_TABLE = (() => {
      const t = new Uint32Array(256);
      for (let i = 0; i < 256; i += 1) {
        let c = i << 24;
        for (let k = 0; k < 8; k += 1) c = c & 2147483648 ? (c << 1) ^ 79764919 : c << 1;
        t[i] = c >>> 0;
      }
      return t;
    })();
    BitReader = class {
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
    ChunkWriter = class {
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
  },
});

// ../../../src/lib/importer/demoFile.ts
var demoFile_exports = {};
__export(demoFile_exports, {
  DemoFileError: () => DemoFileError,
  demoErrorCategory: () => demoErrorCategory,
  detectContainer: () => detectContainer,
  gunzip: () => gunzip,
  prepareDemoBytes: () => prepareDemoBytes,
});
function demoErrorCategory(code2) {
  switch (code2) {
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
function detectContainer(head) {
  if (isCs2DemoHeader(head)) return "dem";
  if (head[0] === 66 && head[1] === 90 && head[2] === 104) return "bzip2";
  if (head[0] === 31 && head[1] === 139) return "gzip";
  if (head[0] === 40 && head[1] === 181 && head[2] === 47 && head[3] === 253) return "zstd";
  if (head[0] === 80 && head[1] === 75 && head[2] === 3 && head[3] === 4) return "zip";
  return "unknown";
}
async function gunzip(bytes, max, opts = {}) {
  const deadline = opts.budgetMs !== void 0 ? performance.now() + opts.budgetMs : Infinity;
  if (typeof DecompressionStream === "undefined") throw new DemoFileError("UNSUPPORTED_ARCHIVE");
  if (opts.signal?.aborted) throw new DemoFileError("DECODE_CANCELLED");
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  let done = false;
  let cancelled = false;
  const onAbort = () => {
    cancelled = true;
    void reader.cancel().catch(() => void 0);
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
    if (!done && !cancelled) await reader.cancel().catch(() => void 0);
  }
  return chunks;
}
async function prepareDemoBytes(bytes, options) {
  try {
    const out = await normalizeDemo(bytes, {
      bunzip: options.bunzip,
      maxOutputBytes: options.maxOutputBytes ?? MAX_DEMO_SIZE_BYTES,
      hash: false,
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.minOutputBytes !== void 0 ? { minOutputBytes: options.minOutputBytes } : {}),
    });
    return { chunks: out.chunks, container: out.sourceFormat };
  } catch (error) {
    if (error instanceof NormalizeError) throw toDemoFileError(error);
    throw error;
  }
}
var DemoFileError;
var init_demoFile = __esm({
  "../../../src/lib/importer/demoFile.ts"() {
    "use strict";
    init_pipeline();
    init_bunzip2();
    init_normalizeDemo();
    DemoFileError = class extends Error {
      constructor(code2, detail) {
        super(code2);
        this.code = code2;
        this.detail = detail;
        this.name = "DemoFileError";
      }
      code;
      detail;
    };
  },
});

// ../../../src/lib/importer/workerRun.ts
function runDecodeWorker(make, message, transfer, opts) {
  if (opts.signal?.aborted) return Promise.reject(new WorkerRunError("DECODE_CANCELLED"));
  let worker;
  try {
    worker = make();
  } catch {
    return Promise.reject(new WorkerRunError("WORKER_UNAVAILABLE"));
  }
  return new Promise((resolve, reject) => {
    let started = false;
    let settled = false;
    const finish = (fn) => {
      if (settled) return;
      settled = true;
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      opts.signal?.removeEventListener("abort", onAbort);
      fn();
    };
    const onAbort = () => finish(() => reject(new WorkerRunError("DECODE_CANCELLED")));
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    worker.onmessage = (event) => {
      started = true;
      const m = event.data;
      if (m.type === "started") return;
      if (m.type === "progress") opts.onProgress?.(m.fraction);
      else if (m.type === "done")
        finish(() => resolve(m.meta ? { chunks: m.chunks, meta: m.meta } : { chunks: m.chunks }));
      else finish(() => reject(new WorkerRunError(m.code)));
    };
    worker.onerror = () =>
      finish(() =>
        reject(new WorkerRunError(started ? "DECOMPRESSION_FAILED" : "WORKER_UNAVAILABLE")),
      );
    worker.postMessage(message, transfer);
  });
}
var WorkerRunError;
var init_workerRun = __esm({
  "../../../src/lib/importer/workerRun.ts"() {
    "use strict";
    WorkerRunError = class extends Error {
      constructor(code2) {
        super(code2);
        this.code = code2;
        this.name = "WorkerRunError";
      }
      code;
    };
  },
});

// ../../../node_modules/fzstd/esm/index.mjs
var ab,
  u8,
  u16,
  i16,
  i32,
  slc,
  fill,
  cpw,
  ec,
  err,
  rb,
  b4,
  rzfh,
  msb,
  rfse,
  rhu,
  dllt,
  dmlt,
  doct,
  b2bl,
  llb,
  llbl,
  mlb,
  mlbl,
  dhu,
  dhu4,
  rzb,
  cct,
  Decompress;
var init_esm = __esm({
  "../../../node_modules/fzstd/esm/index.mjs"() {
    ab = ArrayBuffer;
    u8 = Uint8Array;
    u16 = Uint16Array;
    i16 = Int16Array;
    i32 = Int32Array;
    slc = function (v, s, e) {
      if (u8.prototype.slice) return u8.prototype.slice.call(v, s, e);
      if (s == null || s < 0) s = 0;
      if (e == null || e > v.length) e = v.length;
      var n = new u8(e - s);
      n.set(v.subarray(s, e));
      return n;
    };
    fill = function (v, n, s, e) {
      if (u8.prototype.fill) return u8.prototype.fill.call(v, n, s, e);
      if (s == null || s < 0) s = 0;
      if (e == null || e > v.length) e = v.length;
      for (; s < e; ++s) v[s] = n;
      return v;
    };
    cpw = function (v, t, s, e) {
      if (u8.prototype.copyWithin) return u8.prototype.copyWithin.call(v, t, s, e);
      if (s == null || s < 0) s = 0;
      if (e == null || e > v.length) e = v.length;
      while (s < e) {
        v[t++] = v[s++];
      }
    };
    ec = [
      "invalid zstd data",
      "window size too large (>2046MB)",
      "invalid block type",
      "FSE accuracy too high",
      "match distance too far back",
      "unexpected EOF",
    ];
    err = function (ind, msg, nt) {
      var e = new Error(msg || ec[ind]);
      e.code = ind;
      if (Error.captureStackTrace) Error.captureStackTrace(e, err);
      if (!nt) throw e;
      return e;
    };
    rb = function (d, b, n) {
      var i = 0,
        o = 0;
      for (; i < n; ++i) o |= d[b++] << (i << 3);
      return o;
    };
    b4 = function (d, b) {
      return (d[b] | (d[b + 1] << 8) | (d[b + 2] << 16) | (d[b + 3] << 24)) >>> 0;
    };
    rzfh = function (dat, w) {
      var n3 = dat[0] | (dat[1] << 8) | (dat[2] << 16);
      if (n3 == 3126568 && dat[3] == 253) {
        var flg = dat[4];
        var ss = (flg >> 5) & 1,
          cc = (flg >> 2) & 1,
          df = flg & 3,
          fcf = flg >> 6;
        if (flg & 8) err(0);
        var bt = 6 - ss;
        var db = df == 3 ? 4 : df;
        var di = rb(dat, bt, db);
        bt += db;
        var fsb = fcf ? 1 << fcf : ss;
        var fss = rb(dat, bt, fsb) + (fcf == 1 && 256);
        var ws = fss;
        if (!ss) {
          var wb = 1 << (10 + (dat[5] >> 3));
          ws = wb + (wb >> 3) * (dat[5] & 7);
        }
        if (ws > 2145386496) err(1);
        var buf = new u8((w == 1 ? fss || ws : w ? 0 : ws) + 12);
        ((buf[0] = 1), (buf[4] = 4), (buf[8] = 8));
        return {
          b: bt + fsb,
          y: 0,
          l: 0,
          d: di,
          w: w && w != 1 ? w : buf.subarray(12),
          e: ws,
          o: new i32(buf.buffer, 0, 3),
          u: fss,
          c: cc,
          m: Math.min(131072, ws),
        };
      } else if (((n3 >> 4) | (dat[3] << 20)) == 25481893) {
        return b4(dat, 4) + 8;
      }
      err(0);
    };
    msb = function (val) {
      var bits = 0;
      for (; 1 << bits <= val; ++bits);
      return bits - 1;
    };
    rfse = function (dat, bt, mal) {
      var tpos = (bt << 3) + 4;
      var al = (dat[bt] & 15) + 5;
      if (al > mal) err(3);
      var sz = 1 << al;
      var probs = sz,
        sym = -1,
        re = -1,
        i = -1,
        ht = sz;
      var buf = new ab(512 + (sz << 2));
      var freq = new i16(buf, 0, 256);
      var dstate = new u16(buf, 0, 256);
      var nstate = new u16(buf, 512, sz);
      var bb1 = 512 + (sz << 1);
      var syms = new u8(buf, bb1, sz);
      var nbits = new u8(buf, bb1 + sz);
      while (sym < 255 && probs > 0) {
        var bits = msb(probs + 1);
        var cbt = tpos >> 3;
        var msk = (1 << (bits + 1)) - 1;
        var val = ((dat[cbt] | (dat[cbt + 1] << 8) | (dat[cbt + 2] << 16)) >> (tpos & 7)) & msk;
        var msk1fb = (1 << bits) - 1;
        var msv = msk - probs - 1;
        var sval = val & msk1fb;
        if (sval < msv) ((tpos += bits), (val = sval));
        else {
          tpos += bits + 1;
          if (val > msk1fb) val -= msv;
        }
        freq[++sym] = --val;
        if (val == -1) {
          probs += val;
          syms[--ht] = sym;
        } else probs -= val;
        if (!val) {
          do {
            var rbt = tpos >> 3;
            re = ((dat[rbt] | (dat[rbt + 1] << 8)) >> (tpos & 7)) & 3;
            tpos += 2;
            sym += re;
          } while (re == 3);
        }
      }
      if (sym > 255 || probs) err(0);
      var sympos = 0;
      var sstep = (sz >> 1) + (sz >> 3) + 3;
      var smask = sz - 1;
      for (var s = 0; s <= sym; ++s) {
        var sf = freq[s];
        if (sf < 1) {
          dstate[s] = -sf;
          continue;
        }
        for (i = 0; i < sf; ++i) {
          syms[sympos] = s;
          do {
            sympos = (sympos + sstep) & smask;
          } while (sympos >= ht);
        }
      }
      if (sympos) err(0);
      for (i = 0; i < sz; ++i) {
        var ns = dstate[syms[i]]++;
        var nb = (nbits[i] = al - msb(ns));
        nstate[i] = (ns << nb) - sz;
      }
      return [
        (tpos + 7) >> 3,
        {
          b: al,
          s: syms,
          n: nbits,
          t: nstate,
        },
      ];
    };
    rhu = function (dat, bt) {
      var i = 0,
        wc = -1;
      var buf = new u8(292),
        hb = dat[bt];
      var hw = buf.subarray(0, 256);
      var rc = buf.subarray(256, 268);
      var ri = new u16(buf.buffer, 268);
      if (hb < 128) {
        var _a = rfse(dat, bt + 1, 6),
          ebt = _a[0],
          fdt = _a[1];
        bt += hb;
        var epos = ebt << 3;
        var lb = dat[bt];
        if (!lb) err(0);
        var st1 = 0,
          st2 = 0,
          btr1 = fdt.b,
          btr2 = btr1;
        var fpos = (++bt << 3) - 8 + msb(lb);
        for (;;) {
          fpos -= btr1;
          if (fpos < epos) break;
          var cbt = fpos >> 3;
          st1 += ((dat[cbt] | (dat[cbt + 1] << 8)) >> (fpos & 7)) & ((1 << btr1) - 1);
          hw[++wc] = fdt.s[st1];
          fpos -= btr2;
          if (fpos < epos) break;
          cbt = fpos >> 3;
          st2 += ((dat[cbt] | (dat[cbt + 1] << 8)) >> (fpos & 7)) & ((1 << btr2) - 1);
          hw[++wc] = fdt.s[st2];
          btr1 = fdt.n[st1];
          st1 = fdt.t[st1];
          btr2 = fdt.n[st2];
          st2 = fdt.t[st2];
        }
        if (++wc > 255) err(0);
      } else {
        wc = hb - 127;
        for (; i < wc; i += 2) {
          var byte = dat[++bt];
          hw[i] = byte >> 4;
          hw[i + 1] = byte & 15;
        }
        ++bt;
      }
      var wes = 0;
      for (i = 0; i < wc; ++i) {
        var wt = hw[i];
        if (wt > 11) err(0);
        wes += wt && 1 << (wt - 1);
      }
      var mb = msb(wes) + 1;
      var ts = 1 << mb;
      var rem = ts - wes;
      if (rem & (rem - 1)) err(0);
      hw[wc++] = msb(rem) + 1;
      for (i = 0; i < wc; ++i) {
        var wt = hw[i];
        ++rc[(hw[i] = wt && mb + 1 - wt)];
      }
      var hbuf = new u8(ts << 1);
      var syms = hbuf.subarray(0, ts),
        nb = hbuf.subarray(ts);
      ri[mb] = 0;
      for (i = mb; i > 0; --i) {
        var pv = ri[i];
        fill(nb, i, pv, (ri[i - 1] = pv + rc[i] * (1 << (mb - i))));
      }
      if (ri[0] != ts) err(0);
      for (i = 0; i < wc; ++i) {
        var bits = hw[i];
        if (bits) {
          var code2 = ri[bits];
          fill(syms, i, code2, (ri[bits] = code2 + (1 << (mb - bits))));
        }
      }
      return [
        bt,
        {
          n: nb,
          b: mb,
          s: syms,
        },
      ];
    };
    dllt = rfse(
      /* @__PURE__ */ new u8([
        81, 16, 99, 140, 49, 198, 24, 99, 12, 33, 196, 24, 99, 102, 102, 134, 70, 146, 4,
      ]),
      0,
      6,
    )[1];
    dmlt = rfse(
      /* @__PURE__ */ new u8([
        33, 20, 196, 24, 99, 140, 33, 132, 16, 66, 8, 33, 132, 16, 66, 8, 33, 68, 68, 68, 68, 68,
        68, 68, 68, 36, 9,
      ]),
      0,
      6,
    )[1];
    doct = rfse(
      /* @__PURE__ */ new u8([32, 132, 16, 66, 102, 70, 68, 68, 68, 68, 36, 73, 2]),
      0,
      5,
    )[1];
    b2bl = function (b, s) {
      var len = b.length,
        bl = new i32(len);
      for (var i = 0; i < len; ++i) {
        bl[i] = s;
        s += 1 << b[i];
      }
      return bl;
    };
    llb = /* @__PURE__ */ new u8(
      /* @__PURE__ */ new i32([0, 0, 0, 0, 16843009, 50528770, 134678020, 202050057, 269422093])
        .buffer,
      0,
      36,
    );
    llbl = /* @__PURE__ */ b2bl(llb, 0);
    mlb = /* @__PURE__ */ new u8(
      /* @__PURE__ */ new i32([
        0, 0, 0, 0, 0, 0, 0, 0, 16843009, 50528770, 117769220, 185207048, 252579084, 16,
      ]).buffer,
      0,
      53,
    );
    mlbl = /* @__PURE__ */ b2bl(mlb, 3);
    dhu = function (dat, out, hu) {
      var len = dat.length,
        ss = out.length,
        lb = dat[len - 1],
        msk = (1 << hu.b) - 1,
        eb = -hu.b;
      if (!lb) err(0);
      var st = 0,
        btr = hu.b,
        pos = (len << 3) - 8 + msb(lb) - btr,
        i = -1;
      for (; pos > eb && i < ss;) {
        var cbt = pos >> 3;
        var val = (dat[cbt] | (dat[cbt + 1] << 8) | (dat[cbt + 2] << 16)) >> (pos & 7);
        st = ((st << btr) | val) & msk;
        out[++i] = hu.s[st];
        pos -= btr = hu.n[st];
      }
      if (pos != eb || i + 1 != ss) err(0);
    };
    dhu4 = function (dat, out, hu) {
      var bt = 6;
      var ss = out.length,
        sz1 = (ss + 3) >> 2,
        sz2 = sz1 << 1,
        sz3 = sz1 + sz2;
      dhu(dat.subarray(bt, (bt += dat[0] | (dat[1] << 8))), out.subarray(0, sz1), hu);
      dhu(dat.subarray(bt, (bt += dat[2] | (dat[3] << 8))), out.subarray(sz1, sz2), hu);
      dhu(dat.subarray(bt, (bt += dat[4] | (dat[5] << 8))), out.subarray(sz2, sz3), hu);
      dhu(dat.subarray(bt), out.subarray(sz3), hu);
    };
    rzb = function (dat, st, out) {
      var _a;
      var bt = st.b;
      var b0 = dat[bt],
        btype = (b0 >> 1) & 3;
      st.l = b0 & 1;
      var sz = (b0 >> 3) | (dat[bt + 1] << 5) | (dat[bt + 2] << 13);
      var ebt = (bt += 3) + sz;
      if (btype == 1) {
        if (bt >= dat.length) return;
        st.b = bt + 1;
        if (out) {
          fill(out, dat[bt], st.y, (st.y += sz));
          return out;
        }
        return fill(new u8(sz), dat[bt]);
      }
      if (ebt > dat.length) return;
      if (btype == 0) {
        st.b = ebt;
        if (out) {
          out.set(dat.subarray(bt, ebt), st.y);
          st.y += sz;
          return out;
        }
        return slc(dat, bt, ebt);
      }
      if (btype == 2) {
        var b3 = dat[bt],
          lbt = b3 & 3,
          sf = (b3 >> 2) & 3;
        var lss = b3 >> 4,
          lcs = 0,
          s4 = 0;
        if (lbt < 2) {
          if (sf & 1) lss |= (dat[++bt] << 4) | (sf & 2 && dat[++bt] << 12);
          else lss = b3 >> 3;
        } else {
          s4 = sf;
          if (sf < 2) ((lss |= (dat[++bt] & 63) << 4), (lcs = (dat[bt] >> 6) | (dat[++bt] << 2)));
          else if (sf == 2)
            ((lss |= (dat[++bt] << 4) | ((dat[++bt] & 3) << 12)),
              (lcs = (dat[bt] >> 2) | (dat[++bt] << 6)));
          else
            ((lss |= (dat[++bt] << 4) | ((dat[++bt] & 63) << 12)),
              (lcs = (dat[bt] >> 6) | (dat[++bt] << 2) | (dat[++bt] << 10)));
        }
        ++bt;
        var buf = out ? out.subarray(st.y, st.y + st.m) : new u8(st.m);
        var spl = buf.length - lss;
        if (lbt == 0) buf.set(dat.subarray(bt, (bt += lss)), spl);
        else if (lbt == 1) fill(buf, dat[bt++], spl);
        else {
          var hu = st.h;
          if (lbt == 2) {
            var hud = rhu(dat, bt);
            lcs += bt - (bt = hud[0]);
            st.h = hu = hud[1];
          } else if (!hu) err(0);
          (s4 ? dhu4 : dhu)(dat.subarray(bt, (bt += lcs)), buf.subarray(spl), hu);
        }
        var ns = dat[bt++];
        if (ns) {
          if (ns == 255) ns = (dat[bt++] | (dat[bt++] << 8)) + 32512;
          else if (ns > 127) ns = ((ns - 128) << 8) | dat[bt++];
          var scm = dat[bt++];
          if (scm & 3) err(0);
          var dts = [dmlt, doct, dllt];
          for (var i = 2; i > -1; --i) {
            var md = (scm >> ((i << 1) + 2)) & 3;
            if (md == 1) {
              var rbuf = new u8([0, 0, dat[bt++]]);
              dts[i] = {
                s: rbuf.subarray(2, 3),
                n: rbuf.subarray(0, 1),
                t: new u16(rbuf.buffer, 0, 1),
                b: 0,
              };
            } else if (md == 2) {
              ((_a = rfse(dat, bt, 9 - (i & 1))), (bt = _a[0]), (dts[i] = _a[1]));
            } else if (md == 3) {
              if (!st.t) err(0);
              dts[i] = st.t[i];
            }
          }
          var _b = (st.t = dts),
            mlt = _b[0],
            oct = _b[1],
            llt = _b[2];
          var lb = dat[ebt - 1];
          if (!lb) err(0);
          var spos = (ebt << 3) - 8 + msb(lb) - llt.b,
            cbt = spos >> 3,
            oubt = 0;
          var lst = ((dat[cbt] | (dat[cbt + 1] << 8)) >> (spos & 7)) & ((1 << llt.b) - 1);
          cbt = (spos -= oct.b) >> 3;
          var ost = ((dat[cbt] | (dat[cbt + 1] << 8)) >> (spos & 7)) & ((1 << oct.b) - 1);
          cbt = (spos -= mlt.b) >> 3;
          var mst = ((dat[cbt] | (dat[cbt + 1] << 8)) >> (spos & 7)) & ((1 << mlt.b) - 1);
          for (++ns; --ns;) {
            var llc = llt.s[lst];
            var lbtr = llt.n[lst];
            var mlc = mlt.s[mst];
            var mbtr = mlt.n[mst];
            var ofc = oct.s[ost];
            var obtr = oct.n[ost];
            cbt = (spos -= ofc) >> 3;
            var ofp = 1 << ofc;
            var off =
              ofp +
              (((dat[cbt] | (dat[cbt + 1] << 8) | (dat[cbt + 2] << 16) | (dat[cbt + 3] << 24)) >>>
                (spos & 7)) &
                (ofp - 1));
            cbt = (spos -= mlb[mlc]) >> 3;
            var ml =
              mlbl[mlc] +
              (((dat[cbt] | (dat[cbt + 1] << 8) | (dat[cbt + 2] << 16)) >> (spos & 7)) &
                ((1 << mlb[mlc]) - 1));
            cbt = (spos -= llb[llc]) >> 3;
            var ll =
              llbl[llc] +
              (((dat[cbt] | (dat[cbt + 1] << 8) | (dat[cbt + 2] << 16)) >> (spos & 7)) &
                ((1 << llb[llc]) - 1));
            cbt = (spos -= lbtr) >> 3;
            lst =
              llt.t[lst] + (((dat[cbt] | (dat[cbt + 1] << 8)) >> (spos & 7)) & ((1 << lbtr) - 1));
            cbt = (spos -= mbtr) >> 3;
            mst =
              mlt.t[mst] + (((dat[cbt] | (dat[cbt + 1] << 8)) >> (spos & 7)) & ((1 << mbtr) - 1));
            cbt = (spos -= obtr) >> 3;
            ost =
              oct.t[ost] + (((dat[cbt] | (dat[cbt + 1] << 8)) >> (spos & 7)) & ((1 << obtr) - 1));
            if (off > 3) {
              st.o[2] = st.o[1];
              st.o[1] = st.o[0];
              st.o[0] = off -= 3;
            } else {
              var idx = off - (ll != 0);
              if (idx) {
                off = idx == 3 ? st.o[0] - 1 : st.o[idx];
                if (idx > 1) st.o[2] = st.o[1];
                st.o[1] = st.o[0];
                st.o[0] = off;
              } else off = st.o[0];
            }
            for (var i = 0; i < ll; ++i) {
              buf[oubt + i] = buf[spl + i];
            }
            ((oubt += ll), (spl += ll));
            var stin = oubt - off;
            if (stin < 0) {
              var len = -stin;
              var bs = st.e + stin;
              if (len > ml) len = ml;
              for (var i = 0; i < len; ++i) {
                buf[oubt + i] = st.w[bs + i];
              }
              ((oubt += len), (ml -= len), (stin = 0));
            }
            for (var i = 0; i < ml; ++i) {
              buf[oubt + i] = buf[stin + i];
            }
            oubt += ml;
          }
          if (oubt != spl) {
            while (spl < buf.length) {
              buf[oubt++] = buf[spl++];
            }
          } else oubt = buf.length;
          if (out) st.y += oubt;
          else buf = slc(buf, 0, oubt);
        } else if (out) {
          st.y += lss;
          if (spl) {
            for (var i = 0; i < lss; ++i) {
              buf[i] = buf[spl + i];
            }
          }
        } else if (spl) buf = slc(buf, spl);
        st.b = ebt;
        return buf;
      }
      err(2);
    };
    cct = function (bufs, ol) {
      if (bufs.length == 1) return bufs[0];
      var buf = new u8(ol);
      for (var i = 0, b = 0; i < bufs.length; ++i) {
        var chk = bufs[i];
        buf.set(chk, b);
        b += chk.length;
      }
      return buf;
    };
    Decompress = /* @__PURE__ */ (function () {
      function Decompress2(ondata) {
        this.ondata = ondata;
        this.c = [];
        this.l = 0;
        this.z = 0;
      }
      Decompress2.prototype.push = function (chunk, final) {
        if (typeof this.s == "number") {
          var sub = Math.min(chunk.length, this.s);
          chunk = chunk.subarray(sub);
          this.s -= sub;
        }
        var sl = chunk.length;
        var ncs = sl + this.l;
        if (!this.s) {
          if (final) {
            if (!ncs) {
              this.ondata(new u8(0), true);
              return;
            }
            if (ncs < 5) err(5);
          } else if (ncs < 18) {
            this.c.push(chunk);
            this.l = ncs;
            return;
          }
          if (this.l) {
            this.c.push(chunk);
            chunk = cct(this.c, ncs);
            this.c = [];
            this.l = 0;
          }
          if (typeof (this.s = rzfh(chunk)) == "number") return this.push(chunk, final);
        }
        if (typeof this.s != "number") {
          if (ncs < (this.z || 3)) {
            if (final) err(5);
            this.c.push(chunk);
            this.l = ncs;
            return;
          }
          if (this.l) {
            this.c.push(chunk);
            chunk = cct(this.c, ncs);
            this.c = [];
            this.l = 0;
          }
          if (
            !this.z &&
            ncs <
              (this.z =
                chunk[this.s.b] & 2
                  ? 4
                  : 3 +
                    ((chunk[this.s.b] >> 3) |
                      (chunk[this.s.b + 1] << 5) |
                      (chunk[this.s.b + 2] << 13)))
          ) {
            if (final) err(5);
            this.c.push(chunk);
            this.l = ncs;
            return;
          } else this.z = 0;
          for (;;) {
            var blk = rzb(chunk, this.s);
            if (!blk) {
              if (final) err(5);
              var adc = chunk.subarray(this.s.b);
              this.s.b = 0;
              (this.c.push(adc), (this.l += adc.length));
              return;
            } else {
              this.ondata(blk, false);
              cpw(this.s.w, 0, blk.length);
              this.s.w.set(blk, this.s.w.length - blk.length);
            }
            if (this.s.l) {
              var rest = chunk.subarray(this.s.b);
              this.s = this.s.c * 4;
              this.push(rest, final);
              return;
            }
          }
        } else if (final) err(5);
      };
      return Decompress2;
    })();
  },
});

// ../../../src/lib/importer/xxh64.ts
function mul32(a, b) {
  const a0 = a & 65535;
  const a1 = a >>> 16;
  const b0 = b & 65535;
  const b1 = b >>> 16;
  const mid = a1 * b0 + a0 * b1;
  const low = a0 * b0 + (mid % 65536) * 65536;
  const hi = a1 * b1 + Math.floor(mid / 65536) + Math.floor(low / TWO32);
  return [(hi % TWO32) >>> 0, (low % TWO32) >>> 0];
}
function mul(a, b) {
  const [h, l] = mul32(a[1], b[1]);
  return [(h + Math.imul(a[0], b[1]) + Math.imul(a[1], b[0])) >>> 0, l];
}
function add(a, b) {
  const lo = a[1] + b[1];
  return [(a[0] + b[0] + (lo >= TWO32 ? 1 : 0)) >>> 0, lo >>> 0];
}
function xor(a, b) {
  return [(a[0] ^ b[0]) >>> 0, (a[1] ^ b[1]) >>> 0];
}
function rotl(a, r) {
  let [h, l] = a;
  if (r >= 32) {
    [h, l] = [l, h];
    r -= 32;
  }
  if (r === 0) return [h, l];
  return [((h << r) | (l >>> (32 - r))) >>> 0, ((l << r) | (h >>> (32 - r))) >>> 0];
}
function shr(a, s) {
  if (s >= 32) return [0, a[0] >>> (s - 32)];
  return [a[0] >>> s, ((a[1] >>> s) | (a[0] << (32 - s))) >>> 0];
}
function round(acc, input) {
  return mul(rotl(add(acc, mul(input, P2)), 31), P1);
}
function mergeRound(acc, val) {
  return add(mul(xor(acc, round([0, 0], val)), P1), P4);
}
var P1, P2, P3, P4, P5, TWO32, u32, u64, Xxh64;
var init_xxh64 = __esm({
  "../../../src/lib/importer/xxh64.ts"() {
    "use strict";
    P1 = [2654435761, 2246822535];
    P2 = [3266489917, 668265295];
    P3 = [374761393, 2654435833];
    P4 = [2246822519, 3266489955];
    P5 = [668265263, 374761413];
    TWO32 = 4294967296;
    u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
    u64 = (b, o) => [u32(b, o + 4), u32(b, o)];
    Xxh64 = class {
      v1 = add(P1, P2);
      v2 = [P2[0], P2[1]];
      v3 = [0, 0];
      v4 = [1640531534, 2048144761];
      // 0 - P1 (mod 2^64)
      buf = new Uint8Array(32);
      bufLen = 0;
      total = 0;
      update(data) {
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
      stripe(b, o) {
        this.v1 = round(this.v1, u64(b, o));
        this.v2 = round(this.v2, u64(b, o + 8));
        this.v3 = round(this.v3, u64(b, o + 16));
        this.v4 = round(this.v4, u64(b, o + 24));
      }
      /** Full 64-bit digest as [hi, lo]. */
      digest() {
        let h;
        if (this.total >= 32) {
          h = add(
            add(rotl(this.v1, 1), rotl(this.v2, 7)),
            add(rotl(this.v3, 12), rotl(this.v4, 18)),
          );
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
          h = xor(h, mul([0, b[i]], P5));
          h = mul(rotl(h, 11), P1);
        }
        h = mul(xor(h, shr(h, 33)), P2);
        h = mul(xor(h, shr(h, 29)), P3);
        return xor(h, shr(h, 32));
      }
      /** Low 32 bits, the value a Zstandard frame stores as its content checksum. */
      low32() {
        return this.digest()[1];
      }
      hex() {
        const [hi, lo] = this.digest();
        return hi.toString(16).padStart(8, "0") + lo.toString(16).padStart(8, "0");
      }
    };
  },
});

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
var init_yieldTask = __esm({
  "../../../src/lib/importer/yieldTask.ts"() {
    "use strict";
  },
});

// ../../../src/lib/importer/zstdDecode.ts
function readBlock(input, p) {
  if (p + 3 > input.length) throw new ZstdDecodeError("UNEXPECTED_INPUT_EOF");
  const h = input[p] | (input[p + 1] << 8) | (input[p + 2] << 16);
  const type = (h >> 1) & 3;
  const size = h >>> 3;
  if (type === 3) throw new ZstdDecodeError("ZSTD_RESERVED_BLOCK");
  if (size > BLOCK_MAX) throw new ZstdDecodeError("ZSTD_BLOCK_TOO_LARGE");
  const end = p + 3 + (type === 1 ? 1 : size);
  if (end > input.length) throw new ZstdDecodeError("UNEXPECTED_INPUT_EOF");
  return { end, type, size, last: (h & 1) === 1 };
}
function* walkFrames(input) {
  const frames = [];
  let p = 0;
  let sincePause = 0;
  let copyWork = 0;
  const need = (n) => {
    if (p + n > input.length) throw new ZstdDecodeError("UNEXPECTED_INPUT_EOF");
  };
  while (p < input.length) {
    if (frames.length >= MAX_ZSTD_FRAMES) throw new ZstdDecodeError("ZSTD_TOO_MANY_FRAMES");
    const start = p;
    need(4);
    const magic = u322(input, p);
    p += 4;
    if ((magic & 4294967280) >>> 0 === 407710288) {
      need(4);
      const size = u322(input, p);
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
      throw new ZstdDecodeError("DECOMPRESSION_FAILED");
    }
    need(1);
    const fhd = input[p++];
    if (fhd & 8) throw new ZstdDecodeError("ZSTD_RESERVED_BIT");
    const fcsFlag = fhd >> 6;
    const single = (fhd >> 5) & 1;
    const checksumFlag = ((fhd >> 2) & 1) === 1;
    const dictBytes = [0, 1, 2, 4][fhd & 3];
    let windowSize = 0;
    if (!single) {
      need(1);
      const wd = input[p++];
      const base = 2 ** (10 + (wd >> 3));
      windowSize = base + (base / 8) * (wd & 7);
    }
    need(dictBytes);
    p += dictBytes;
    const fcsBytes = fcsFlag === 0 ? single : 1 << fcsFlag;
    need(fcsBytes);
    let contentSize = null;
    if (fcsBytes) {
      let v = 0;
      for (let i = fcsBytes - 1; i >= 0; i -= 1) v = v * 256 + input[p + i];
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
    let checksum = null;
    if (checksumFlag) {
      need(4);
      checksum = u322(input, p);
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
function scanZstdFrames(input) {
  const it = walkFrames(input);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}
async function scanZstdFramesAsync(input, opts = {}) {
  if (opts.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
  const late = () => opts.deadline !== void 0 && performance.now() > opts.deadline;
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
async function decodeZstd(input, options) {
  const doYield = options.yieldBetweenSlices !== false;
  const deadline = options.budgetMs !== void 0 ? performance.now() + options.budgetMs : void 0;
  const checkDeadline = () => {
    if (deadline !== void 0 && performance.now() > deadline)
      throw new ZstdDecodeError("DECODE_TIMEOUT");
  };
  const frames = doYield
    ? await scanZstdFramesAsync(input, {
        ...(options.signal ? { signal: options.signal } : {}),
        ...(options.onScanPause ? { onPause: options.onScanPause } : {}),
        ...(deadline !== void 0 ? { deadline } : {}),
      })
    : scanZstdFrames(input);
  if (options.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
  checkDeadline();
  const cap = options.maxOutputBytes;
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
var ZstdDecodeError,
  MAGIC,
  BLOCK_MAX,
  MAX_ZSTD_FRAMES,
  SCAN_PAUSE_BLOCKS,
  PIECE_OUTPUT_BUDGET,
  MAX_ZSTD_WINDOW,
  MAX_ZSTD_COPY_WORK,
  PIECE_COPY_WORK,
  u322,
  ChunkSink;
var init_zstdDecode = __esm({
  "../../../src/lib/importer/zstdDecode.ts"() {
    "use strict";
    init_esm();
    init_xxh64();
    init_yieldTask();
    ZstdDecodeError = class extends Error {
      constructor(code2) {
        super(code2);
        this.code = code2;
        this.name = "ZstdDecodeError";
      }
      code;
    };
    MAGIC = 4247762216;
    BLOCK_MAX = 128 * 1024;
    MAX_ZSTD_FRAMES = 65536;
    SCAN_PAUSE_BLOCKS = 16384;
    PIECE_OUTPUT_BUDGET = 4 * 1024 * 1024;
    MAX_ZSTD_WINDOW = 128 * 1024 * 1024;
    MAX_ZSTD_COPY_WORK = 256 * 1024 ** 3;
    PIECE_COPY_WORK = 4 * 1024 ** 3;
    u322 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
    ChunkSink = class {
      done = [];
      cur = new Uint8Array(0);
      used = 0;
      write(chunk) {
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
      finish() {
        if (this.used) this.done.push(this.cur.subarray(0, this.used));
        this.cur = new Uint8Array(0);
        this.used = 0;
        return this.done;
      }
    };
  },
});

// ../../../src/lib/importer/zstdWorker.ts
async function decompressZstd(input, call) {
  const make = call.makeWorker === void 0 ? defaultWorker() : call.makeWorker;
  if (make) {
    try {
      const copy = input.slice().buffer;
      const r = await runDecodeWorker(
        make,
        {
          input: copy,
          maxOutputBytes: call.maxOutputBytes,
          ...(call.budgetMs !== void 0 ? { budgetMs: call.budgetMs } : {}),
        },
        [copy],
        {
          ...(call.signal ? { signal: call.signal } : {}),
          ...(call.onProgress ? { onProgress: call.onProgress } : {}),
        },
      );
      return {
        chunks: r.chunks,
        integrity: r.meta?.["integrity"] ?? "UNVERIFIED",
      };
    } catch (error) {
      if (!(error instanceof WorkerRunError) || error.code !== "WORKER_UNAVAILABLE")
        throw new ZstdDecodeError(
          error instanceof WorkerRunError ? error.code : "DECOMPRESSION_FAILED",
        );
    }
  }
  const out = await decodeZstd(input, {
    maxOutputBytes: call.maxOutputBytes,
    ...(call.budgetMs !== void 0 ? { budgetMs: call.budgetMs } : {}),
    ...(call.signal ? { signal: call.signal } : {}),
    ...(call.onProgress ? { onProgress: call.onProgress } : {}),
  });
  return { chunks: out.chunks, integrity: out.integrity };
}
var defaultWorker;
var init_zstdWorker = __esm({
  "../../../src/lib/importer/zstdWorker.ts"() {
    "use strict";
    init_workerRun();
    init_zstdDecode();
    defaultWorker = () =>
      typeof Worker === "undefined"
        ? null
        : () =>
            new Worker(new URL("./zstd.worker.ts", import.meta.url), {
              type: "module",
            });
  },
});

// ../../../src/lib/importer/normalizeDemo.ts
function detectFormat(head) {
  if (!head.length) return "empty";
  if (isCs2DemoHeader(head)) return "dem";
  if (startsWith(head, [66, 90, 104])) return "bzip2";
  if (startsWith(head, [40, 181, 47, 253])) return "zstd";
  if (
    head.length >= 4 &&
    (head[0] & 240) === 80 &&
    head[1] === 42 &&
    head[2] === 77 &&
    head[3] === 24
  )
    return "zstd";
  if (startsWith(head, [31, 139])) return "gzip";
  if (startsWith(head, [80, 75, 3, 4]) || startsWith(head, [80, 75, 5, 6])) return "zip";
  if (startsWith(head, [82, 97, 114, 33, 26, 7])) return "rar";
  if (startsWith(head, [55, 122, 188, 175, 39, 28])) return "7z";
  if (looksLikeText(head)) return "html";
  return "unknown";
}
function looksLikeText(head) {
  let i = startsWith(head, [239, 187, 191]) ? 3 : 0;
  while (i < head.length && (head[i] === 32 || head[i] === 9 || head[i] === 10 || head[i] === 13))
    i += 1;
  const c = head[i];
  return c === 60 || c === 123 || c === 91;
}
function readI32(chunks, offset) {
  const b = new Uint8Array(4);
  let pos = 0;
  let filled = 0;
  for (const c of chunks) {
    if (filled === 4) break;
    const end = pos + c.length;
    while (filled < 4 && offset + filled < end) {
      if (offset + filled >= pos) b[filled] = c[offset + filled - pos];
      filled += 1;
    }
    pos = end;
  }
  return new DataView(b.buffer).getInt32(0, true);
}
function headOf(chunks, n) {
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
function decoderCode(error) {
  if (error && typeof error === "object" && "code" in error) {
    const c = error.code;
    if (typeof c === "string" && /^[A-Z0-9_]{2,48}$/.test(c)) return c;
  }
  return void 0;
}
async function normalizeDemo(input, options) {
  const now = options.now ?? (() => Date.now());
  const started = now();
  const maxIn = options.maxCompressedBytes ?? MAX_COMPRESSED_BYTES;
  const maxOut = options.maxOutputBytes ?? MAX_DEMO_SIZE_BYTES;
  const minOut = options.minOutputBytes ?? MIN_DEMO_SIZE_BYTES;
  const ratio = options.maxExpansionRatio ?? MAX_EXPANSION_RATIO;
  const timeoutMs = options.timeoutMs ?? NORMALIZE_TIMEOUT_MS;
  const format = detectFormat(input.subarray(0, 16));
  const fail = (code2, stage, detail) => new NormalizeError(code2, stage, format, detail);
  if (options.signal?.aborted) throw fail("NORMALIZE_CANCELLED", "detect");
  if (format === "empty") throw fail("EMPTY_FILE", "detect");
  if (format === "zip" || format === "rar" || format === "7z")
    throw fail("UNSUPPORTED_ARCHIVE", "detect");
  if (format === "html") throw fail("HTML_RESPONSE", "detect");
  if (format === "unknown") throw fail("NOT_A_CS2_DEMO", "detect");
  if (format !== "dem" && input.length > maxIn) throw fail("INPUT_TOO_LARGE", "detect");
  const ratioCap = format === "dem" ? Infinity : input.length * ratio;
  const cap = Math.min(maxOut, ratioCap);
  const overCap = () =>
    cap < maxOut
      ? fail("EXPANSION_RATIO_EXCEEDED", "decompress")
      : fail("OUTPUT_TOO_LARGE", "decompress");
  const ctl = new AbortController();
  let stopReason = null;
  const stop = (why) => {
    if (stopReason) return;
    stopReason = why;
    ctl.abort();
  };
  const onExternalAbort = () => stop("cancel");
  options.signal?.addEventListener("abort", onExternalAbort, { once: true });
  const timer = setTimeout(() => stop("timeout"), timeoutMs);
  const deadlineAt = performance.now() + timeoutMs;
  const budget = () => Math.max(0, deadlineAt - performance.now());
  const stopped = () =>
    stopReason === "timeout"
      ? fail("NORMALIZE_TIMEOUT", "decompress")
      : fail("NORMALIZE_CANCELLED", "decompress");
  let integrity = "NONE";
  const progress = options.onProgress ?? (() => void 0);
  const decode = async () => {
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
        const chunks2 = await gunzip(input, cap, { signal: ctl.signal, budgetMs: budget() });
        integrity = "TRAILER_VERIFIED";
        return chunks2;
      }
      case "bzip2": {
        const chunks2 = await options.bunzip(input, progress, cap, ctl.signal, budget());
        integrity = "CRC_VERIFIED";
        return chunks2;
      }
    }
  };
  const guard = new Promise((_, reject) => {
    ctl.signal.addEventListener("abort", () => reject(stopped()), { once: true });
  });
  guard.catch(() => void 0);
  let chunks;
  try {
    chunks = await Promise.race([decode(), guard]);
  } catch (error) {
    if (stopReason) throw stopped();
    if (error instanceof NormalizeError) throw error;
    const code2 = decoderCode(error);
    if (code2 === "OUTPUT_TOO_LARGE") throw overCap();
    if (code2 === "CRC_MISMATCH") throw fail("CRC_MISMATCH", "decompress", code2);
    if (code2 === "ZSTD_CHECKSUM_MISMATCH") throw fail("CHECKSUM_MISMATCH", "decompress", code2);
    if (code2 === "ZSTD_CONTENT_SIZE_MISMATCH")
      throw fail("CONTENT_SIZE_MISMATCH", "decompress", code2);
    if (code2 === "UNEXPECTED_INPUT_EOF") throw fail("TRUNCATED_DEMO", "decompress", code2);
    if (code2 === "DECODE_TIMEOUT" || code2 === "DEMO_TIMEOUT")
      throw fail("NORMALIZE_TIMEOUT", "decompress", code2);
    if (
      code2 === "ZSTD_TOO_MANY_FRAMES" ||
      code2 === "ZSTD_WINDOW_TOO_LARGE" ||
      code2 === "ZSTD_DECODE_WORK_EXCEEDED"
    )
      throw fail("ZSTD_LIMIT_EXCEEDED", "decompress", code2);
    if (code2 === "DECODE_CANCELLED") throw fail("NORMALIZE_CANCELLED", "decompress", code2);
    throw fail("DECOMPRESSION_FAILED", "decompress", code2);
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onExternalAbort);
    if (!stopReason) ctl.abort();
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
  let sha256 = null;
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
function toDemoFileError(error) {
  const detail = error.detail ? `${error.code}:${error.detail}` : error.code;
  const make = (code2) => new DemoFileError(code2, detail);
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
var NORMALIZER_VERSION,
  MAX_COMPRESSED_BYTES,
  MAX_EXPANSION_RATIO,
  NORMALIZE_TIMEOUT_MS,
  NormalizeError,
  startsWith;
var init_normalizeDemo = __esm({
  "../../../src/lib/importer/normalizeDemo.ts"() {
    "use strict";
    init_pipeline();
    init_sha256();
    init_bunzip2();
    init_demoFile();
    init_zstdWorker();
    NORMALIZER_VERSION = "1.1.2";
    MAX_COMPRESSED_BYTES = MAX_DEMO_SIZE_BYTES;
    MAX_EXPANSION_RATIO = 16;
    NORMALIZE_TIMEOUT_MS = 18e4;
    NormalizeError = class extends Error {
      constructor(code2, stage, format, detail) {
        super(code2);
        this.code = code2;
        this.stage = stage;
        this.format = format;
        this.detail = detail;
        this.name = "NormalizeError";
      }
      code;
      stage;
      format;
      detail;
    };
    startsWith = (b, sig) => b.length >= sig.length && sig.every((v, i) => b[i] === v);
  },
});

// physical.ts
init_normalizeDemo();
init_xxh64();
init_zstdWorker();

// ../../../src/lib/steam/autoimport/decompress.ts
init_pipeline();
init_workerRun();
init_yieldTask();
init_bunzip2();
var defaultWorker2 = () =>
  typeof Worker === "undefined"
    ? null
    : () =>
        new Worker(new URL("./bunzip2.worker.ts", import.meta.url), {
          type: "module",
        });
async function decompressReplay(
  input,
  onProgress,
  maxOutputBytes = MAX_DEMO_SIZE_BYTES,
  signal,
  budgetMs,
  makeWorker = void 0,
) {
  const cap = Math.min(maxOutputBytes, MAX_DEMO_SIZE_BYTES);
  const deadline = budgetMs !== void 0 ? performance.now() + budgetMs : Infinity;
  const make = makeWorker === void 0 ? defaultWorker2() : makeWorker;
  if (make) {
    try {
      const copy = input.slice().buffer;
      const msg = {
        input: copy,
        maxOutputBytes: cap,
        ...(budgetMs !== void 0 ? { budgetMs } : {}),
      };
      const r = await runDecodeWorker(make, msg, [copy], {
        ...(signal ? { signal } : {}),
        ...(onProgress ? { onProgress } : {}),
      });
      return r.chunks;
    } catch (error) {
      if (!(error instanceof WorkerRunError)) throw error;
      if (error.code !== "WORKER_UNAVAILABLE") {
        if (error.code === "DECODE_CANCELLED" || error.code === "DECODE_TIMEOUT") throw error;
        throw new Bunzip2Error(error.code);
      }
    }
  }
  const total = input.byteLength || 1;
  return bunzip2(input, {
    maxOutputBytes: cap,
    onBlock: async ({ inputBytes }) => {
      onProgress?.(inputBytes / total);
      await yieldTask();
      if (signal?.aborted) throw new WorkerRunError("DECODE_CANCELLED");
      if (performance.now() > deadline) throw new WorkerRunError("DECODE_TIMEOUT");
    },
  });
}

// ../../../src/test-fixtures/syntheticDemo.ts
var SIMULATED_DEMO_DEFAULT_BYTES = 96 * 1024;
function syntheticDemo(size = SIMULATED_DEMO_DEFAULT_BYTES, seed = 1) {
  if (size < 32) throw new Error("syntheticDemo: size < 32");
  const out = new Uint8Array(size);
  out.set([80, 66, 68, 69, 77, 83, 50, 0]);
  const view = new DataView(out.buffer);
  view.setInt32(8, size - 18, true);
  view.setInt32(12, size - 23, true);
  let x = seed >>> 0 || 1;
  for (let i = 16; i < size; i += 1) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = (x & 15) + 32;
  }
  return out;
}

// physical.ts
var results = [];
var code = (e) => e.code ?? String(e);
var PRELUDE = `
const __hb = new BroadcastChannel("normalizer-heartbeat");
const __post = self.postMessage.bind(self);
self.postMessage = (m, t) => { try { __hb.postMessage(m && m.type); } catch {} return __post(m, t); };
`;
function zstdRawFrame(payload, blockSize = 128 * 1024) {
  const blocks = Math.ceil(payload.length / blockSize);
  const out = new Uint8Array(6 + blocks * 3 + payload.length + 4);
  out.set([40, 181, 47, 253, 4, 88]);
  let o = 6;
  for (let b = 0; b < blocks; b += 1) {
    const chunk = payload.subarray(b * blockSize, Math.min((b + 1) * blockSize, payload.length));
    const h = (chunk.length << 3) | (b === blocks - 1 ? 1 : 0);
    out.set([h & 255, (h >> 8) & 255, (h >> 16) & 255], o);
    out.set(chunk, o + 3);
    o += 3 + chunk.length;
  }
  new DataView(out.buffer).setUint32(o, new Xxh64().update(payload).low32(), true);
  return out;
}
function manyBlocksFrame(demo, empty) {
  const parts = Math.ceil(demo.length / 1024);
  const out = new Uint8Array(6 + parts * 3 + demo.length + empty * 3);
  out.set([40, 181, 47, 253, 0, 0]);
  let o = 6;
  for (let i = 0; i < parts; i += 1) {
    const chunk = demo.subarray(i * 1024, (i + 1) * 1024);
    const h = chunk.length << 3;
    out.set([h & 255, (h >> 8) & 255, (h >> 16) & 255], o);
    out.set(chunk, o + 3);
    o += 3 + chunk.length;
  }
  out[out.length - 3] = 1;
  return out;
}
async function run(base, workerCode) {
  results.length = 0;
  const zUrl = URL.createObjectURL(
    new Blob([PRELUDE + workerCode.zstd], { type: "text/javascript" }),
  );
  const bUrl = URL.createObjectURL(
    new Blob([PRELUDE + workerCode.bzip2], { type: "text/javascript" }),
  );
  const zstdWorker = () => new Worker(zUrl, { type: "module" });
  const bz2Worker = () => new Worker(bUrl, { type: "module" });
  const bunzip = (b, p, cap, s, budgetMs) => decompressReplay(b, p, cap, s, budgetMs, bz2Worker);
  const zstd = (b, c) => decompressZstd(b, { ...c, makeWorker: zstdWorker });
  const hb = new BroadcastChannel("normalizer-heartbeat");
  let beats = 0;
  let beatLog = [];
  hb.onmessage = (e) => {
    beats += 1;
    beatLog.push([performance.now(), String(e.data)]);
  };
  const get = async (f) => new Uint8Array(await (await fetch(base + f)).arrayBuffer());
  const m = await (await fetch(base + "manifest.json")).json();
  for (const [k, f] of Object.entries(m.positive)) {
    try {
      const out = await normalizeDemo(await get(f), { bunzip, zstd });
      results.push({
        test: "positive",
        case: k,
        ok: out.sha256 === m.sha256,
        integrity: out.containerIntegrity,
        version: out.normalizerVersion,
      });
    } catch (e) {
      results.push({ test: "positive", case: k, ok: false, error: code(e) });
    }
  }
  for (const [k, [f, expect]] of Object.entries(m.negative)) {
    try {
      await normalizeDemo(await get(f), { bunzip, zstd });
      results.push({ test: "negative", case: k, ok: false, error: "ACCEPTED" });
    } catch (e) {
      results.push({
        test: "negative",
        case: k,
        ok: expect.split("|").includes(code(e)),
        got: code(e),
      });
    }
  }
  {
    const demo = syntheticDemo(96 * 1024 * 1024, 7);
    const input = document.createElement("input");
    input.type = "file";
    const dt = new DataTransfer();
    dt.items.add(new File([demo], "large.dem", { type: "application/octet-stream" }));
    input.files = dt.files;
    const t0 = performance.now();
    const bytes = new Uint8Array(await input.files[0].arrayBuffer());
    const out = await normalizeDemo(bytes, { bunzip, zstd });
    results.push({
      test: "file-input-96MiB",
      ok: out.normalizedBytes === demo.length && !!out.sha256,
      ms: Math.round(performance.now() - t0),
    });
  }
  const probes = [
    ["zstd-64MiB", zstdRawFrame(syntheticDemo(64 * 1024 * 1024))],
    ["zstd-scan-16M-blocks", manyBlocksFrame(syntheticDemo(96 * 1024), 16e6)],
  ];
  for (const [kind, big] of probes) {
    beats = 0;
    const t0 = performance.now();
    const progress = [];
    const out = await normalizeDemo(big, {
      bunzip,
      zstd,
      hash: false,
      onProgress: (f) => progress.push(f),
    });
    await new Promise((r) => setTimeout(r, 300));
    results.push({
      test: `${kind}-control`,
      ok: out.normalizedBytes > 0,
      ms: Math.round(performance.now() - t0),
      heartbeats: beats,
      progressEvents: progress.length,
      progressMonotonic: progress.every((v, i) => i === 0 || v >= progress[i - 1]),
    });
    for (const mode of ["cancel", "timeout"]) {
      const ac = new AbortController();
      let rejected = false;
      let progressAfter = 0;
      const t1 = performance.now();
      const p = normalizeDemo(big, {
        bunzip,
        zstd,
        ...(mode === "timeout" ? { timeoutMs: 150 } : { signal: ac.signal }),
        onProgress: () => {
          if (rejected) progressAfter += 1;
        },
      });
      if (mode === "cancel") setTimeout(() => ac.abort(), 150);
      const err2 = await p.then(
        () => "RESOLVED",
        (e) => code(e),
      );
      rejected = true;
      const msToReject = Math.round(performance.now() - t1);
      const rejectAt = performance.now();
      beatLog = [];
      await new Promise((r) => setTimeout(r, 50));
      beats = 0;
      await new Promise((r) => setTimeout(r, 1500));
      results.push({
        test: `${kind}-${mode}`,
        ok:
          err2 === (mode === "cancel" ? "NORMALIZE_CANCELLED" : "NORMALIZE_TIMEOUT") &&
          progressAfter === 0 &&
          beats === 0,
        got: err2,
        msToReject,
        progressAfterReject: progressAfter,
        heartbeatsIn1500msAfterReject: beats,
        // every heartbeat received after the rejection: [ms after rejection, message type]
        heartbeatsAfterReject: beatLog.map(([t, type]) => [Math.round(t - rejectAt), type]),
      });
    }
  }
  {
    const raw = syntheticDemo(64 * 1024 * 1024);
    const gz = new Uint8Array(
      await new Response(
        new Blob([raw]).stream().pipeThrough(new CompressionStream("gzip")),
      ).arrayBuffer(),
    );
    const { gunzip: gunzip2 } = await Promise.resolve().then(
      () => (init_demoFile(), demoFile_exports),
    );
    const ac = new AbortController();
    let reads = 0;
    let after = 0;
    const err2 = await gunzip2(gz, 1e9, {
      signal: ac.signal,
      onRead: () => {
        reads += 1;
        if (ac.signal.aborted) after += 1;
        if (reads === 3) ac.abort();
      },
    }).then(
      () => "RESOLVED",
      (e) => code(e),
    );
    await new Promise((r) => setTimeout(r, 300));
    results.push({
      test: "gzip-cancel",
      ok: err2 === "DECODE_CANCELLED" && after === 0,
      got: err2,
      reads,
      readsAfterAbort: after,
    });
  }
  hb.close();
  URL.revokeObjectURL(zUrl);
  URL.revokeObjectURL(bUrl);
  const mem = performance.memory;
  return {
    ua: navigator.userAgent,
    deviceMemory: navigator.deviceMemory ?? null,
    cores: navigator.hardwareConcurrency,
    pageHeapUsedMB: mem ? Math.round(mem.usedJSHeapSize / 2 ** 20) : null,
    pass: results.every((r) => r.ok),
    results,
  };
}
window.__physical = { run, results };
