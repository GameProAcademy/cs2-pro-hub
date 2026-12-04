/**
 * Sector names for the 32 × 32 map grid shared by `spatial-heatmap-v1` (cells) and
 * `cs2.match-movement.v1` (sampled presence): column letters + row number ("C4"), columns past Z
 * continue spreadsheet-style (AA, AB…) so a name always means one cell. Used by the map screens
 * and by the AI Coach context, so the Coach and the player read the same sector names.
 */
export function sectorName(col: number, row: number): string {
  let n = Math.max(0, Math.floor(col)) + 1;
  let letters = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    letters = String.fromCharCode(65 + r) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return `${letters}${Math.max(0, Math.floor(row)) + 1}`;
}
