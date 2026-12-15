/**
 * P1.1 — deterministic normalization of parser outputs whose order is not part of the
 * upstream contract (P1-F11).
 *
 * `listGameEvents` and `listUpdatedFields` return the same items in a different order
 * from one WASM instance to the next (Rust HashMap iteration). Everything that is
 * digested, inventoried or put in a manifest uses the normalized form below:
 *
 * - order: ascending UTF-16 code units (`a < b`), never `localeCompare`, so the result
 *   is identical in every browser and locale;
 * - stable: equal strings keep their relative position (Array.prototype.sort is stable);
 * - lossless: every item is kept, duplicates included. Nothing is deduplicated here.
 */
export const CLIENT_LIST_ORDER = "UTF16_CODE_UNIT_ASC" as const;

export function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Returns a sorted copy, or null when the value is not an array made only of strings. */
export function normalizeParserNameList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  if (!value.every((item): item is string => typeof item === "string")) return null;
  return [...value].sort(compareCodeUnits);
}

/**
 * serde-wasm-bindgen returns Rust maps as JS `Map`. Converts maps (recursively, also
 * inside arrays) to plain objects so they survive structured clone and stable JSON.
 * Keys are inserted in code-unit order so the object does not carry HashMap order.
 */
export function toPlainParserValue(value: unknown): unknown {
  if (value instanceof Map) {
    const keys = [...value.keys()].map(String).sort(compareCodeUnits);
    const out: Record<string, unknown> = {};
    for (const key of keys) out[key] = toPlainParserValue(value.get(key));
    return out;
  }
  if (Array.isArray(value)) return value.map(toPlainParserValue);
  return value;
}
