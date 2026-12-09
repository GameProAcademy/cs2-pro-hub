/**
 * Missão 3 (Frente 7) — /support grid. Areas keep their titles and their order; areas with fewer
 * cards than the grid has columns share a row with the next ones, and the last area of a row
 * stretches to the row's end, so no horizontal gap is left. An area with at least as many cards
 * as columns takes the full row (e.g. "Meu Jogo": 6 cards = 2 rows × 3 columns on desktop).
 */
export type SectionPlacement = {
  /** Columns of the outer grid the area spans. */
  span: number;
  /** Columns of the area's own card grid. */
  inner: number;
};

export function packSections(counts: readonly number[], cols: number): SectionPlacement[] {
  const out: SectionPlacement[] = counts.map((n) => {
    const w = Math.max(1, Math.min(n, cols));
    return { span: w, inner: w };
  });
  let rowStart = 0;
  let used = 0;
  const closeRow = (end: number) => {
    // stretch the last area of the row to the row's end
    if (end > rowStart && used < cols) out[end - 1]!.span += cols - used;
  };
  for (let i = 0; i < out.length; i++) {
    const w = out[i]!.span;
    if (used + w > cols) {
      closeRow(i);
      rowStart = i;
      used = 0;
    }
    used += w;
    if (used === cols) {
      rowStart = i + 1;
      used = 0;
    }
  }
  closeRow(out.length);
  return out;
}

const MD_SPAN = ["", "md:col-span-1", "md:col-span-2"] as const;
const XL_SPAN = ["", "xl:col-span-1", "xl:col-span-2", "xl:col-span-3"] as const;
const MD_INNER = ["", "md:grid-cols-1", "md:grid-cols-2"] as const;
const XL_INNER = ["", "xl:grid-cols-1", "xl:grid-cols-2", "xl:grid-cols-3"] as const;

/** Tailwind classes (static strings, so the build keeps them) for each area. */
export function supportGridClasses(counts: readonly number[]) {
  const md = packSections(counts, 2);
  const xl = packSections(counts, 3);
  return counts.map((_, i) => ({
    section: `${MD_SPAN[md[i]!.span]} ${XL_SPAN[xl[i]!.span]}`,
    cards: `${MD_INNER[md[i]!.inner]} ${XL_INNER[xl[i]!.inner]}`,
  }));
}
