import { describe, expect, it } from "vitest";
import {
  MATCH_RESULT_VERSION,
  integrityFromJob,
  matchResult,
  teamsFromRounds,
  type MatchResultInput,
  type ResultIntegrity,
  type ResultRound,
  type Side,
} from "@/lib/matchResult/matchResult";

const A = ["a1", "a2", "a3", "a4", "a5"];
const B = ["b1", "b2", "b3", "b4", "b5"];
const other = (s: Side): Side => (s === "CT" ? "T" : "CT");

/** Team A starts CT; sides switch after 12 rounds, then every 3 rounds in MR3 overtime. */
function aSide(n: number): Side {
  if (n <= 12) return "CT";
  if (n <= 24) return "T";
  const ot = n - 25;
  const half = Math.floor(ot / 3) % 2; // first OT half keeps the second-half sides
  return half === 0 ? "T" : "CT";
}

/** Build rounds from a winners string: "a" = team A won, "b" = team B won, "?" = unresolved. */
function rounds(
  winners: string,
  opts: { aKeys?: string[]; bKeys?: string[]; evidenced?: boolean; lastReason?: string } = {},
): ResultRound[] {
  const aKeys = opts.aKeys ?? A;
  const bKeys = opts.bKeys ?? B;
  return [...winners].map((w, i) => {
    const n = i + 1;
    const sa = aSide(n);
    const sides: Record<string, Side> = {};
    for (const k of aKeys) sides[k] = sa;
    for (const k of bKeys) sides[k] = other(sa);
    return {
      round: n,
      winnerSide: w === "a" ? sa : w === "b" ? other(sa) : null,
      evidenced: opts.evidenced ?? true,
      winReason: i === winners.length - 1 ? (opts.lastReason ?? null) : null,
      sides,
    };
  });
}

const done = (
  validRounds: number,
  endedBy: "NORMAL" | "SURRENDER" = "NORMAL",
): ResultIntegrity => ({
  status: endedBy === "NORMAL" ? "MATCH_COMPLETED" : "MATCH_SURRENDER_COMPLETED",
  eligible: true,
  endedBy,
  validRounds,
});

function input(r: ResultRound[], extra: Partial<MatchResultInput> = {}): MatchResultInput {
  return {
    matchId: "m",
    rounds: r,
    playerKeys: ["a1"],
    integrity: done(r.length),
    official: null,
    ...extra,
  };
}

const seq = (a: number, b: number) => "b".repeat(b) + "a".repeat(a); // A closes it out

describe("regulation wins (MR12)", () => {
  for (const [a, b] of [
    [13, 0],
    [13, 1],
    [13, 5],
    [13, 9],
    [13, 11],
  ] as const) {
    it(`${a}–${b} is a WIN for team A and a LOSS for team B`, () => {
      const r = rounds(seq(a, b));
      const win = matchResult(input(r));
      expect(win).toMatchObject({
        version: MATCH_RESULT_VERSION,
        status: "WIN",
        source: "ROUND_DERIVED",
        confidence: "HIGH",
        playerResult: "win",
        teamScore: a,
        opponentScore: b,
        scoreExact: true,
        endReason: "NORMAL",
        overtimeRounds: null,
      });
      const loss = matchResult(input(r, { playerKeys: ["b3"] }));
      expect(loss).toMatchObject({ status: "LOSS", teamScore: b, opponentScore: a });
    });
  }

  it("mandatory example: 22 valid rounds, 13–9, officially ended → WIN, ROUND_DERIVED", () => {
    const res = matchResult(input(rounds("abababababababababaaab".slice(0, 21) + "a")));
    expect(res.tally).toMatchObject({ total: 22, won: 13, lost: 9, unresolved: 0 });
    expect(res).toMatchObject({
      status: "WIN",
      source: "ROUND_DERIVED",
      playerResult: "win",
      teamScore: 13,
      opponentScore: 9,
    });
    expect(matchResult(input(rounds(seq(13, 9)), { playerKeys: ["b1"] })).status).toBe("LOSS");
  });
});

