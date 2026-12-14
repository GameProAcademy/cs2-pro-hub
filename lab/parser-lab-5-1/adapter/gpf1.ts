/**
 * Lab 5.1 — GPF1/GPB1 binary frame encoder for the adapter (the format the demoparser2 shim
 * decodes: src/lib/browser-official/python/demoparser2/__init__.py _decode_gpf1/_read_bundle,
 * written by scripts/client-parser/p3_official_frames.rs "Binary frame transport GPF1").
 * The encoder takes the same frame the JSON transport sends, so both transports carry the same
 * cells; the shim's TRANSPORT=audit mode compares the two DataFrames.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
export interface JsonFrame {
  columns: string[];
  kinds: string[];
  data: unknown[][];
  emptyList: boolean;
}

const CODE: Record<string, number> = { bool: 1, u32: 2, i32: 3, f32: 4, u64: 5, str: 6, null: 7 };
const enc = new TextEncoder();

class Writer {
  private buf = new Uint8Array(1 << 16);
  private view = new DataView(this.buf.buffer);
  pos = 0;
  private ensure(n: number) {
    if (this.pos + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.pos + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }
  u8(v: number) {
    this.ensure(1);
    this.buf[this.pos++] = v;
  }
  u16(v: number) {
    this.ensure(2);
    this.view.setUint16(this.pos, v, true);
    this.pos += 2;
  }
  u32(v: number) {
    this.ensure(4);
    this.view.setUint32(this.pos, v, true);
    this.pos += 4;
  }
  bytes(b: Uint8Array) {
    this.ensure(b.length);
    this.buf.set(b, this.pos);
    this.pos += b.length;
  }
  text(s: string, width: 2 | 4) {
    const b = enc.encode(s);
    if (width === 2) this.u16(b.length);
    else this.u32(b.length);
    this.bytes(b);
  }
  pad8(base: number) {
    const rel = (this.pos - base) % 8;
    if (rel) {
      this.ensure(8 - rel);
      for (let i = rel; i < 8; i++) this.buf[this.pos++] = 0;
    }
  }
  typed(kind: string, cells: unknown[]) {
    const n = cells.length;
    const width = kind === "u64" ? 8 : 4;
    this.ensure(n * width);
    for (let i = 0; i < n; i++) {
      const c = cells[i];
      const at = this.pos + i * width;
      if (c === null || c === undefined) {
        if (width === 8) this.view.setBigUint64(at, 0n, true);
        else this.view.setUint32(at, 0, true);
        continue;
      }
      if (kind === "u64") this.view.setBigUint64(at, BigInt(c as string), true);
      else if (kind === "u32") this.view.setUint32(at, c as number, true);
      else if (kind === "i32") this.view.setInt32(at, c as number, true);
      else this.view.setFloat32(at, num(c), true);
    }
    this.pos += n * width;
  }
  done(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }
}

function num(c: unknown): number {
  if (typeof c === "number") return c;
  const f = (c as { $f?: string })?.$f;
  if (f === "nan") return NaN;
  if (f === "inf") return Infinity;
  if (f === "-inf") return -Infinity;
  throw new Error(`GPF1 encoder: bad float cell ${JSON.stringify(c)}`);
}

export function encodeGpf1(frame: JsonFrame, w = new Writer()): Uint8Array {
  const base = w.pos;
  w.bytes(enc.encode("GPF1"));
  w.u32(1);
  w.u32(frame.emptyList ? 1 : 0);
  w.u32(frame.emptyList ? 0 : frame.columns.length);
  const rows = frame.data.reduce((m, c) => Math.max(m, c.length), 0);
  w.u32(frame.emptyList ? 0 : rows);
  w.u32(0);
  if (frame.emptyList) return w.done();
  frame.columns.forEach((name, j) => {
    const kind = frame.kinds[j]!;
    const cells = frame.data[j]!;
    const json = CODE[kind] === undefined;
    const missing = cells.some((c) => c === null || c === undefined);
    w.text(name, 4);
    w.u8(json ? 8 : CODE[kind]!);
    w.u8(missing && !json ? 1 : 0);
    w.text(json ? kind : "", 2);
    w.u32(cells.length);
    w.pad8(base);
    if (missing && !json) {
      w.bytes(Uint8Array.from(cells, (c) => (c === null || c === undefined ? 0 : 1)));
      w.pad8(base);
    }
    if (json) {
      w.text(JSON.stringify(cells), 4);
      w.pad8(base);
    } else if (kind === "bool") {
      w.bytes(Uint8Array.from(cells, (c) => (c === true ? 1 : 0)));
      w.pad8(base);
    } else if (kind === "str") {
      const parts = cells.map((c) => (typeof c === "string" ? enc.encode(c) : new Uint8Array(0)));
      const offsets = new Uint32Array(cells.length + 1);
      for (let i = 0; i < parts.length; i++) offsets[i + 1] = offsets[i]! + parts[i]!.length;
      w.bytes(new Uint8Array(offsets.buffer));
      w.pad8(base);
      for (const p of parts) w.bytes(p);
      w.pad8(base);
    } else if (kind !== "null") {
      w.typed(kind, cells);
      w.pad8(base);
    }
  });
  return w.done();
}

/** GPB1 bundle: one entry per event name (status 0 = GPF1 frame, 1 = error text). */
export function encodeGpb1(entries: { name: string; frame?: JsonFrame; error?: string }[]): Uint8Array {
  const w = new Writer();
  w.bytes(enc.encode("GPB1"));
  w.u32(1);
  w.u32(entries.length);
  for (const e of entries) {
    w.text(e.name, 4);
    const body = e.frame ? encodeGpf1(e.frame) : enc.encode(e.error ?? "error");
    w.u8(e.frame ? 0 : 1);
    w.u32(body.length);
    w.bytes(body);
    w.pad8(0);
  }
  return w.done();
}

export function encodeGpe1(error: string, errorKind: string): Uint8Array {
  const b = enc.encode("GPE1" + JSON.stringify({ error, errorKind }));
  return b;
}
export const GPU1 = enc.encode("GPU1");
export type { Any };
