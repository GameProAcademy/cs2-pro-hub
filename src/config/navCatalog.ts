/**
 * NAV 1.0 — one navigation catalog for the sidebar categories, the Times groups and the global
 * search. Pure data and functions (no React, no DOM). Every destination is an existing route;
 * nothing here grants access: Times entries come only from the server-authorized `useTeamNav`
 * items and admin entries only from the admin session, and every page re-checks on the server.
 */
import type { TranslationKey } from "@/i18n/config";

import { navAreas, uploadNavItem, type NavArea, type NavItem } from "./navigation";

/* ---------------------------------------------------------------- sidebar categories ---- */

export type NavCategoryId = "player" | "competitive" | "personal" | "support";

export interface NavCategory {
  id: NavCategoryId;
  labelKey: TranslationKey;
  /** Areas listed under the category (personal/support render their own blocks). */
  areas: NavArea["id"][];
}

/** Hybrid structure (Prompt Mestre §4.1): categories only, no new modules. */
export const NAV_CATEGORIES: NavCategory[] = [
  {
    id: "player",
    labelKey: "nav1.cat.player",
    areas: ["home", "matches", "game", "training", "coach"],
  },
  { id: "competitive", labelKey: "nav1.cat.competitive", areas: ["team"] },
  { id: "personal", labelKey: "nav1.cat.personal", areas: [] },
  { id: "support", labelKey: "nav1.cat.support", areas: [] },
];

export function categoryAreas(category: NavCategory): NavArea[] {
  return category.areas.map((id) => navAreas.find((a) => a.id === id)!).filter(Boolean);
}

/* ------------------------------------------------------------------- Times groups ---- */

export type TeamGroupId = "overview" | "competition" | "preparation" | "roster" | "operation";

export interface TeamGroup {
  id: TeamGroupId;
  /** "01".."05" — shown before the label. */
  index: string;
  labelKey: TranslationKey;
  paths: string[];
}

/** The 11 Times features of a member, in five groups (Prompt Mestre §4.2). */
export const TEAM_GROUPS: TeamGroup[] = [
  { id: "overview", index: "01", labelKey: "nav1.team.overview", paths: ["/team"] },
  {
    id: "competition",
    index: "02",
    labelKey: "nav1.team.competition",
    paths: ["/team/matches", "/team/stats", "/team/opponents"],
  },
  {
    id: "preparation",
    index: "03",
    labelKey: "nav1.team.preparation",
    paths: ["/team/lab", "/team/review", "/team/coach"],
  },
  {
    id: "roster",
    index: "04",
    labelKey: "nav1.team.roster",
    paths: ["/team/recruit", "/team/scout"],
  },
  {
    id: "operation",
    index: "05",
    labelKey: "nav1.team.operation",
    paths: ["/team/calendar", "/team/settings"],
  },
];

export interface TeamGroupWithItems extends TeamGroup {
  items: NavItem[];
}

/**
 * Groups the AUTHORIZED Times items. Groups without an authorized item disappear; an item that
 * belongs to no group (the player-mode pages: finder, invites, create) is returned in `loose`,
 * so a user without a team keeps the contextual list instead of empty groups.
 */
export function groupTeamItems(items: NavItem[]): {
  groups: TeamGroupWithItems[];
  loose: NavItem[];
} {
  const grouped = new Set(TEAM_GROUPS.flatMap((g) => g.paths));
  const groups = TEAM_GROUPS.map((g) => ({
    ...g,
    items: g.paths
      .map((p) => items.find((i) => i.to === p))
      .filter((i): i is NavItem => Boolean(i)),
  })).filter((g) => g.items.length > 0);
  // In player mode "/team" is the player's Times home: keep it in the loose list, ungrouped.
  const memberMode = items.some((i) => i.to !== "/team" && grouped.has(i.to));
  if (!memberMode) return { groups: [], loose: items };
  return { groups, loose: items.filter((i) => !grouped.has(i.to)) };
}

/** The group holding the path (a child route such as /team/lab/:id counts). */
export function teamGroupOf(pathname: string): TeamGroupId | null {
  let best: { id: TeamGroupId; len: number } | null = null;
  for (const g of TEAM_GROUPS)
    for (const p of g.paths)
      if ((pathname === p || pathname.startsWith(`${p}/`)) && (!best || p.length > best.len))
        best = { id: g.id, len: p.length };
  return best?.id ?? null;
}

/* ----------------------------------------------------------------------- search ---- */

export type SearchGroupId = "player" | "team" | "account" | "support" | "admin";

export interface NavSearchEntry {
  id: string;
  labelKey: TranslationKey;
  to: string;
  group: SearchGroupId;
  /** Area label shown as context (e.g. "Meu jogo"). */
  contextKey?: TranslationKey;
  /** Who may see it; anything else is visible to every signed-in user. */
  requires?: "team-authorized" | "admin";
}

