/**
 * CS2 PRO TIMES — deterministic findings for the collective review (T12, plan §12).
 * Pure. Input: the team's rounds with the team side, the winning side and the ordered events
 * (kills, plant, defuse) from `round_events`. Every finding carries the evidence (match, round, tick)
 * and the sample. Wording is about team decisions, never a ranking of culprits (no player is blamed).
 *
 * Not computed (data absent in the canonical rounds): eco / anti-eco (no buy data) — reported as
 * `UNAVAILABLE`, never guessed.
 */
export const TEAM_FINDINGS_VERSION = "cs2.team-findings.v1";
/** A trade must happen within this time after the opening death. */
export const TRADE_WINDOW_SECONDS = 5;
export const MIN_TRADE_SAMPLE = 5;

export interface FindingEvent {
  tick: number;
  time: number | null;
  type: "kill" | "bomb_plant" | "bomb_defuse" | string;
  actor: string | null;
  victim: string | null;
}
export interface FindingRound {
  matchId: string;
  round: number;
  teamSide: "CT" | "T" | null;
  winningSide: "CT" | "T" | null;
  events: FindingEvent[];
}

export type FindingKind =
  | "untraded_entry"
  | "advantage_lost"
  | "plant_lost"
  | "retake_lost"
  | "disadvantage_converted"
  | "retake_won"
  | "consistent_trades";
export const ERROR_KINDS: FindingKind[] = [
  "untraded_entry",
  "advantage_lost",
  "plant_lost",
  "retake_lost",
];

export interface FindingEvidence {
  matchId: string;
  round: number;
  tick: number;
}
export interface Finding {
  kind: FindingKind;
  type: "error" | "strength";
  rounds: FindingEvidence[];
  /** rounds where the situation happened at all (denominator) */
  sample: number;
}
export interface FindingsResult {
  version: typeof TEAM_FINDINGS_VERSION;
  analyzedRounds: number;
  findings: Finding[];
  unavailable: Array<"eco_lost" | "anti_eco">;
}

function opening(r: FindingRound, team: ReadonlySet<string>) {
  const kills = r.events
    .filter((e) => e.type === "kill" && e.actor && e.victim)
    .sort((a, b) => a.tick - b.tick);
  const first = kills[0];
  if (!first) return null;
  const teamDied = team.has(first.victim as string);
  const teamKilled = team.has(first.actor as string);
  let traded = false;
  if (teamDied) {
    const t0 = first.time;
    traded = kills
      .slice(1)
      .some(
        (k) =>
          k.victim === first.actor &&
          team.has(k.actor as string) &&
          (t0 === null || k.time === null
            ? k.tick - first.tick <= TRADE_WINDOW_SECONDS * 64
            : k.time - t0 <= TRADE_WINDOW_SECONDS),
      );
  }
  return { first, teamDied, teamKilled, traded };
}

export function teamFindings(
  rounds: FindingRound[],
  teamPlayers: ReadonlySet<string>,
): FindingsResult {
  const acc = new Map<FindingKind, { rounds: FindingEvidence[]; sample: number }>();
  const add = (k: FindingKind, ev: FindingEvidence | null, countSample = true) => {
    const e = acc.get(k) ?? { rounds: [], sample: 0 };
    if (countSample) e.sample += 1;
    if (ev) e.rounds.push(ev);
    acc.set(k, e);
  };
  let analyzed = 0;
  let openingDeaths = 0;
  let tradedDeaths: FindingEvidence[] = [];
  for (const r of rounds) {
    if (!r.teamSide || !r.winningSide) continue;
    analyzed += 1;
    const won = r.teamSide === r.winningSide;
    const o = opening(r, teamPlayers);
    if (o?.teamDied) {
      openingDeaths += 1;
      const ev = { matchId: r.matchId, round: r.round, tick: o.first.tick };
      if (o.traded) tradedDeaths.push(ev);
      add("untraded_entry", !o.traded && !won ? ev : null);
      add("disadvantage_converted", won ? ev : null);
    }
    if (o?.teamKilled)
      add(
        "advantage_lost",
        won ? null : { matchId: r.matchId, round: r.round, tick: o.first.tick },
      );
    const plant = r.events.find((e) => e.type === "bomb_plant");
    if (plant && r.teamSide === "T")
      add("plant_lost", won ? null : { matchId: r.matchId, round: r.round, tick: plant.tick });
    if (plant && r.teamSide === "CT") {
      const ev = { matchId: r.matchId, round: r.round, tick: plant.tick };
      add("retake_lost", won ? null : ev);
      add("retake_won", won ? ev : null);
    }
  }
  const findings: Finding[] = [];
  for (const [kind, v] of acc) {
    if (!v.rounds.length) continue;
    findings.push({
      kind,
      type: ERROR_KINDS.includes(kind) ? "error" : "strength",
      rounds: v.rounds,
      sample: v.sample,
    });
  }
  if (openingDeaths >= MIN_TRADE_SAMPLE && tradedDeaths.length / openingDeaths >= 0.5)
    findings.push({
      kind: "consistent_trades",
      type: "strength",
      rounds: tradedDeaths,
      sample: openingDeaths,
    });
  tradedDeaths = [];
  findings.sort((a, b) =>
    a.type === b.type ? b.rounds.length - a.rounds.length : a.type === "error" ? -1 : 1,
  );
  return {
    version: TEAM_FINDINGS_VERSION,
    analyzedRounds: analyzed,
    findings,
    unavailable: ["eco_lost", "anti_eco"],
  };
}

export function replayLink(e: FindingEvidence): string {
  return `/matches/${e.matchId}?tab=replay&round=${e.round}&tick=${e.tick}`;
}
