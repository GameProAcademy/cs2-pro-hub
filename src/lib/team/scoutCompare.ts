/** CS2 PRO TIMES — Player Finder comparison: at most COMPARE_MAX players, by public ID. */
export const COMPARE_MAX = 4;

export function toggleCompare(list: readonly string[], publicId: string): string[] {
  if (list.includes(publicId)) return list.filter((x) => x !== publicId);
  if (list.length >= COMPARE_MAX) return [...list];
  return [...list, publicId];
}

export const compareFull = (list: readonly string[]) => list.length >= COMPARE_MAX;
