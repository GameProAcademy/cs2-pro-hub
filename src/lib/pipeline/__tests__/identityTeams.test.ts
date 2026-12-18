import { describe, expect, it } from "vitest";

import { demoTeamName, teamColumns, teamGroupsFromRounds } from "@/lib/pipeline/identityTeams";

const p = (key: string, group: 0 | 1 | null | undefined, team: string | null = null) => ({
  participantKey: key,
  nickname: key,
  team,
  group,
});

describe("Quem é você nesta demo? — two team columns", () => {
  it("places each player by the side of the first round he appears in (halftime swap ignored)", () => {
    const rows = [
      { participantKey: "a", roundNumber: 13, side: "T" },
      { participantKey: "a", roundNumber: 1, side: "CT" },
      { participantKey: "b", roundNumber: 1, side: "t" },
      { participantKey: "b", roundNumber: 13, side: "CT" },
      // Joined late: his first round decides.
      { participantKey: "c", roundNumber: 5, side: "T" },
      { participantKey: "d", roundNumber: 1, side: "SPECTATOR" },
      { participantKey: null, roundNumber: 1, side: "CT" },
    ];
    const groups = teamGroupsFromRounds(rows);
    expect(Object.fromEntries(groups)).toEqual({ a: 0, b: 1, c: 1 });
  });

  it("splits 5 + 5, CT starters on the left, keeping the original index", () => {
    const players = [
      p("TrizT", 0),
      p("benizin", 1),
      p("dxtzin", 0),
      p("Nog", 1),
      p("trax", 0),
      p("LN7-", 1),
      p("Rhz-", 0),
      p("sNtcy", 1),
      p("lucaszy7", 0),
      p("gurking-", 1),
    ];
    const columns = teamColumns(players);
    expect(columns).not.toBeNull();
    expect(columns![0].members.map((m) => m.participant.participantKey)).toEqual([
      "TrizT",
      "dxtzin",
      "trax",
      "Rhz-",
      "lucaszy7",
    ]);
    expect(columns![1].members.map((m) => m.index)).toEqual([1, 3, 5, 7, 9]);
    expect(columns![0].label).toBeNull();
    expect(columns![1].label).toBeNull();
  });

  it("shows a header only when the demo names the whole team; sides are never names", () => {
    const named = teamColumns([
      p("a", 0, "Team Liquid"),
      p("b", 0, "Team Liquid"),
      p("c", 1, "FURIA"),
      p("d", 1, null),
    ]);
    expect(named![0].label).toBe("Team Liquid");
    expect(named![1].label).toBeNull();
    for (const side of ["CT", "T", "Terrorist", "TEAM_3", "team 2", "  "]) {
      expect(demoTeamName(side), side).toBeNull();
    }
    const same = teamColumns([p("a", 0, "Mix"), p("b", 1, "Mix")]);
    expect(same![0].label).toBeNull();
    expect(same![1].label).toBeNull();
  });

  it("falls back to the single list when the players cannot be split into two teams", () => {
    expect(teamColumns([p("a", 0), p("b", null)])).toBeNull();
    expect(teamColumns([p("a", 0), p("b", undefined)])).toBeNull();
    expect(teamColumns([p("a", 0), p("b", 0)])).toBeNull();
    expect(teamColumns([p("a", 1)])).toBeNull();
    expect(teamColumns([])).toBeNull();
  });
});
