/**
 * Lab 5.2 — typed column frames for the two large calls (parse_ticks, parse_grenades).
 *
 * Lab 5.1 built every frame as JS arrays of cells; the binary transport then went
 * frame → JSON string → JSON.parse → GPF1 (bridge.callBinary called bridge.call), and call() parsed
 * its own JSON output again to read the error field. On ancient329 the grenade frame alone is a
 * 170 MB JSON string. Here a large frame is built once, column by column, in typed arrays, and:
 * - the binary transport writes it straight into GPF1 (encodeGpf1Columnar), no intermediate;
 * - the JSON transport converts it to the same cells Lab 5.1 sent (columnarToJson), so both
 *   transports still carry identical values (the shim's TRANSPORT=audit compares them).
 * Values are never converted silently: an i32/u32 column refuses a non-integer, a u64 column
 * refuses anything but a decimal string, so a value that the typed column cannot hold exactly
 * fails the call instead of being changed.
 */
import type { JsonFrame } from "./gpf1";

export type Kind = "bool" | "u32" | "i32" | "f32" | "u64" | "str" | "pyxyz" | "null";
const CODE: Record<string, number> = { bool: 1, u32: 2, i32: 3, f32: 4, u64: 5, str: 6, null: 7 };
const enc = new TextEncoder();

/** One column under construction. Missing cells (null/undefined) are tracked in `valid`. */
export class ColumnBuilder {
  n = 0;
  missing = 0;
  private cap = 64;
  valid = new Uint8Array(64);
  num: Float32Array | Int32Array | Uint32Array | Uint8Array | null = null;
  big: BigUint64Array | null = null;
  strs: (string | null)[] | null = null;
  cells: unknown[] | null = null;
  /** repeated values (steamids, names, grenade classes) are converted once */
  private bigCache = new Map<string, bigint>();
  encCache = new Map<string, Uint8Array>();
  constructor(readonly name: string, readonly kind: Kind) {
    if (kind === "f32") this.num = new Float32Array(64);
    else if (kind === "i32") this.num = new Int32Array(64);
    else if (kind === "u32") this.num = new Uint32Array(64);
    else if (kind === "bool") this.num = new Uint8Array(64);
    else if (kind === "u64") this.big = new BigUint64Array(64);
    else if (kind === "str") this.strs = [];
    else this.cells = [];
  }
  private grow() {
    this.cap *= 2;
    const v = new Uint8Array(this.cap);
    v.set(this.valid);
    this.valid = v;
    if (this.num) {
      const C = this.num.constructor as new (n: number) => Float32Array | Int32Array | Uint32Array | Uint8Array;
      const x = new C(this.cap);
      x.set(this.num as never);
      this.num = x;
    }
    if (this.big) {
      const x = new BigUint64Array(this.cap);
      x.set(this.big);
      this.big = x;
    }
  }
  push(v: unknown) {
    if (this.n === this.cap) this.grow();
    const i = this.n++;
    if (v === null || v === undefined) {
      this.missing++;
      if (this.strs) this.strs.push(null);
      if (this.cells) this.cells.push(null);
      return;
    }
    this.valid[i] = 1;
    switch (this.kind) {
      case "f32":
        if (typeof v !== "number") throw new Error(`column ${this.name}: f32 cell is not a number`);
        // a value a Float32Array cannot hold exactly is refused, never rounded (NaN/±Infinity/-0 are exact)
        if (!Number.isNaN(v) && !Object.is(Math.fround(v), v)) throw new Error(`column ${this.name}: f32 cell ${v} is not an exact f32`);
        this.num![i] = v;
        return;
      case "i32":
      case "u32":
        if (typeof v !== "number" || !Number.isInteger(v)) throw new Error(`column ${this.name}: ${this.kind} cell ${String(v)} is not an integer`);
        if (this.kind === "i32" ? v !== (v | 0) : v !== v >>> 0) throw new Error(`column ${this.name}: ${this.kind} cell ${v} out of range`);
        this.num![i] = v;
        return;
      case "bool":
        if (typeof v !== "boolean") throw new Error(`column ${this.name}: bool cell is not a boolean`);
        this.num![i] = v ? 1 : 0;
        return;
      case "u64":
        {
          let b = this.bigCache.get(v as string);
          if (b === undefined) {
            if (typeof v !== "string" || !/^\d+$/.test(v)) throw new Error(`column ${this.name}: u64 cell is not a decimal string`);
            b = BigInt(v);
            this.bigCache.set(v, b);
          }
          this.big![i] = b;
        }
        return;
      case "str":
        if (typeof v !== "string") throw new Error(`column ${this.name}: str cell is not a string`);
        this.strs!.push(v);
        return;
      default:
        this.cells!.push(v);
    }
  }
  /** cells exactly as the Lab 5.1 JSON frames carried them */
  toCells(): unknown[] {
    const out = new Array<unknown>(this.n);
    for (let i = 0; i < this.n; i++) {
      if (this.strs) out[i] = this.strs[i];
      else if (this.cells) out[i] = this.cells[i];
      else if (!this.valid[i]) out[i] = null;
      else if (this.kind === "bool") out[i] = this.num![i] === 1;
      else if (this.kind === "u64") out[i] = this.big![i]!.toString();
      else {
        const x = this.num![i]!;
        out[i] = Number.isFinite(x) ? x : { $f: Number.isNaN(x) ? "nan" : x > 0 ? "inf" : "-inf" };
      }
    }
    return out;
  }
}

