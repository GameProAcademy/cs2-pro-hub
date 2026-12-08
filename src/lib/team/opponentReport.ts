/**
 * CS2 PRO TIMES — opponent report `cs2.team-opponent-report.v1` (T14, plan §15). Pure.
 * Built only from canonical matches the team already has and linked to this opponent. The
 * opponent is the side the team did NOT play in each round. Every block says "observed (N
 * matches)"; below 3 matches the whole report is a small sample (tendencies not conclusive).
 * Not computed (absent from canonical rounds): economy and recurring positions.
 */
export const OPPONENT_REPORT_VERSION = "cs2.team-opponent-report.v1";
export const MIN_OPPONENT_MATCHES = 3;
const UTIL = ["smoke", "flash", "he", "incendiary"] as const;

export interface OppEvent {
  type: string;
  actor: string | null;
  victim: string | null;
  tick: number;
}
export interface OppRound {
  matchId: string;
  map: string | null;
  round: number;
  teamSide: "CT" | "T" | null;
  winningSide: "CT" | "T" | null;
  events: OppEvent[];
}

export interface OpponentReport {
  version: typeof OPPONENT_REPORT_VERSION;
  matches: number;
  smallSample: boolean;
  maps: Array<{ map: string; matches: number }>;
  sides: { ct: { played: number; won: number }; t: { played: number; won: number } };
  pistol: { played: number; won: number };
  entries: { duels: number; won: number };
  retakes: { played: number; won: number };
  utilityPerRound: Record<(typeof UTIL)[number], number | null>;
  unavailable: Array<"economy" | "positions">;
}

const other = (s: "CT" | "T") => (s === "CT" ? "T" : "CT");

export function opponentReport(
  rounds: OppRound[],
  teamPlayers: ReadonlySet<string>,
): OpponentReport {
  const matchIds = new Set(rounds.map((r) => r.matchId));
  const mapCount = new Map<string, Set<string>>();
  const sides = { ct: { played: 0, won: 0 }, t: { played: 0, won: 0 } };
  const pistol = { played: 0, won: 0 };
  const entries = { duels: 0, won: 0 };
  const retakes = { played: 0, won: 0 };
  const util: Record<string, number> = { smoke: 0, flash: 0, he: 0, incendiary: 0 };
  let utilRounds = 0;
  for (const r of rounds) {
    const m = (r.map ?? "unknown").replace(/^de_/, "");
    mapCount.set(m, (mapCount.get(m) ?? new Set()).add(r.matchId));
    if (!r.teamSide || !r.winningSide) continue;
    const opp = other(r.teamSide);
    const won = r.winningSide === opp;
    const bucket = opp === "CT" ? sides.ct : sides.t;
    bucket.played += 1;
    if (won) bucket.won += 1;
    if (r.round === 1 || r.round === 13) {
      pistol.played += 1;
      if (won) pistol.won += 1;
    }
    const first = r.events
      .filter((e) => e.type === "kill" && e.actor && e.victim)
      .sort((a, b) => a.tick - b.tick)[0];
    if (first) {
      entries.duels += 1;
      if (!teamPlayers.has(first.actor as string)) entries.won += 1;
    }
    if (opp === "CT" && r.events.some((e) => e.type === "bomb_plant")) {
      retakes.played += 1;
      if (won) retakes.won += 1;
    }
    utilRounds += 1;
    for (const e of r.events)
      if ((UTIL as readonly string[]).includes(e.type) && e.actor && !teamPlayers.has(e.actor))
        util[e.type] = (util[e.type] ?? 0) + 1;
  }
  const per = (k: string) =>
    utilRounds ? Math.round(((util[k] ?? 0) / utilRounds) * 100) / 100 : null;
  return {
    version: OPPONENT_REPORT_VERSION,
    matches: matchIds.size,
    smallSample: matchIds.size < MIN_OPPONENT_MATCHES,
    maps: [...mapCount.entries()]
      .map(([map, s]) => ({ map, matches: s.size }))
      .sort((a, b) => b.matches - a.matches),
    sides,
    pistol,
    entries,
    retakes,
    utilityPerRound: {
      smoke: per("smoke"),
      flash: per("flash"),
      he: per("he"),
      incendiary: per("incendiary"),
    },
    unavailable: ["economy", "positions"],
  };
}
