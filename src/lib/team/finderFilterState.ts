/**
 * Team Finder (/teams) — UI state of the filters, kept apart from the server schema.
 * The filters themselves (finderFiltersSchema + matchesFilters) are unchanged: this module only
 * counts, lists and clears what the player picked. A value equal to the default is not "active".
 */
import type { FinderFilters } from "@/lib/team/teamFinder.functions";

export const DEFAULT_FILTERS: FinderFilters = {
  region: null,
  language: null,
  role: null,
  teamType: null,
  recruitingOnly: false,
  withCoach: "any",
  vacancy: "any",
  day: null,
  period: null,
  map: null,
  country: null,
  score: null,
};

export type FilterKey = keyof FinderFilters;

/** The four groups of the filter dialog, in display order. */
export const FILTER_GROUPS = {
  profile: ["region", "country", "language", "teamType"],
  roster: ["role", "vacancy", "withCoach", "recruitingOnly"],
  availability: ["day", "period"],
  competitive: ["map", "score"],
} as const satisfies Record<string, readonly FilterKey[]>;

export function isActive(f: FinderFilters, k: FilterKey): boolean {
  return f[k] !== DEFAULT_FILTERS[k];
}

/** Active keys in the dialog's group order (stable chip order). */
export function activeKeys(f: FinderFilters): FilterKey[] {
  return Object.values(FILTER_GROUPS)
    .flat()
    .filter((k) => isActive(f, k));
}

export function activeCount(f: FinderFilters): number {
  return activeKeys(f).length;
}

export function clearKey(f: FinderFilters, k: FilterKey): FinderFilters {
  const next = { ...f, [k]: DEFAULT_FILTERS[k] } as FinderFilters;
  // a country belongs to a region: clearing the region also clears a country outside it
  if (k === "region") next.country = null;
  return next;
}

export function setKey<K extends FilterKey>(
  f: FinderFilters,
  k: K,
  v: FinderFilters[K],
): FinderFilters {
  const next = { ...f, [k]: v } as FinderFilters;
  if (k === "region" && v !== f.region) next.country = null;
  return next;
}

/** Single-choice chip: picking the selected value again unselects it (back to the default). */
export function toggleKey<K extends FilterKey>(
  f: FinderFilters,
  k: K,
  v: FinderFilters[K],
): FinderFilters {
  return f[k] === v ? clearKey(f, k) : setKey(f, k, v);
}

export function sameFilters(a: FinderFilters, b: FinderFilters): boolean {
  return (Object.keys(DEFAULT_FILTERS) as FilterKey[]).every((k) => a[k] === b[k]);
}

/** Client-side search over the already-filtered list (name or tag); never sent to the server. */
export function matchesSearch(team: { name: string; tag: string | null }, q: string): boolean {
  const n = q.trim().toLocaleLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (!n) return true;
  const hay = `${team.name} ${team.tag ?? ""}`
    .toLocaleLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  return hay.includes(n);
}