export interface ColumnarFrame {
  columnar: true;
  emptyList: boolean;
  columns: ColumnBuilder[];
}

export function columnarToJson(f: ColumnarFrame): JsonFrame {
  return { columns: f.columns.map((c) => c.name), kinds: f.columns.map((c) => c.kind), data: f.columns.map((c) => c.toCells()), emptyList: f.emptyList };
}

class Out {
  private parts: Uint8Array[] = [];
  private cur = new Uint8Array(1 << 20);
  private dv = new DataView(this.cur.buffer);
  private p = 0;
  length = 0;
  private flush() {
    if (this.p) this.parts.push(this.cur.slice(0, this.p));
    this.cur = new Uint8Array(1 << 20);
    this.dv = new DataView(this.cur.buffer);
    this.p = 0;
  }
  private room(n: number) {
    if (this.p + n > this.cur.length) this.flush();
  }
  u8(v: number) {
    this.room(1);
    this.cur[this.p++] = v;
    this.length++;
  }
  u16(v: number) {
    this.room(2);
    this.dv.setUint16(this.p, v, true);
    this.p += 2;
    this.length += 2;
  }
  u32(v: number) {
    this.room(4);
    this.dv.setUint32(this.p, v, true);
    this.p += 4;
    this.length += 4;
  }
  bytes(b: Uint8Array) {
    if (b.length > this.cur.length - this.p) {
      this.flush();
      this.parts.push(b.slice());
    } else {
      this.cur.set(b, this.p);
      this.p += b.length;
    }
    this.length += b.length;
  }
  text(s: string, width: 2 | 4) {
    const b = enc.encode(s);
    if (width === 2) this.u16(b.length);
    else this.u32(b.length);
    this.bytes(b);
  }
  pad8() {
    const r = this.length % 8;
    if (r) for (let i = r; i < 8; i++) this.u8(0);
  }
  done(): Uint8Array {
    this.flush();
    const out = new Uint8Array(this.length);
    let o = 0;
    for (const part of this.parts) {
      out.set(part, o);
      o += part.length;
    }
    this.parts = [];
    return out;
  }
}

const bytesOf = (a: ArrayBufferView, n: number, width: number) => new Uint8Array(a.buffer, a.byteOffset, n * width);

/** GPF1 written straight from the typed columns (same bytes encodeGpf1 writes from JSON cells). */
export function encodeGpf1Columnar(f: ColumnarFrame): Uint8Array {
  const w = new Out();
  w.bytes(enc.encode("GPF1"));
  w.u32(1);
  w.u32(f.emptyList ? 1 : 0);
  w.u32(f.emptyList ? 0 : f.columns.length);
  w.u32(f.emptyList ? 0 : f.columns.reduce((m, c) => Math.max(m, c.n), 0));
  w.u32(0);
  if (f.emptyList) return w.done();
  for (const c of f.columns) {
    const json = CODE[c.kind] === undefined;
    const missing = c.missing > 0;
    w.text(c.name, 4);
    w.u8(json ? 8 : CODE[c.kind]!);
    w.u8(missing && !json ? 1 : 0);
    w.text(json ? c.kind : "", 2);
    w.u32(c.n);
    w.pad8();
    if (missing && !json) {
      w.bytes(c.valid.subarray(0, c.n));
      w.pad8();
    }
    if (json) {
      w.text(JSON.stringify(c.toCells()), 4);
      w.pad8();
    } else if (c.kind === "str") {
      const empty = new Uint8Array(0);
      const parts = c.strs!.map((s) => {
        if (s === null) return empty;
        let b = c.encCache.get(s);
        if (!b) c.encCache.set(s, (b = enc.encode(s)));
        return b;
      });
      const offsets = new Uint32Array(c.n + 1);
      for (let i = 0; i < c.n; i++) offsets[i + 1] = offsets[i]! + parts[i]!.length;
      w.bytes(new Uint8Array(offsets.buffer));
      w.pad8();
      for (const p of parts) w.bytes(p);
      w.pad8();
    } else if (c.kind === "u64") {
      // missing cells are 0 (as encodeGpf1 writes them)
      for (let i = 0; i < c.n; i++) if (!c.valid[i]) c.big![i] = 0n;
      w.bytes(bytesOf(c.big!, c.n, 8));
      w.pad8();
    } else if (c.kind !== "null") {
      const width = c.kind === "bool" ? 1 : 4;
      if (c.missing) for (let i = 0; i < c.n; i++) if (!c.valid[i]) c.num![i] = 0;
      w.bytes(bytesOf(c.num!, c.n, width));
      w.pad8();
    }
  }
  return w.done();
}
