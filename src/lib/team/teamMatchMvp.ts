/**
 * CS2 PRO TIMES — `cs2.team-match-mvp.v1` (plan §11; doc docs/team/TEAM_MATCH_MVP.md).
 * Pure and deterministic. Picks the team's MVP of ONE match among the recognized members that
 * have OFFICIAL `match_metrics`. It never changes the CS2 PRO Score and is not a team score.
 *
 * Normalization inside the match, among the eligible members: min–max per component. A NULL value
 * leaves that member out of the component and its weight is redistributed over his other
 * components (NULL ≠ 0). When every eligible member has the same value the component gives 1 to
 * all (it does not separate them). States: MVP (≥ 3 with metrics), PARTIAL (2), INSUFFICIENT_SAMPLE
 * (< 2, no MVP). Tie-break: rating, then ADR, then stable id order.
 */
export const TEAM_MVP_VERSION = "cs2.team-match-mvp.v1";

export const MVP_WEIGHTS = {
  rating: 0.25,
  adr: 0.15,
  kast: 0.12,
  openingNet: 0.12,
  tradeKills: 0.08,
  clutchWins: 0.1,
  utilityDamage: 0.06,
  flashAssists: 0.06,
  winRoundKills: 0.06,
} as const;
export type MvpComponent = keyof typeof MVP_WEIGHTS;

export interface MvpInput {
  memberId: string;
  /** Official values from match_metrics (and round_players × winner for winRoundKills). */
  rating: number | null;
  adr: number | null;
  kast: number | null;
  firstKills: number | null;
  firstDeaths: number | null;
  tradeKills: number | null;
  clutchWins: number | null;
  utilityDamage: number | null;
  flashAssists: number | null;
  winRoundKills: number | null;
}

export type MvpState = "MVP" | "PARTIAL" | "INSUFFICIENT_SAMPLE";
export interface MvpScore {
  memberId: string;
  score: number;
  components: Partial<
    Record<MvpComponent, { value: number; normalized: number; contribution: number }>
  >;
  /** The 3 components with the largest contribution, with the real value. */
  reasons: Array<{ component: MvpComponent; value: number }>;
}
export interface MvpResult {
  version: typeof TEAM_MVP_VERSION;
  state: MvpState;
  mvp: string | null;
  ranking: MvpScore[];
  eligible: number;
}

function raw(i: MvpInput, c: MvpComponent): number | null {
  switch (c) {
    case "openingNet":
      return i.firstKills === null || i.firstDeaths === null ? null : i.firstKills - i.firstDeaths;
    default:
      return i[c];
  }
}

const COMPONENTS = Object.keys(MVP_WEIGHTS) as MvpComponent[];

export function teamMatchMvp(inputs: MvpInput[]): MvpResult {
  const eligible = inputs.filter((i) => i.rating !== null || i.adr !== null);
  if (eligible.length < 2)
    return {
      version: TEAM_MVP_VERSION,
      state: "INSUFFICIENT_SAMPLE",
      mvp: null,
      ranking: [],
      eligible: eligible.length,
    };

  const ranges = new Map<MvpComponent, { min: number; max: number }>();
  for (const c of COMPONENTS) {
    const vals = eligible.map((i) => raw(i, c)).filter((v): v is number => v !== null);
    if (vals.length) ranges.set(c, { min: Math.min(...vals), max: Math.max(...vals) });
  }

  const ranking: MvpScore[] = eligible.map((i) => {
    const present = COMPONENTS.filter((c) => raw(i, c) !== null && ranges.has(c));
    const wsum = present.reduce((s, c) => s + MVP_WEIGHTS[c], 0);
    const components: MvpScore["components"] = {};
    let score = 0;
    for (const c of present) {
      const v = raw(i, c) as number;
      const r = ranges.get(c) as { min: number; max: number };
      const normalized = r.max === r.min ? 1 : (v - r.min) / (r.max - r.min);
      const contribution = wsum > 0 ? (MVP_WEIGHTS[c] / wsum) * normalized : 0;
      components[c] = { value: v, normalized, contribution };
      score += contribution;
    }
    const reasons = (
      Object.entries(components) as Array<[MvpComponent, { value: number; contribution: number }]>
    )
      .sort((a, b) => b[1].contribution - a[1].contribution)
      .slice(0, 3)
      .map(([component, x]) => ({ component, value: x.value }));
    return { memberId: i.memberId, score: Math.round(score * 1000) / 1000, components, reasons };
  });

  const byId = new Map(eligible.map((i) => [i.memberId, i]));
  ranking.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const ra = byId.get(a.memberId)?.rating ?? -Infinity;
    const rb = byId.get(b.memberId)?.rating ?? -Infinity;
    if (rb !== ra) return rb - ra;
    const aa = byId.get(a.memberId)?.adr ?? -Infinity;
    const ab = byId.get(b.memberId)?.adr ?? -Infinity;
    if (ab !== aa) return ab - aa;
    return a.memberId.localeCompare(b.memberId);
  });

  return {
    version: TEAM_MVP_VERSION,
    state: eligible.length >= 3 ? "MVP" : "PARTIAL",
    mvp: ranking[0]?.memberId ?? null,
    ranking,
    eligible: eligible.length,
  };
}
