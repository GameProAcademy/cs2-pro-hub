import { describe, expect, it } from "vitest";

import { replayLink, teamFindings, type FindingRound } from "@/lib/team/teamFindings";

const TEAM = new Set(["a", "b", "c", "d", "e"]);
const k = (tick: number, actor: string, victim: string, time: number | null = tick / 64) => ({
  tick,
  time,
  type: "kill",
  actor,
  victim,
});
const r = (
  round: number,
  teamSide: "CT" | "T",
  winningSide: "CT" | "T",
  events: FindingRound["events"],
): FindingRound => ({ matchId: "m1", round, teamSide, winningSide, events });

describe("cs2.team-findings.v1", () => {
  it("untraded entry in a lost round is an error with evidence; a traded one is not", () => {
    const res = teamFindings(
      [
        r(1, "T", "CT", [k(640, "x", "a"), k(1600, "b", "y")]),
        r(2, "T", "CT", [k(640, "x", "a"), k(700, "b", "x")]),
      ],
      TEAM,
    );
    const f = res.findings.find((x) => x.kind === "untraded_entry");
    expect(f).toMatchObject({ type: "error", sample: 2 });
    expect(f?.rounds).toEqual([{ matchId: "m1", round: 1, tick: 640 }]);
    expect(replayLink(f!.rounds[0]!)).toBe("/matches/m1?tab=replay&round=1&tick=640");
  });

  it("advantage lost vs disadvantage converted", () => {
    const res = teamFindings(
      [r(1, "CT", "T", [k(100, "a", "x")]), r(2, "CT", "CT", [k(100, "x", "a")])],
      TEAM,
    );
    expect(res.findings.find((x) => x.kind === "advantage_lost")?.rounds.length).toBe(1);
    expect(res.findings.find((x) => x.kind === "disadvantage_converted")?.type).toBe("strength");
  });

  it("plant lost (T) and retakes (CT) use the plant tick", () => {
    const plant = { tick: 3000, time: 47, type: "bomb_plant", actor: null, victim: null };
    const res = teamFindings(
      [r(1, "T", "CT", [plant]), r(2, "CT", "CT", [plant]), r(3, "CT", "T", [plant])],
      TEAM,
    );
    expect(res.findings.find((x) => x.kind === "plant_lost")?.rounds[0]?.tick).toBe(3000);
    expect(res.findings.find((x) => x.kind === "retake_won")?.rounds.length).toBe(1);
    expect(res.findings.find((x) => x.kind === "retake_lost")?.sample).toBe(2);
  });

  it("consistent trades need >= 5 opening deaths and >= 50% traded", () => {
    const traded = (n: number) => r(n, "T", "T", [k(100, "x", "a"), k(200, "b", "x")]);
    expect(
      teamFindings([1, 2, 3, 4].map(traded), TEAM).findings.some(
        (f) => f.kind === "consistent_trades",
      ),
    ).toBe(false);
    expect(
      teamFindings([1, 2, 3, 4, 5].map(traded), TEAM).findings.find(
        (f) => f.kind === "consistent_trades",
      )?.sample,
    ).toBe(5);
  });

  it("rounds without side are skipped; eco findings are reported unavailable, never guessed", () => {
    const res = teamFindings(
      [{ matchId: "m", round: 1, teamSide: null, winningSide: "T", events: [] }],
      TEAM,
    );
    expect(res.analyzedRounds).toBe(0);
    expect(res.unavailable).toEqual(["eco_lost", "anti_eco"]);
  });
});
