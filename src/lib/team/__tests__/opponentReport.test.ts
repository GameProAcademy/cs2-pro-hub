import { describe, expect, it } from "vitest";

import { opponentReport, type OppRound } from "@/lib/team/opponentReport";

const TEAM = new Set(["a", "b", "c"]);
const r = (
  matchId: string,
  round: number,
  teamSide: "CT" | "T",
  winningSide: "CT" | "T",
  events: OppRound["events"] = [],
): OppRound => ({
  matchId,
  map: "de_mirage",
  round,
  teamSide,
  winningSide,
  events,
});

describe("cs2.team-opponent-report.v1", () => {
  it("reads the OTHER side as the opponent and labels small samples", () => {
    const rep = opponentReport(
      [
        r("m1", 1, "T", "CT", [
          { type: "kill", actor: "x", victim: "a", tick: 10 },
          { type: "smoke", actor: "y", victim: null, tick: 5 },
        ]),
        r("m1", 2, "T", "T", [
          { type: "kill", actor: "a", victim: "x", tick: 10 },
          { type: "smoke", actor: "a", victim: null, tick: 5 },
        ]),
        r("m1", 13, "CT", "T", [{ type: "bomb_plant", actor: "x", victim: null, tick: 99 }]),
      ],
      TEAM,
    );
    expect(rep.matches).toBe(1);
    expect(rep.smallSample).toBe(true);
    expect(rep.sides.ct).toEqual({ played: 2, won: 1 });
    expect(rep.sides.t).toEqual({ played: 1, won: 1 });
    expect(rep.pistol).toEqual({ played: 2, won: 2 });
    expect(rep.entries).toEqual({ duels: 2, won: 1 });
    expect(rep.retakes).toEqual({ played: 0, won: 0 });
    expect(rep.utilityPerRound.smoke).toBeCloseTo(1 / 3, 2);
    expect(rep.unavailable).toEqual(["economy", "positions"]);
  });
  it("opponent retakes: opponent on CT with a plant", () => {
    const rep = opponentReport(
      [r("m1", 5, "T", "CT", [{ type: "bomb_plant", actor: "a", victim: null, tick: 1 }])],
      TEAM,
    );
    expect(rep.retakes).toEqual({ played: 1, won: 1 });
  });
  it(">= 3 linked matches is no longer a small sample", () => {
    expect(
      opponentReport([r("m1", 1, "T", "T"), r("m2", 1, "T", "T"), r("m3", 1, "T", "T")], TEAM)
        .smallSample,
    ).toBe(false);
  });
});