describe("side switch and team identity", () => {
  it("keeps the same team across the CT/T switch (never CT rounds vs T rounds)", () => {
    // A wins all 12 CT rounds and the first T round: 13–0, though CT won 12 and T won 1.
    const res = matchResult(input(rounds("a".repeat(13))));
    expect(res).toMatchObject({ status: "WIN", teamScore: 13, opponentScore: 0 });
  });

  it("groups a late joiner and a substitute into their team by shared side", () => {
    const r = rounds(seq(13, 7));
    // a6 joins at round 5 and stays on team A's side; a5 leaves after round 4.
    for (const x of r) {
      if (x.round >= 5) {
        delete x.sides["a5"];
        x.sides["a6"] = aSide(x.round);
      }
    }
    const teams = teamsFromRounds(r);
    expect(teams.get("a6")).toBe(teams.get("a1"));
    expect(teams.get("a6")).not.toBe(teams.get("b1"));
    expect(matchResult(input(r, { playerKeys: ["a6"] }))).toMatchObject({ status: "WIN" });
    expect(matchResult(input(r, { playerKeys: ["a5"] }))).toMatchObject({
      status: "WIN",
      teamScore: 13,
    });
  });

  it("a player who disconnects keeps the team result (teammates carry the team)", () => {
    const r = rounds(seq(13, 10));
    for (const x of r) if (x.round > 10) delete x.sides["a1"];
    expect(matchResult(input(r))).toMatchObject({
      status: "WIN",
      teamScore: 13,
      opponentScore: 10,
    });
  });

  it("a player who swaps teams makes the rosters inseparable: CONFLICT, never a result", () => {
    const r = rounds(seq(13, 3));
    (r[5] as ResultRound).sides["a1"] = other(aSide(6));
    const res = matchResult(input(r));
    expect(res.status).toBe("CONFLICT");
    expect(res.reasons).toEqual(["roster_inconsistent"]);
    expect(res.playerResult).toBeNull();
  });

  it("two own keys in different teams is a CONFLICT", () => {
    const res = matchResult(input(rounds(seq(13, 3)), { playerKeys: ["a1", "b1"] }));
    expect(res).toMatchObject({ status: "CONFLICT", reasons: ["player_in_both_teams"] });
  });

  it("a player absent from every round is UNKNOWN", () => {
    expect(matchResult(input(rounds(seq(13, 3)), { playerKeys: ["zz"] }))).toMatchObject({
      status: "UNKNOWN",
      reasons: ["player_not_in_rounds"],
      playerResult: null,
    });
  });

  it("rounds without player sides cannot be attributed (UNKNOWN when none has sides)", () => {
    const r = rounds(seq(13, 3)).map((x) => ({ ...x, sides: {} }));
    expect(matchResult(input(r)).status).toBe("UNKNOWN");
  });

  it("names are never used: only participant keys", () => {
    const teams = teamsFromRounds(rounds("ab"));
    expect([...teams.keys()].sort()).toEqual([...A, ...B].sort());
  });
});

describe("overtime (no universal rule — the official end decides)", () => {
  it("12–12 then MR3 overtime 16–14", () => {
    const r = rounds("ab".repeat(12) + "abaaba".slice(0, 6));
    const res = matchResult(input(r));
    expect(res.tally?.total).toBe(30);
    expect(res).toMatchObject({
      status: "WIN",
      teamScore: 16,
      opponentScore: 14,
      overtimeRounds: 6,
    });
  });

  it("16–12 and 16–13 in overtime", () => {
    expect(matchResult(input(rounds("ab".repeat(12) + "aaaa")))).toMatchObject({
      teamScore: 16,
      opponentScore: 12,
      overtimeRounds: 4,
    });
    expect(matchResult(input(rounds("ab".repeat(12) + "abaaa")))).toMatchObject({
      teamScore: 16,
      opponentScore: 13,
    });
  });

  it("two overtime periods (15–15 after the first, 19–15 final)", () => {
    const res = matchResult(input(rounds("ab".repeat(12) + "ababab" + "aaaa")));
    expect(res).toMatchObject({
      status: "WIN",
      teamScore: 19,
      opponentScore: 15,
      overtimeRounds: 10,
    });
  });

  it("13–12 is accepted when the source officially ended it there (custom formats)", () => {
    expect(matchResult(input(rounds("ab".repeat(12) + "a")))).toMatchObject({
      status: "WIN",
      teamScore: 13,
      opponentScore: 12,
    });
  });

  it("MR8-style short format officially ended at 9–3 is a WIN (no MR12 assumption)", () => {
    expect(matchResult(input(rounds("bbb" + "a".repeat(9))))).toMatchObject({
      status: "WIN",
      teamScore: 9,
      opponentScore: 3,
    });
  });
});

