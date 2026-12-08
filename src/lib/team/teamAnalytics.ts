/**
 * CS2 PRO TIMES — `cs2.team-analytics.v1` (plan §10). Pure aggregation over the team's matches.
 * It never recomputes an individual metric: per-player values are the OFFICIAL match_metrics rows,
 * averaged over the team matches. No team score is invented; the CS2 PRO Score shown per player is
 * the individual pro-score-v1, passed in unchanged.
 */
export const TEAM_ANALYTICS_VERSION = "cs2.team-analytics.v1";
export const MIN_MAP_MATCHES = 3;
export const MIN_PAIR_MATCHES = 3;

export interface AnalyticsPlayerMetrics {
  rating: number | null;
  adr: number | null;
  kast: number | null;
  hsPercent: number | null;
  firstKills: number | null;
  firstDeaths: number | null;
  tradeKills: number | null;
  clutchWins: number | null;
  utilityDamage: number | null;
  flashAssists: number | null;
}
export interface AnalyticsMatch {
  id: string;
  map: string | null;
  playedAt: string | null;
  roundsWon: number | null;
  roundsLost: number | null;
  /** member ids recognized in the match */
  members: string[];
  /** official metrics by member id (absent = no metrics for that member) */
  metrics: Record<string, AnalyticsPlayerMetrics>;
  mvp: string | null;
}

export type Outcome = "W" | "L" | "D" | null;
export function outcome(m: Pick<AnalyticsMatch, "roundsWon" | "roundsLost">): Outcome {
  if (m.roundsWon === null || m.roundsLost === null) return null;
  return m.roundsWon > m.roundsLost ? "W" : m.roundsWon < m.roundsLost ? "L" : "D";
}

const avg = (xs: Array<number | null | undefined>): number | null => {
  const v = xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null;
};
const rate = (w: number, n: number) => (n ? Math.round((w / n) * 1000) / 10 : null);

export interface TeamOverview {
  matches: number;
  decided: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number | null;
  roundsWon: number;
  roundsLost: number;
  recentForm: Outcome[];
  maps: Array<{ map: string; matches: number; wins: number; winRate: number | null }>;
  bestMap: string | null;
  worstMap: string | null;
}

export function teamOverview(matches: AnalyticsMatch[]): TeamOverview {
  const sorted = [...matches].sort((a, b) => (b.playedAt ?? "").localeCompare(a.playedAt ?? ""));
  const oc = sorted.map(outcome);
  const wins = oc.filter((o) => o === "W").length;
  const losses = oc.filter((o) => o === "L").length;
  const draws = oc.filter((o) => o === "D").length;
  const decided = wins + losses + draws;
  const byMap = new Map<string, { matches: number; wins: number; decided: number }>();
  for (const m of sorted) {
    const k = (m.map ?? "unknown").replace(/^de_/, "");
    const e = byMap.get(k) ?? { matches: 0, wins: 0, decided: 0 };
    e.matches += 1;
    const o = outcome(m);
    if (o) e.decided += 1;
    if (o === "W") e.wins += 1;
    byMap.set(k, e);
  }
  const maps = [...byMap.entries()]
    .map(([map, e]) => ({
      map,
      matches: e.matches,
      wins: e.wins,
      winRate: rate(e.wins, e.decided),
    }))
    .sort((a, b) => b.matches - a.matches);
  const ranked = maps.filter((m) => m.matches >= MIN_MAP_MATCHES && m.winRate !== null);
  ranked.sort((a, b) => (b.winRate as number) - (a.winRate as number));
  return {
    matches: sorted.length,
    decided,
    wins,
    losses,
    draws,
    winRate: rate(wins, decided),
    roundsWon: sorted.reduce((s, m) => s + (m.roundsWon ?? 0), 0),
    roundsLost: sorted.reduce((s, m) => s + (m.roundsLost ?? 0), 0),
    recentForm: oc.slice(0, 5),
    maps,
    bestMap: ranked.length >= 2 ? (ranked[0]?.map ?? null) : null,
    worstMap: ranked.length >= 2 ? (ranked[ranked.length - 1]?.map ?? null) : null,
  };
}

export interface PlayerComparison {
  memberId: string;
  matches: number;
  withMetrics: number;
  mvps: number;
  rating: number | null;
  adr: number | null;
  kast: number | null;
  hsPercent: number | null;
  openingNet: number | null;
  tradeKills: number | null;
  clutchWins: number | null;
  utilityDamage: number | null;
  flashAssists: number | null;
}

