/**
 * cs2.match-result.v1 — the result of a match for the analysed player: official when a trusted
 * source gives it, otherwise reconstructed from the canonical rounds, never invented.
 *
 * Pure and deterministic (no I/O, no clock, no browser). Inputs are already-persisted evidence:
 *   - rounds: each canonical round (`match_rounds`) with the winner a screen may use
 *     (`determinedWinnerSide`, round-winner-evidence-v1) and every player's side in that round
 *     (`round_players`);
 *   - the player's own participant keys in the match;
 *   - the cs2.match-integrity.v1 decision (`demo_jobs.match_integrity`), reused as is;
 *   - the official result already stored on the match (`matches.result`), if any.
 *
 * Teams: CT and T are sides, not teams. Two players are teammates when they were on the same side
 * in the same round; the transitive closure (union-find) gives stable team identities across the
 * side switch, substitutions and late joiners. A team found on both sides of one round makes that
 * round unresolved; the player appearing in two teams is a CONFLICT. Names are never matched.
 *
 * Counting: team score = valid rounds the player's team won. A round without a confirmed winner,
 * or where the player's team is not identifiable, is UNRESOLVED: never a win or a loss.
 *
 * Decision (no universal MR12 assumption — the official end decides, the rounds count):
 *   - no integrity decision (match processed before the contract) → INCOMPLETE (end not verified);
 *   - integrity not eligible → INCOMPLETE; rounds persisted ≠ valid rounds of the decision → UNKNOWN;
 *   - NORMAL end: more rounds wins, equal rounds is a DRAW (an officially ended tie). With
 *     unresolved rounds the outcome is decided only when they could not change it (margin >
 *     unresolved; the score is then marked partial), otherwise INCOMPLETE; a tie with unresolved
 *     rounds is never a draw;
 *   - SURRENDER end: the team that won the final (surrender) round wins, whatever the played score;
 *     a surrender reason that contradicts that winner is a CONFLICT; unplayed rounds are never added.
 *   - An official result that disagrees with a decided reconstruction is a CONFLICT (both kept).
 */

export const MATCH_RESULT_VERSION = "cs2.match-result.v1";

export type Side = "CT" | "T";
export type PlayerResult = "win" | "loss" | "draw";
export type ResultStatus = "WIN" | "LOSS" | "DRAW" | "UNKNOWN" | "INCOMPLETE" | "CONFLICT";
export type ResultSource =
  "OFFICIAL_SOURCE" | "DEMO_OFFICIAL" | "ROUND_DERIVED" | "UNKNOWN" | "CONFLICT";
export type ResultConfidence = "HIGH" | "MEDIUM" | "NONE";

export interface ResultRound {
  round: number;
  /** The winner a screen may use (`determinedWinnerSide`); null = no confirmed winner. */
  winnerSide: Side | null;
  /** true when the winner comes from round-winner-evidence-v1 "confirmed" (false = legacy row). */
  evidenced: boolean;
  /** Raw `match_rounds.win_reason` (e.g. "t_surrender"); null/unknown carry no meaning. */
  winReason: string | null;
  /** Side of each participant key in this round. */
  sides: Record<string, Side>;
}

export interface ResultIntegrity {
  status: string;
  eligible: boolean;
  endedBy: "NORMAL" | "SURRENDER" | null;
  validRounds: number | null;
}

export interface OfficialResult {
  result: PlayerResult;
  scorePlayer: number | null;
  scoreOpponent: number | null;
  source: "OFFICIAL_SOURCE" | "DEMO_OFFICIAL";
}

export interface MatchResultInput {
  matchId: string;
  rounds: ResultRound[] | null;
  playerKeys: string[];
  integrity: ResultIntegrity | null;
  official: OfficialResult | null;
}