describe("draws and inconclusive matches", () => {
  it("12–12 WITHOUT end evidence is never a draw", () => {
    const res = matchResult(input(rounds("ab".repeat(12)), { integrity: null }));
    expect(res).toMatchObject({ status: "INCOMPLETE", playerResult: null, teamScore: null });
    expect(res.reasons).toContain("end_not_verified");
    expect(res.tally).toMatchObject({ won: 12, lost: 12 });
  });

  it("12–12 officially ended (draw allowed by the mode) is a DRAW", () => {
    expect(matchResult(input(rounds("ab".repeat(12))))).toMatchObject({
      status: "DRAW",
      playerResult: "draw",
      teamScore: 12,
      opponentScore: 12,
    });
  });

  it("13 rounds reached but end unverified (EOF only / legacy) is INCOMPLETE, not a WIN", () => {
    const res = matchResult(input(rounds(seq(13, 4)), { integrity: null }));
    expect(res.status).toBe("INCOMPLETE");
    expect(res.playerResult).toBeNull();
  });

  for (const status of [
    "MATCH_END_UNVERIFIED",
    "MATCH_FINAL_ROUND_INCOMPLETE",
    "MATCH_INSUFFICIENT_ROUNDS",
    "MATCH_LIFECYCLE_INCONSISTENT",
    "MATCH_DEMO_TRUNCATED",
    "MATCH_DEMO_CORRUPTED",
    "MATCH_PLAYER_COVERAGE_INSUFFICIENT",
  ]) {
    it(`${status} gives no definitive result`, () => {
      const res = matchResult(
        input(rounds(seq(13, 2)), {
          integrity: { status, eligible: false, endedBy: null, validRounds: 8 },
        }),
      );
      expect(res.status).toBe("INCOMPLETE");
      expect(res.integrityStatus).toBe(status);
      expect(res.playerResult).toBeNull();
    });
  }

  it("persisted rounds that differ from the integrity valid rounds → UNKNOWN", () => {
    const res = matchResult(input(rounds(seq(13, 2)), { integrity: done(16) }));
    expect(res).toMatchObject({ status: "UNKNOWN", reasons: ["round_count_mismatch"] });
  });

  it("an unconfirmed round is never a win or a loss; result kept only if it cannot change", () => {
    const res = matchResult(input(rounds("?" + seq(13, 5))));
    expect(res).toMatchObject({
      status: "WIN",
      teamScore: 13,
      opponentScore: 5,
      scoreExact: false,
      confidence: "MEDIUM",
    });
    expect(res.tally).toMatchObject({ unresolved: 1, total: 19 });
    expect(res.reasons).toContain("partial_score");
  });

  it("unresolved rounds that could flip the outcome → INCOMPLETE", () => {
    const res = matchResult(input(rounds("??" + "ab".repeat(11) + "a")));
    expect(res.status).toBe("INCOMPLETE");
    expect(res.reasons).toContain("unresolved_rounds_could_change_result");
  });

  it("a tie with unresolved rounds is never a draw", () => {
    expect(matchResult(input(rounds("?" + "ab".repeat(12)))).status).toBe("INCOMPLETE");
  });

  it("no rounds at all → UNKNOWN", () => {
    expect(matchResult(input([], { integrity: done(0) }))).toMatchObject({
      status: "UNKNOWN",
      reasons: ["no_rounds"],
    });
  });

  it("legacy winner records (no evidence) decide with MEDIUM confidence", () => {
    const res = matchResult(input(rounds(seq(13, 6), { evidenced: false })));
    expect(res).toMatchObject({ status: "WIN", confidence: "MEDIUM" });
    expect(res.reasons).toContain("legacy_winner_records");
  });
});

describe("surrender", () => {
  it("T surrender: the CT team that won the surrender round wins, played score kept", () => {
    // 10 rounds, A (CT) leads 4–6 when B (T) surrenders; the surrender round goes to A.
    const r = rounds("bbbbbbaaa" + "a", { lastReason: "t_surrender" });
    const res = matchResult(input(r, { integrity: done(10, "SURRENDER") }));
    expect(res).toMatchObject({
      status: "WIN",
      endReason: "SURRENDER",
      teamScore: 4,
      opponentScore: 6,
      source: "ROUND_DERIVED",
    });
    expect(res.tally?.total).toBe(10); // no fictitious rounds
  });

  it("CT surrender: the surrendering team loses", () => {
    const r = rounds("aaaaaaaaab", { lastReason: "ct_surrender" });
    const res = matchResult(input(r, { integrity: done(10, "SURRENDER") }));
    expect(res).toMatchObject({ status: "LOSS", teamScore: 9, opponentScore: 1 });
  });

  it("surrender with fewer than 13 rounds is fine; the gate already enforces ≥ 9", () => {
    const r = rounds("abababababa", { lastReason: null as unknown as string });
    expect(matchResult(input(r, { integrity: done(11, "SURRENDER") })).status).toBe("WIN");
  });

  it("surrender without an identifiable winner of the final round → UNKNOWN", () => {
    const r = rounds("aaaaaaaaa?");
    const res = matchResult(input(r, { integrity: done(10, "SURRENDER") }));
    expect(res).toMatchObject({ status: "UNKNOWN", reasons: ["surrender_winner_unknown"] });
  });

  it("a surrender reason that names the winner's own side → CONFLICT", () => {
    // Round 10: A is CT and wins, but the reason says CT surrendered.
    const r = rounds("bbbbbbbbba", { lastReason: "ct_surrender" });
    expect(matchResult(input(r, { integrity: done(10, "SURRENDER") })).status).toBe("CONFLICT");
  });
});

