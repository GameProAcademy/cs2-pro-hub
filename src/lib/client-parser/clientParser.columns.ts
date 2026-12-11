/**
 * P1.1 — column-table summary (grenades). Runs inside the step Worker so the full
 * multi-million-row table never crosses to the coordinator (G8), and in the coordinator
 * for a raw table (tests, fallback). The summary is everything the result uses: column
 * names, row count, bounded row-major samples (null cells omitted, as parseGrenades does)
 * and a streaming SHA-256 of the whole table.
 */
import { Sha256 } from "@/lib/pipeline/sha256";

const GRENADE_DIGEST_BATCH_ROWS = 65_536;

export interface ClientColumnTableSummary {
  kind: "COLUMN_TABLE_SUMMARY";
  rawFieldInventory: string[];
  rows: number;
  samples: Array<Record<string, unknown>>;
  digest: string;
  bytes: number;
}

/** Streaming SHA-256 over a column table without materializing its JSON. */
export function digestColumnTable(columns: Record<string, unknown[]>, rows: number) {
  const names = Object.keys(columns).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return digestColumns(names, rows, (name, start, end) => (columns[name] ?? []).slice(start, end));
}

/**
 * The digest itself, over any column source that yields the same JS cell values in the
 * same order. Each batch is `JSON.stringify(cells, replacer)` of a plain array, so two
 * sources that yield identical cells produce identical bytes and an identical digest.
 */
function digestColumns(
  names: string[],
  rows: number,
  slice: (name: string, start: number, end: number) => unknown[],
) {
  const hasher = new Sha256();
  const encoder = new TextEncoder();
  let bytes = 0;
  const feed = (text: string) => {
    const chunk = encoder.encode(text);
    bytes += chunk.byteLength;
    hasher.update(chunk);
  };
  const replacer = (_key: string, value: unknown) =>
    typeof value === "number" && !Number.isFinite(value) ? `__non_finite:${String(value)}` : value;
  feed(`grenade-columns-v1:${JSON.stringify(names)}:${rows}`);
  for (const name of names) {
    feed(`\n${JSON.stringify(name)}:`);
    for (let start = 0; start < rows; start += GRENADE_DIGEST_BATCH_ROWS)
      feed(
        JSON.stringify(
          slice(name, start, Math.min(start + GRENADE_DIGEST_BATCH_ROWS, rows)),
          replacer,
        ),
      );
  }
  return { digest: hasher.hex(), bytes };
}