export const SEARCH_GROUP_LABEL: Record<SearchGroupId, TranslationKey> = {
  player: "nav1.cat.player",
  team: "nav1.cat.competitive",
  account: "nav1.cat.personal",
  support: "nav1.cat.support",
  admin: "admin.area",
};

/** Every searchable destination, built from the same catalog as the menus. */
export function buildSearchCatalog(): NavSearchEntry[] {
  const out: NavSearchEntry[] = [];
  const seen = new Set<string>();
  const push = (e: NavSearchEntry) => {
    if (seen.has(e.to)) return;
    seen.add(e.to);
    out.push(e);
  };
  for (const area of navAreas) {
    if (area.id === "team") continue;
    const sections = area.sections ?? [{ labelKey: area.labelKey, to: area.to, icon: area.icon }];
    for (const s of sections)
      push({
        id: s.to,
        labelKey: s.labelKey,
        to: s.to,
        group: "player",
        ...(area.sections ? { contextKey: area.labelKey } : {}),
      });
  }
  for (const s of navAreas.find((a) => a.id === "team")!.sections!)
    push({
      id: s.to,
      labelKey: s.labelKey,
      to: s.to,
      group: "team",
      contextKey: "team.nav.area",
      requires: "team-authorized",
    });
  push({ id: "/upload", labelKey: uploadNavItem.labelKey, to: "/upload", group: "player" });
  push({
    id: "/notifications",
    labelKey: "nav.notifications",
    to: "/notifications",
    group: "player",
  });
  push({ id: "/profile", labelKey: "vgl52.nav.viewProfile", to: "/profile", group: "account" });
  push({
    id: "/connected-accounts",
    labelKey: "conacc.nav",
    to: "/connected-accounts",
    group: "account",
  });
  push({ id: "/support", labelKey: "acad.nav", to: "/support", group: "support" });
  push({ id: "/admin", labelKey: "admin.area", to: "/admin", group: "admin", requires: "admin" });
  return out;
}

/** Entries this user may see: Times only when the server authorized that page; admin only for admins. */
export function visibleSearchEntries(
  catalog: NavSearchEntry[],
  access: { teamPaths: readonly string[]; admin: boolean },
): NavSearchEntry[] {
  const allowedTeam = new Set(access.teamPaths);
  return catalog.filter((e) => {
    if (e.requires === "admin") return access.admin;
    if (e.requires === "team-authorized") return allowedTeam.has(e.to);
    return true;
  });
}

/** Lower case, no accents, single spaces. */
export function normalizeSearch(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export interface SearchHit {
  entry: NavSearchEntry;
  score: number;
}

/**
 * Ranks entries for a query. Label prefix > label word prefix > label substring > synonym
 * match > context (area) match. `label` and `synonyms` are already translated by the caller
 * (synonyms: comma-separated list in the user's language). Empty query → no results.
 */
export function searchNav(
  entries: NavSearchEntry[],
  query: string,
  text: (e: NavSearchEntry) => { label: string; synonyms: string; context: string },
  limit = 8,
): SearchHit[] {
  const q = normalizeSearch(query);
  if (!q) return [];
  const terms = q.split(" ");
  const hits: SearchHit[] = [];
  for (const entry of entries) {
    const { label, synonyms, context } = text(entry);
    const l = normalizeSearch(label);
    const syn = synonyms
      .split(",")
      .map((s) => normalizeSearch(s))
      .filter(Boolean);
    const ctx = normalizeSearch(context);
    const route = normalizeSearch(entry.to);
    let score = 0;
    for (const term of terms) {
      let s = 0;
      if (l.startsWith(term)) s = 100;
      else if (l.split(" ").some((w) => w.startsWith(term))) s = 80;
      else if (l.includes(term)) s = 60;
      else if (syn.some((x) => x.startsWith(term) || x.split(" ").some((w) => w.startsWith(term))))
        s = 50;
      else if (syn.some((x) => x.includes(term))) s = 35;
      else if (ctx.split(" ").some((w) => w.startsWith(term))) s = 20;
      else if (route.split(" ").some((w) => w.startsWith(term))) s = 15;
      if (s === 0) {
        score = 0;
        break;
      }
      score += s;
    }
    if (score > 0) hits.push({ entry, score });
  }
  return hits
    .sort((a, b) => b.score - a.score || a.entry.to.localeCompare(b.entry.to))
    .slice(0, limit);
}

/** i18n key holding the synonyms of an entry (may be absent in a locale → no synonyms). */
export function synonymsKey(entry: NavSearchEntry): string {
  return `nav1.syn.${entry.to.replace(/^\//, "").replace(/\//g, ".") || "root"}`;
}