describe("provenance and conflicts", () => {
  const r = rounds(seq(13, 8));

  it("a trusted official result wins over the reconstruction and is labelled official", () => {
    const res = matchResult(
      input(r, {
        official: { result: "win", scorePlayer: 13, scoreOpponent: 8, source: "OFFICIAL_SOURCE" },
      }),
    );
    expect(res).toMatchObject({ status: "WIN", source: "OFFICIAL_SOURCE", playerResult: "win" });
    expect(res.derived).toMatchObject({ status: "WIN", teamScore: 13 });
  });

  it("a demo official result is DEMO_OFFICIAL", () => {
    expect(
      matchResult(
        input(r, {
          official: {
            result: "win",
            scorePlayer: null,
            scoreOpponent: null,
            source: "DEMO_OFFICIAL",
          },
        }),
      ).source,
    ).toBe("DEMO_OFFICIAL");
  });

  it("official and reconstruction disagreeing → CONFLICT, no result shown", () => {
    const res = matchResult(
      input(r, {
        official: { result: "loss", scorePlayer: 8, scoreOpponent: 13, source: "OFFICIAL_SOURCE" },
      }),
    );
    expect(res).toMatchObject({ status: "CONFLICT", source: "CONFLICT", playerResult: null });
    expect(res.reasons).toContain("official_differs_from_rounds");
    expect(res.derived?.status).toBe("WIN");
  });

  it("same outcome but different exact score → CONFLICT", () => {
    expect(
      matchResult(
        input(r, {
          official: { result: "win", scorePlayer: 13, scoreOpponent: 9, source: "OFFICIAL_SOURCE" },
        }),
      ).status,
    ).toBe("CONFLICT");
  });

  it("official result with no usable rounds (FACEIT without demo) stays official", () => {
    expect(
      matchResult({
        matchId: "f",
        rounds: null,
        playerKeys: [],
        integrity: null,
        official: { result: "loss", scorePlayer: 10, scoreOpponent: 13, source: "OFFICIAL_SOURCE" },
      }),
    ).toMatchObject({ status: "LOSS", source: "OFFICIAL_SOURCE", teamScore: 10, derived: null });
  });

  it("no official and no rounds → UNKNOWN (never zero)", () => {
    expect(
      matchResult({ matchId: "x", rounds: null, playerKeys: [], integrity: null, official: null }),
    ).toMatchObject({ status: "UNKNOWN", source: "UNKNOWN", teamScore: null, opponentScore: null });
  });

  it("is deterministic and recomputable (same input, same output; input not mutated)", () => {
    const i = input(rounds(seq(13, 9)));
    const snapshot = JSON.stringify(i);
    expect(matchResult(i)).toEqual(matchResult(JSON.parse(snapshot)));
    expect(JSON.stringify(i)).toBe(snapshot);
  });

  it("evidence change → recalculated result (no stale cache)", () => {
    const i = input(rounds(seq(13, 9)));
    expect(matchResult(i).status).toBe("WIN");
    for (const x of i.rounds ?? []) x.winnerSide = x.winnerSide ? other(x.winnerSide) : null;
    expect(matchResult(i).status).toBe("LOSS");
  });
});

describe("integrityFromJob", () => {
  it("reads only the cs2.match-integrity.v1 shape", () => {
    expect(
      integrityFromJob({
        contract: "cs2.match-integrity.v1",
        status: "MATCH_COMPLETED",
        eligible: true,
        endedBy: "NORMAL",
        validRounds: 30,
      }),
    ).toEqual({ status: "MATCH_COMPLETED", eligible: true, endedBy: "NORMAL", validRounds: 30 });
    expect(integrityFromJob(null)).toBeNull();
    expect(integrityFromJob({ contract: "other", status: "x" })).toBeNull();
    expect(integrityFromJob([1])).toBeNull();
  });
});