export function columnTable(
  value: unknown,
): { columns: Record<string, unknown[]>; rows: number } | null {
  let entries: Array<[string, unknown]>;
  if (value instanceof Map) entries = [...value.entries()].map(([k, v]) => [String(k), v]);
  else if (value && typeof value === "object" && !Array.isArray(value))
    entries = Object.entries(value as Record<string, unknown>);
  else return null;
  if (entries.length === 0) return null;
  const columns: Record<string, unknown[]> = {};
  let rows: number | null = null;
  for (const [name, column] of entries) {
    if (!Array.isArray(column)) return null;
    if (rows !== null && column.length !== rows) return null;
    rows = column.length;
    columns[name] = column;
  }
  return { columns, rows: rows ?? 0 };
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function isSummary(value: unknown): value is ClientColumnTableSummary {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ClientColumnTableSummary>;
  return (
    item.kind === "COLUMN_TABLE_SUMMARY" &&
    Array.isArray(item.rawFieldInventory) &&
    item.rawFieldInventory.every((name) => typeof name === "string") &&
    Number.isSafeInteger(item.rows) &&
    (item.rows ?? -1) >= 0 &&
    Array.isArray(item.samples) &&
    typeof item.digest === "string" &&
    /^[0-9a-f]{64}$/.test(item.digest) &&
    Number.isSafeInteger(item.bytes)
  );
}

/** Summary of a raw column table, or an already computed summary; null if malformed. */
export function summarizeColumnTable(
  value: unknown,
  sampleLimit: number,
): ClientColumnTableSummary | null {
  if (isSummary(value))
    return {
      ...value,
      rawFieldInventory: [...value.rawFieldInventory].sort(compare),
      samples: value.samples.slice(0, sampleLimit),
    };
  const table = columnTable(value);
  if (!table) return null;
  const rawFieldInventory = Object.keys(table.columns).sort(compare);
  const samples: Array<Record<string, unknown>> = [];
  for (let index = 0; index < Math.min(table.rows, sampleLimit); index += 1) {
    const row: Record<string, unknown> = {};
    for (const name of rawFieldInventory) {
      const cell = table.columns[name]?.[index];
      if (cell !== null && cell !== undefined) row[name] = cell;
    }
    samples.push(row);
  }
  const { digest, bytes } = digestColumnTable(table.columns, table.rows);
  return {
    kind: "COLUMN_TABLE_SUMMARY",
    rawFieldInventory,
    rows: table.rows,
    samples,
    digest,
    bytes,
  };
}

/**
 * P2 — compact transport of the same column table (WASM `parseGrenadesColumnsCompact`).
 * Numbers arrive as typed arrays plus a validity mask, strings as a dictionary plus
 * indices, any other column type as the original per-cell values. `cell()` yields exactly
 * the JS value serde_wasm_bindgen yields for that cell (absent → undefined), so samples
 * and the digest are byte-identical to the per-cell table, without building it.
 */
export const COMPACT_NONE_INDEX = 0xffff_ffff;
/** Compact-transport twin of parseGrenadesColumns (P2 wrapper patch of the artifact). */
export const COMPACT_GRENADE_EXPORT = "parseGrenadesColumnsCompact";

interface CompactColumn {
  rows: number;
  cell(index: number): unknown;
}

const NUMERIC_ARRAYS = {
  f32: Float32Array,
  i32: Int32Array,
  u32: Uint32Array,
  bool: Uint8Array,
} as const;

function compactColumn(entry: unknown): { name: string; column: CompactColumn } | null {
  if (!entry || typeof entry !== "object") return null;
  const item = entry as Record<string, unknown>;
  const name = item["name"];
  const kind = item["kind"];
  if (typeof name !== "string") return null;
  if (kind === "f32" || kind === "i32" || kind === "u32" || kind === "bool") {
    const values = item["values"];
    const valid = item["valid"];
    if (!(values instanceof NUMERIC_ARRAYS[kind]) || !(valid instanceof Uint8Array)) return null;
    const numbers = values as ArrayLike<number>;
    if (valid.length !== numbers.length) return null;
    const asBool = kind === "bool";
    return {
      name,
      column: {
        rows: numbers.length,
        cell: (index) =>
          valid[index] === 1 ? (asBool ? numbers[index] === 1 : numbers[index]) : undefined,
      },
    };
  }
  if (kind === "dict") {
    const dictionary = item["dictionary"];
    const indices = item["indices"];
    if (!Array.isArray(dictionary) || !(indices instanceof Uint32Array)) return null;
    if (!dictionary.every((text) => typeof text === "string")) return null;
    for (const index of indices)
      if (index !== COMPACT_NONE_INDEX && index >= dictionary.length) return null;
    return {
      name,
      column: {
        rows: indices.length,
        cell: (index) => {
          const at = indices[index] as number;
          return at === COMPACT_NONE_INDEX ? undefined : (dictionary[at] as string);
        },
      },
    };
  }
  if (kind === "values") {
    const table = columnTable(item["table"]);
    const values = table?.columns[name];
    if (!table || !values || Object.keys(table.columns).length !== 1) return null;
    return { name, column: { rows: values.length, cell: (index) => values[index] } };
  }
  return null;
}

export function isCompactColumnTable(value: unknown): boolean {
  return (
    !!value &&
    typeof value === "object" &&
    (value as { kind?: unknown }).kind === "COMPACT_COLUMN_TABLE"
  );
}

/** Same summary as summarizeColumnTable() of the per-cell table; null if malformed. */
export function summarizeCompactColumnTable(
  value: unknown,
  sampleLimit: number,
): ClientColumnTableSummary | null {
  if (!isCompactColumnTable(value)) return null;
  const entries = (value as { columns?: unknown }).columns;
  if (!Array.isArray(entries) || entries.length === 0) return null;
  // A later column with the same name replaces an earlier one, as in a JS Map.
  const columns = new Map<string, CompactColumn>();
  for (const entry of entries) {
    const parsed = compactColumn(entry);
    if (!parsed) return null;
    columns.set(parsed.name, parsed.column);
  }
  let rows: number | null = null;
  for (const column of columns.values()) {
    if (rows !== null && column.rows !== rows) return null;
    rows = column.rows;
  }
  const total = rows ?? 0;
  const rawFieldInventory = [...columns.keys()].sort(compare);
  const samples: Array<Record<string, unknown>> = [];
  for (let index = 0; index < Math.min(total, sampleLimit); index += 1) {
    const row: Record<string, unknown> = {};
    for (const name of rawFieldInventory) {
      const cell = columns.get(name)?.cell(index);
      if (cell !== null && cell !== undefined) row[name] = cell;
    }
    samples.push(row);
  }
  const { digest, bytes } = digestColumns(rawFieldInventory, total, (name, start, end) => {
    const column = columns.get(name);
    const out: unknown[] = new Array(end - start);
    for (let index = start; index < end; index += 1) out[index - start] = column?.cell(index);
    return out;
  });
  return { kind: "COLUMN_TABLE_SUMMARY", rawFieldInventory, rows: total, samples, digest, bytes };
}
