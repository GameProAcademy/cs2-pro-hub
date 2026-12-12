/**
 * P2 — the compact column transport must summarize to exactly what the per-cell table
 * summarizes to (same inventory, rows, samples, digest and byte count), and fail closed
 * when malformed.
 */
import { describe, expect, it } from "vitest";
import {
  COMPACT_NONE_INDEX,
  summarizeColumnTable,
  summarizeCompactColumnTable,
} from "../clientParser.columns";

type Cell = number | string | boolean | undefined;

/** Builds both encodings of one table from plain per-cell columns. */
function encode(columns: Array<[string, "f32" | "i32" | "u32" | "bool" | "dict", Cell[]]>) {
  const perCell = new Map<string, unknown[]>();
  const compact: unknown[] = [];
  for (const [name, kind, cells] of columns) {
    if (kind === "dict") {
      const dictionary: string[] = [];
      const indices = new Uint32Array(cells.length);
      cells.forEach((cell, index) => {
        if (cell === undefined) indices[index] = COMPACT_NONE_INDEX;
        else {
          let at = dictionary.indexOf(cell as string);
          if (at < 0) at = dictionary.push(cell as string) - 1;
          indices[index] = at;
        }
      });
      compact.push({ name, kind, dictionary, indices });
      perCell.set(name, cells);
      continue;
    }
    const Typed = { f32: Float32Array, i32: Int32Array, u32: Uint32Array, bool: Uint8Array }[kind];
    const values = new Typed(cells.length);
    const valid = new Uint8Array(cells.length);
    cells.forEach((cell, index) => {
      if (cell === undefined) return;
      valid[index] = 1;
      values[index] = kind === "bool" ? (cell ? 1 : 0) : (cell as number);
    });
    compact.push({ name, kind, values, valid });
    // serde_wasm_bindgen yields the f64 of the f32 value.
    perCell.set(
      name,
      cells.map((cell) =>
        cell === undefined ? undefined : kind === "f32" ? Math.fround(cell as number) : cell,
      ),
    );
  }
  return { perCell, compact: { kind: "COMPACT_COLUMN_TABLE", columns: compact } };
}

const ROWS = 140_000; // more than two digest batches of 65 536 rows

function realisticTable() {
  const kinds = ["CSmokeGrenadeProjectile", "CFlashbang", "CHEGrenade", 'q"uo\\te\n', "ção 🙂"];
  const col = <T>(fn: (i: number) => T) => Array.from({ length: ROWS }, (_, i) => fn(i));
  return encode([
    ["x", "f32", col((i) => (i % 7 === 0 ? undefined : i * 0.37 - 900.125))],
    ["y", "f32", col((i) => (i % 11 === 0 ? undefined : -i / 3))],
    ["z", "f32", col((i) => [Number.NaN, Infinity, -Infinity, -0, 1e-40, 3.4e38][i % 6])],
    ["tick", "i32", col((i) => (i % 13 === 0 ? undefined : i - 5))],
    ["grenade_entity_id", "u32", col((i) => i % 4096)],
    ["alive", "bool", col((i) => (i % 5 === 0 ? undefined : i % 2 === 0))],
    ["grenade_type", "dict", col((i) => (i % 9 === 0 ? undefined : kinds[i % kinds.length]))],
    ["steamid", "dict", col((i) => `7656119${String(8000000000 + (i % 10))}`)],
  ]);
}

describe("P2 compact grenade column transport", () => {
  it("summarizes byte-identically to the per-cell table (samples, digest, bytes)", () => {
    const { perCell, compact } = realisticTable();
    const expected = summarizeColumnTable(perCell, 5);
    const actual = summarizeCompactColumnTable(compact, 5);
    expect(expected).not.toBeNull();
    expect(actual).toEqual(expected);
  });

  it("keeps the last column of a duplicated name, as a JS Map does", () => {
    const first = encode([["a", "i32", [1, 2]]]).compact.columns[0];
    const second = encode([["a", "i32", [3, 4]]]).compact.columns[0];
    const actual = summarizeCompactColumnTable(
      { kind: "COMPACT_COLUMN_TABLE", columns: [first, second] },
      2,
    );
    expect(actual).toEqual(summarizeColumnTable(new Map([["a", [3, 4]]]), 2));
  });

  it("passes other column types through with their per-cell values", () => {
    const table = new Map([["vec", [[1, 2], null, [3, 4]]]]);
    const actual = summarizeCompactColumnTable(
      { kind: "COMPACT_COLUMN_TABLE", columns: [{ name: "vec", kind: "values", table }] },
      3,
    );
    expect(actual).toEqual(summarizeColumnTable(table, 3));
  });

  it.each([
    ["not compact", { kind: "OTHER", columns: [] }],
    ["no columns", { kind: "COMPACT_COLUMN_TABLE", columns: [] }],
    [
      "unequal rows",
      encode([
        ["a", "i32", [1, 2]],
        ["b", "i32", [1]],
      ]).compact,
    ],
    [
      "validity length",
      {
        kind: "COMPACT_COLUMN_TABLE",
        columns: [{ name: "a", kind: "i32", values: new Int32Array(2), valid: new Uint8Array(1) }],
      },
    ],
    [
      "wrong typed array",
      {
        kind: "COMPACT_COLUMN_TABLE",
        columns: [{ name: "a", kind: "f32", values: new Int32Array(1), valid: new Uint8Array(1) }],
      },
    ],
    [
      "dictionary index out of range",
      {
        kind: "COMPACT_COLUMN_TABLE",
        columns: [{ name: "a", kind: "dict", dictionary: ["x"], indices: new Uint32Array([1]) }],
      },
    ],
    [
      "non-string dictionary",
      {
        kind: "COMPACT_COLUMN_TABLE",
        columns: [{ name: "a", kind: "dict", dictionary: [1], indices: new Uint32Array([0]) }],
      },
    ],
    [
      "unknown kind",
      { kind: "COMPACT_COLUMN_TABLE", columns: [{ name: "a", kind: "f64", values: [] }] },
    ],
  ])("fails closed on %s", (_name, value) =>
    expect(summarizeCompactColumnTable(value, 5)).toBeNull(),
  );
});
