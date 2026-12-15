/**
 * Lab 5.2 — compact storage for the adapter's collected data.
 *
 * Lab 5.1 kept every change-only timeline as two JS arrays (indices + boxed values), the players
 * present at each collection as an array of key strings, and the grenade rows as 8 JS arrays. On
 * ancient329 that retained ~1.28 GiB of JS heap after the pass (tools/heapBreakdown.ts):
 * presentChunk 365 MiB, timelines 365 MiB, presentSingle 192 MiB, rules timelines 110 MiB,
 * grenades 92 MiB. The same data is stored here in typed arrays. Values read back are the very
 * same JS values (numbers bit-exact through Float64Array, -0 and NaN included; booleans, null and
 * undefined as tags; anything else kept by reference), so the frames are unchanged.
 */

export type Cell = unknown;

const T_NUM = 0;
const T_UNDEF = 1;
const T_NULL = 2;
const T_TRUE = 3;
const T_FALSE = 4;
const T_REF = 5;

function sameCell(a: Cell, b: Cell): boolean {
  // Object.is: a change 0 -> -0 is a change (=== would drop the sign); NaN -> NaN is not
  if (typeof a === "number" && typeof b === "number") return Object.is(a, b);
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => x === b[i]);
  return false;
}

/** Growable Int32 column. */
export class I32Col {
  n = 0;
  a: Int32Array;
  constructor(cap = 16) {
    this.a = new Int32Array(cap);
  }
  push(v: number) {
    if (this.n === this.a.length) {
      const b = new Int32Array(this.a.length * 2);
      b.set(this.a);
      this.a = b;
    }
    this.a[this.n++] = v;
  }
  get length() {
    return this.n;
  }
  get(i: number): number {
    return this.a[i]!;
  }
  shrink() {
    if (this.a.length !== this.n) this.a = this.a.slice(0, this.n);
  }
  toArray(): number[] {
    return Array.from(this.a.subarray(0, this.n));
  }
}

/** Growable Float64 column with a null mask (a stored value is a number or null). */
export class F64NullCol {
  n = 0;
  a = new Float64Array(16);
  isNull = new Uint8Array(16);
  push(v: number | null) {
    if (this.n === this.a.length) {
      const b = new Float64Array(this.a.length * 2);
      b.set(this.a);
      this.a = b;
      const m = new Uint8Array(this.isNull.length * 2);
      m.set(this.isNull);
      this.isNull = m;
    }
    if (v === null) this.isNull[this.n] = 1;
    else this.a[this.n] = v;
    this.n++;
  }
  get length() {
    return this.n;
  }
  shrink() {
    this.a = this.a.slice(0, this.n);
    this.isNull = this.isNull.slice(0, this.n);
  }
  toArray(): (number | null)[] {
    const out = new Array<number | null>(this.n);
    for (let i = 0; i < this.n; i++) out[i] = this.isNull[i] ? null : this.a[i]!;
    return out;
  }
}

/** Strings interned into a table; one Int32 index per row. */
export class InternCol<T = string> {
  private ids = new Map<T, number>();
  table: T[] = [];
  col = new I32Col();
  id(v: T): number {
    let id = this.ids.get(v);
    if (id === undefined) {
      id = this.table.length;
      this.ids.set(v, id);
      this.table.push(v);
    }
    return id;
  }
  push(v: T) {
    this.col.push(this.id(v));
  }
  get length() {
    return this.col.length;
  }
  get(i: number): T {
    return this.table[this.col.get(i)]!;
  }
  shrink() {
    this.col.shrink();
  }
  toArray(): T[] {
    const out = new Array<T>(this.col.length);
    for (let i = 0; i < out.length; i++) out[i] = this.table[this.col.a[i]!]!;
    return out;
  }
}

/** Change-only timeline over collection indices (typed storage; same semantics as Lab 5.1). */
export class Timeline {
  n = 0;
  idx = new Int32Array(8);
  num = new Float64Array(8);
  tag = new Uint8Array(8);
  refs: Map<number, Cell> | null = null;
  private last: Cell = undefined;
  /** read hint: frames read collection indices in ascending order */
  private hint = 0;
  private grow() {
    const cap = this.idx.length * 2;
    const i = new Int32Array(cap);
    i.set(this.idx);
    this.idx = i;
    const f = new Float64Array(cap);
    f.set(this.num);
    this.num = f;
    const t = new Uint8Array(cap);
    t.set(this.tag);
    this.tag = t;
  }
  push(i: number, v: Cell): boolean {
    const n = this.n;
    if (n > 0 && sameCell(this.last, v)) return false;
    if (n === this.idx.length) this.grow();
    this.idx[n] = i;
    if (typeof v === "number") {
      this.tag[n] = T_NUM;
      this.num[n] = v;
    } else if (v === undefined) this.tag[n] = T_UNDEF;
    else if (v === null) this.tag[n] = T_NULL;
    else if (v === true) this.tag[n] = T_TRUE;
    else if (v === false) this.tag[n] = T_FALSE;
    else {
      this.tag[n] = T_REF;
      (this.refs ??= new Map()).set(n, v);
    }
    this.last = v;
    this.n = n + 1;
    return true;
  }
  private value(k: number): Cell {
    switch (this.tag[k]) {
      case T_NUM:
        return this.num[k];
      case T_UNDEF:
        return undefined;
      case T_NULL:
        return null;
      case T_TRUE:
        return true;
      case T_FALSE:
        return false;
      default:
        return this.refs!.get(k);
    }
  }
  /** Value at collection i: the last change at or before i. */
  at(i: number): Cell {
    const n = this.n;
    if (n === 0) return undefined;
    const idx = this.idx;
    let h = this.hint;
    if (h < n && idx[h]! <= i) {
      // ascending reads: walk forward a few steps before falling back to binary search
      let steps = 0;
      while (h + 1 < n && idx[h + 1]! <= i && steps < 8) {
        h++;
        steps++;
      }
      if (h + 1 >= n || idx[h + 1]! > i) {
        this.hint = h;
        return this.value(h);
      }
    }
    let lo = 0;
    let hi = n - 1;
    let ans = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (idx[m]! <= i) {
        ans = m;
        lo = m + 1;
      } else hi = m - 1;
    }
    if (ans < 0) return undefined;
    this.hint = ans;
    return this.value(ans);
  }
  shrink() {
    if (this.idx.length === this.n) return;
    this.idx = this.idx.slice(0, this.n);
    this.num = this.num.slice(0, this.n);
    this.tag = this.tag.slice(0, this.n);
  }
  get bytes() {
    return this.idx.byteLength + this.num.byteLength + this.tag.byteLength;
  }
}
