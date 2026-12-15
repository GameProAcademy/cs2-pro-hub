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
    const column = columns[name] ?? [];
    feed(`\n${JSON.stringify(name)}:`);
    for (let start = 0; start < rows; start += GRENADE_DIGEST_BATCH_ROWS)
      feed(JSON.stringify(column.slice(start, start + GRENADE_DIGEST_BATCH_ROWS), replacer));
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