export type ResultReason =
  | "no_rounds"
  | "player_not_in_rounds"
  | "player_in_both_teams"
  | "roster_inconsistent"
  | "end_not_verified"
  | "integrity_not_eligible"
  | "round_count_mismatch"
  | "unresolved_rounds_could_change_result"
  | "partial_score"
  | "legacy_winner_records"
  | "surrender_winner_unknown"
  | "surrender_reason_contradicts_winner"
  | "official_differs_from_rounds";

export interface RoundTally {
  total: number;
  won: number;
  lost: number;
  unresolved: number;
  /** Rounds whose winner came from a legacy record (no winner evidence). */
  legacy: number;
}

export interface MatchResult {
  version: typeof MATCH_RESULT_VERSION;
  matchId: string;
  status: ResultStatus;
  source: ResultSource;
  confidence: ResultConfidence;
  /** What the screens use: null unless WIN / LOSS / DRAW. */
  playerResult: PlayerResult | null;
  /** Final score from the player's side; null unless decided. Exact unless `scoreExact` is false. */
  teamScore: number | null;
  opponentScore: number | null;
  scoreExact: boolean;
  /** Rounds actually played and counted (shown even when the result is not decided). */
  tally: RoundTally | null;
  endReason: "NORMAL" | "SURRENDER" | null;
  integrityStatus: string | null;
  /** Rounds beyond 24 (MR12 regulation) — descriptive only, never used to decide. */
  overtimeRounds: number | null;
  /** The round reconstruction, kept as an independent check when an official result exists. */
  derived: { status: ResultStatus; teamScore: number | null; opponentScore: number | null } | null;
  reasons: ResultReason[];
}

/* -------------------------------------------------------------------------------------------- */