export function playerComparison(
  matches: AnalyticsMatch[],
  memberIds: string[],
): PlayerComparison[] {
  return memberIds.map((id) => {
    const played = matches.filter((m) => m.members.includes(id));
    const rows = played.map((m) => m.metrics[id]).filter((x): x is AnalyticsPlayerMetrics => !!x);
    return {
      memberId: id,
      matches: played.length,
      withMetrics: rows.length,
      mvps: matches.filter((m) => m.mvp === id).length,
      rating: avg(rows.map((r) => r.rating)),
      adr: avg(rows.map((r) => r.adr)),
      kast: avg(rows.map((r) => r.kast)),
      hsPercent: avg(rows.map((r) => r.hsPercent)),
      openingNet: avg(
        rows.map((r) =>
          r.firstKills === null || r.firstDeaths === null ? null : r.firstKills - r.firstDeaths,
        ),
      ),
      tradeKills: avg(rows.map((r) => r.tradeKills)),
      clutchWins: avg(rows.map((r) => r.clutchWins)),
      utilityDamage: avg(rows.map((r) => r.utilityDamage)),
      flashAssists: avg(rows.map((r) => r.flashAssists)),
    };
  });
}

export interface EvolutionWindow {
  window: 5 | 10 | 20;
  matches: number;
  winRate: number | null;
  previousWinRate: number | null;
}
/** Last N matches vs the N before them (only when both windows are full enough to compare). */
export function evolution(matches: AnalyticsMatch[]): EvolutionWindow[] {
  const sorted = [...matches].sort((a, b) => (b.playedAt ?? "").localeCompare(a.playedAt ?? ""));
  return ([5, 10, 20] as const).map((n) => {
    const cur = sorted.slice(0, n);
    const prev = sorted.slice(n, 2 * n);
    const wr = (xs: AnalyticsMatch[]) => {
      const oc = xs.map(outcome).filter((o) => o !== null);
      return rate(oc.filter((o) => o === "W").length, oc.length);
    };
    return {
      window: n,
      matches: cur.length,
      winRate: cur.length >= n ? wr(cur) : null,
      previousWinRate: prev.length >= n ? wr(prev) : null,
    };
  });
}

export interface LineupRecord {
  members: string[];
  matches: number;
  wins: number;
  winRate: number | null;
  current: boolean;
}
export function lineups(matches: AnalyticsMatch[], currentMembers: string[]): LineupRecord[] {
  const map = new Map<
    string,
    { members: string[]; matches: number; wins: number; decided: number }
  >();
  for (const m of matches) {
    const members = [...m.members].sort();
    const k = members.join("|");
    const e = map.get(k) ?? { members, matches: 0, wins: 0, decided: 0 };
    e.matches += 1;
    const o = outcome(m);
    if (o) e.decided += 1;
    if (o === "W") e.wins += 1;
    map.set(k, e);
  }
  const cur = new Set(currentMembers);
  return [...map.values()]
    .map((e) => ({
      members: e.members,
      matches: e.matches,
      wins: e.wins,
      winRate: rate(e.wins, e.decided),
      current: e.members.every((x) => cur.has(x)),
    }))
    .sort((a, b) => b.matches - a.matches);
}

export interface PairRecord {
  a: string;
  b: string;
  matches: number;
  wins: number;
  winRate: number | null;
  /** below MIN_PAIR_MATCHES the pair is shown as a sample, never highlighted */
  enoughSample: boolean;
}
/** Observed association only (never causality): the record when both played together. */
export function pairRecords(matches: AnalyticsMatch[]): PairRecord[] {
  const map = new Map<
    string,
    { a: string; b: string; matches: number; wins: number; decided: number }
  >();
  for (const m of matches) {
    const ms = [...new Set(m.members)].sort();
    for (let i = 0; i < ms.length; i++)
      for (let j = i + 1; j < ms.length; j++) {
        const a = ms[i] as string;
        const b = ms[j] as string;
        const k = `${a}|${b}`;
        const e = map.get(k) ?? { a, b, matches: 0, wins: 0, decided: 0 };
        e.matches += 1;
        const o = outcome(m);
        if (o) e.decided += 1;
        if (o === "W") e.wins += 1;
        map.set(k, e);
      }
  }
  return [...map.values()]
    .map((e) => ({
      a: e.a,
      b: e.b,
      matches: e.matches,
      wins: e.wins,
      winRate: rate(e.wins, e.decided),
      enoughSample: e.matches >= MIN_PAIR_MATCHES,
    }))
    .sort((x, y) => y.matches - x.matches);
}
