import { describe, expect, it } from "vitest";

import {
  MVP_WEIGHTS,
  TEAM_MVP_VERSION,
  teamMatchMvp,
  type MvpInput,
} from "@/lib/team/teamMatchMvp";

const p = (id: string, o: Partial<MvpInput> = {}): MvpInput => ({
  memberId: id,
  rating: 1,
  adr: 80,
  kast: 70,
  firstKills: 3,
  firstDeaths: 3,
  tradeKills: 2,
  clutchWins: 1,
  utilityDamage: 100,
  flashAssists: 2,
  winRoundKills: 10,
  ...o,
});

describe("cs2.team-match-mvp.v1", () => {
  it("weights follow the plan and sum to 1", () => {
    expect(TEAM_MVP_VERSION).toBe("cs2.team-match-mvp.v1");
    expect(Object.values(MVP_WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });

  it("states: MVP (>=3), PARTIAL (2), INSUFFICIENT_SAMPLE (<2)", () => {
    expect(teamMatchMvp([p("a")]).state).toBe("INSUFFICIENT_SAMPLE");
    expect(teamMatchMvp([p("a")]).mvp).toBeNull();
    expect(teamMatchMvp([p("a"), p("b", { rating: 1.3 })]).state).toBe("PARTIAL");
    expect(teamMatchMvp([p("a"), p("b"), p("c")]).state).toBe("MVP");
    // a member without official metrics is not eligible
    expect(teamMatchMvp([p("a"), p("b", { rating: null, adr: null })]).state).toBe(
      "INSUFFICIENT_SAMPLE",
    );
  });

  it("the clearly better match wins and the reasons are real values", () => {
    const r = teamMatchMvp([
      p("a"),
      p("b", { rating: 1.5, adr: 110, clutchWins: 3, firstKills: 7 }),
      p("c", { rating: 0.8, adr: 60 }),
    ]);
    expect(r.mvp).toBe("b");
    expect(r.ranking[0]?.reasons.length).toBe(3);
    expect(r.ranking[0]?.reasons.map((x) => x.component)).toContain("rating");
    expect(r.ranking[0]?.reasons.find((x) => x.component === "rating")?.value).toBe(1.5);
  });

  it("NULL is not zero: a missing component is left out and its weight redistributed", () => {
    const withNull = teamMatchMvp([p("a", { kast: null, rating: 1.4 }), p("b"), p("c")]);
    const a = withNull.ranking.find((x) => x.memberId === "a");
    expect(a?.components.kast).toBeUndefined();
    const total = Object.values(a?.components ?? {}).reduce(
      (s, c) => s + (c?.contribution ?? 0),
      0,
    );
    expect(total).toBeCloseTo(a?.score ?? 0, 2);
    expect(a?.score).toBeLessThanOrEqual(1);
  });

  it("tie-break: rating, then ADR, then id (deterministic)", () => {
    const same = teamMatchMvp([p("b"), p("a"), p("c")]);
    expect(same.ranking.map((x) => x.memberId)).toEqual(["a", "b", "c"]);
    expect(teamMatchMvp([p("a"), p("b"), p("c")]).mvp).toBe(
      teamMatchMvp([p("c"), p("b"), p("a")]).mvp,
    );
  });
});