class UnionFind {
  private parent = new Map<string, string>();
  find(x: string): string {
    if (!this.parent.has(x)) this.parent.set(x, x);
    let root = x;
    while (this.parent.get(root) !== root) root = this.parent.get(root) as string;
    let cur = x;
    while (cur !== root) {
      const next = this.parent.get(cur) as string;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    // Deterministic root: the lexicographically smaller key.
    if (ra < rb) this.parent.set(rb, ra);
    else this.parent.set(ra, rb);
  }
}

/** Team id (component root) of every participant, from "same side in the same round". */
export function teamsFromRounds(rounds: ResultRound[]): Map<string, string> {
  const uf = new UnionFind();
  for (const r of rounds) {
    const firstBySide: Partial<Record<Side, string>> = {};
    for (const key of Object.keys(r.sides).sort()) {
      const side = r.sides[key] as Side;
      uf.find(key);
      const first = firstBySide[side];
      if (first === undefined) firstBySide[side] = key;
      else uf.union(first, key);
    }
  }
  const out = new Map<string, string>();
  for (const r of rounds) for (const key of Object.keys(r.sides)) out.set(key, uf.find(key));
  return out;
}

/** The side the given team played in a round: null when absent or on both sides. */
export function teamSideInRound(round: ResultRound, team: string, teams: Map<string, string>) {
  let side: Side | null = null;
  for (const [key, s] of Object.entries(round.sides)) {
    if (teams.get(key) !== team) continue;
    if (side === null) side = s;
    else if (side !== s) return { side: null, inconsistent: true };
  }
  return { side, inconsistent: false };
}

const SURRENDER_SIDE: Record<string, Side> = { t_surrender: "T", ct_surrender: "CT" };
const decided = (s: ResultStatus) => s === "WIN" || s === "LOSS" || s === "DRAW";
const toPlayer = (s: ResultStatus): PlayerResult | null =>
  s === "WIN" ? "win" : s === "LOSS" ? "loss" : s === "DRAW" ? "draw" : null;

interface Derivation {
  status: ResultStatus;
  teamScore: number | null;
  opponentScore: number | null;
  scoreExact: boolean;
  confidence: ResultConfidence;
  tally: RoundTally | null;
  endReason: "NORMAL" | "SURRENDER" | null;
  reasons: ResultReason[];
}

const unknown = (reasons: ResultReason[], tally: RoundTally | null = null): Derivation => ({
  status: "UNKNOWN",
  teamScore: null,
  opponentScore: null,
  scoreExact: false,
  confidence: "NONE",
  tally,
  endReason: null,
  reasons,
});

/** The reconstruction from canonical rounds (no official source involved). */
export function deriveFromRounds(input: MatchResultInput): Derivation {
  const rounds = [...(input.rounds ?? [])].sort((a, b) => a.round - b.round);
  if (!rounds.length) return unknown(["no_rounds"]);
  const teams = teamsFromRounds(rounds);
  const own = [...new Set(input.playerKeys.filter((k) => teams.has(k)).map((k) => teams.get(k)))];
  if (!own.length) return unknown(["player_not_in_rounds"]);
  if (own.length > 1) return { ...unknown(["player_in_both_teams"]), status: "CONFLICT" };
  const team = own[0] as string;

  // The player's team on both sides of one round: rosters cannot be separated (a player swapped
  // teams, or the sides are corrupt). Fail closed instead of counting half a match.
  if (rounds.some((r) => teamSideInRound(r, team, teams).inconsistent))
    return { ...unknown(["roster_inconsistent"]), status: "CONFLICT" };

  const tally: RoundTally = { total: rounds.length, won: 0, lost: 0, unresolved: 0, legacy: 0 };
  let lastWinner: "team" | "opponent" | null = null;
  const last = rounds[rounds.length - 1] as ResultRound;
  for (const r of rounds) {
    const { side } = teamSideInRound(r, team, teams);
    let outcome: "team" | "opponent" | null = null;
    if (side !== null && r.winnerSide !== null)
      outcome = r.winnerSide === side ? "team" : "opponent";
    if (outcome === "team") tally.won += 1;
    else if (outcome === "opponent") tally.lost += 1;
    else tally.unresolved += 1;
    if (outcome !== null && !r.evidenced) tally.legacy += 1;
    if (r === last) lastWinner = outcome;
  }
  const reasons: ResultReason[] = [];
  if (tally.legacy) reasons.push("legacy_winner_records");

  const integrity = input.integrity;
  if (!integrity)
    return { ...unknown([...reasons, "end_not_verified"], tally), status: "INCOMPLETE" };
  if (!integrity.eligible || (integrity.endedBy !== "NORMAL" && integrity.endedBy !== "SURRENDER"))
    return { ...unknown([...reasons, "integrity_not_eligible"], tally), status: "INCOMPLETE" };
  if (integrity.validRounds !== null && integrity.validRounds !== rounds.length)
    return unknown([...reasons, "round_count_mismatch"], tally);

  const confidence: ResultConfidence = tally.legacy ? "MEDIUM" : "HIGH";
  const base = { tally, endReason: integrity.endedBy, reasons } as const;

  if (integrity.endedBy === "SURRENDER") {
    if (lastWinner === null)
      return {
        ...unknown([...reasons, "surrender_winner_unknown"], tally),
        endReason: "SURRENDER",
      };
    const surrendered = SURRENDER_SIDE[last.winReason ?? ""];
    if (surrendered && last.winnerSide === surrendered)
      return {
        ...unknown([...reasons, "surrender_reason_contradicts_winner"], tally),
        status: "CONFLICT",
        endReason: "SURRENDER",
      };
    return {
      ...base,
      status: lastWinner === "team" ? "WIN" : "LOSS",
      teamScore: tally.won,
      opponentScore: tally.lost,
      scoreExact: tally.unresolved === 0,
      confidence: tally.unresolved ? "MEDIUM" : confidence,
      reasons: tally.unresolved ? [...reasons, "partial_score"] : reasons,
    };
  }

  // NORMAL official end.
  const margin = Math.abs(tally.won - tally.lost);
  if (tally.unresolved > 0 && margin <= tally.unresolved)
    return {
      ...unknown([...reasons, "unresolved_rounds_could_change_result"], tally),
      status: "INCOMPLETE",
      endReason: "NORMAL",
    };
  const status: ResultStatus =
    tally.won > tally.lost ? "WIN" : tally.won < tally.lost ? "LOSS" : "DRAW";
  return {
    ...base,
    status,
    teamScore: tally.won,
    opponentScore: tally.lost,
    scoreExact: tally.unresolved === 0,
    confidence: tally.unresolved ? "MEDIUM" : confidence,
    reasons: tally.unresolved ? [...reasons, "partial_score"] : reasons,
  };
}

/** cs2.match-result.v1 — official first, the reconstruction as fallback and independent check. */
export function matchResult(input: MatchResultInput): MatchResult {
  const d = deriveFromRounds(input);
  const derived = { status: d.status, teamScore: d.teamScore, opponentScore: d.opponentScore };
  const overtime = (a: number | null, b: number | null) =>
    a !== null && b !== null && a + b > 24 ? a + b - 24 : null;
  const common = {
    version: MATCH_RESULT_VERSION,
    matchId: input.matchId,
    tally: d.tally,
    integrityStatus: input.integrity?.status ?? null,
  } as const;

  const o = input.official;
  if (o) {
    const officialStatus: ResultStatus =
      o.result === "win" ? "WIN" : o.result === "loss" ? "LOSS" : "DRAW";
    const disagrees =
      decided(d.status) &&
      (d.status !== officialStatus ||
        (d.scoreExact &&
          o.scorePlayer !== null &&
          o.scoreOpponent !== null &&
          (o.scorePlayer !== d.teamScore || o.scoreOpponent !== d.opponentScore)));
    if (disagrees)
      return {
        ...common,
        status: "CONFLICT",
        source: "CONFLICT",
        confidence: "NONE",
        playerResult: null,
        teamScore: null,
        opponentScore: null,
        scoreExact: false,
        endReason: d.endReason,
        overtimeRounds: null,
        derived,
        reasons: [...d.reasons, "official_differs_from_rounds"],
      };
    return {
      ...common,
      status: officialStatus,
      source: o.source,
      confidence: "HIGH",
      playerResult: o.result,
      teamScore: o.scorePlayer,
      opponentScore: o.scoreOpponent,
      scoreExact: o.scorePlayer !== null && o.scoreOpponent !== null,
      endReason: d.endReason,
      overtimeRounds: overtime(o.scorePlayer, o.scoreOpponent),
      derived: d.tally ? derived : null,
      reasons: d.reasons,
    };
  }

  const isDecided = decided(d.status);
  return {
    ...common,
    status: d.status,
    source: isDecided ? "ROUND_DERIVED" : d.status === "CONFLICT" ? "CONFLICT" : "UNKNOWN",
    confidence: isDecided ? d.confidence : "NONE",
    playerResult: toPlayer(d.status),
    teamScore: isDecided ? d.teamScore : null,
    opponentScore: isDecided ? d.opponentScore : null,
    scoreExact: isDecided && d.scoreExact,
    endReason: d.endReason,
    overtimeRounds: isDecided && d.scoreExact ? overtime(d.teamScore, d.opponentScore) : null,
    derived,
    reasons: d.reasons,
  };
}

/** The integrity decision of a match, from `demo_jobs.match_integrity` (null when absent/foreign). */
export function integrityFromJob(value: unknown): ResultIntegrity | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if (r["contract"] !== "cs2.match-integrity.v1" || typeof r["status"] !== "string") return null;
  const endedBy = r["endedBy"] === "NORMAL" || r["endedBy"] === "SURRENDER" ? r["endedBy"] : null;
  const valid = r["validRounds"];
  return {
    status: r["status"],
    eligible: r["eligible"] === true,
    endedBy,
    validRounds: Number.isInteger(valid) ? (valid as number) : null,
  };
}
