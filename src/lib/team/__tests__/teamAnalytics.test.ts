import { describe, expect, it } from "vitest";

import {
  evolution,
  lineups,
  outcome,
  pairRecords,
  playerComparison,
  teamOverview,
  type AnalyticsMatch,
} from "@/lib/team/teamAnalytics";

const met = (rating: number, adr: number) => ({
  rating,
  adr,
  kast: 70,
  hsPercent: 40,
  firstKills: 3,
  firstDeaths: 2,
  tradeKills: 2,
  clutchWins: 1,
  utilityDamage: 90,
  flashAssists: 2,
});
const m = (
  i: number,
  map: string,
  w: number | null,
  l: number | null,
  members: string[],
  mvp: string | null = null,
): AnalyticsMatch => ({
  id: `m${i}`,
  map,
  playedAt: `2026-12-0${i}T20:00:00Z`,
  roundsWon: w,
  roundsLost: l,
  members,
  metrics: Object.fromEntries(
    members
      .filter((x) => x !== "e")
      .map((x) => [x, met(x === "a" ? 1.2 : 1.0, x === "a" ? 90 : 75)]),
  ),
  mvp,
});

const ms = [
  m(1, "de_mirage", 13, 8, ["a", "b", "c"], "a"),
  m(2, "de_mirage", 9, 13, ["a", "b", "c"], "b"),
  m(3, "de_mirage", 13, 5, ["a", "b", "c", "e"], "a"),
  m(4, "de_inferno", 13, 11, ["a", "b", "d"], "a"),
  m(5, "de_inferno", 7, 13, ["a", "b", "d"]),
  m(6, "de_inferno", 4, 13, ["a", "b", "d"]),
  m(7, "de_nuke", null, null, ["a", "b", "c"]),
];

describe("cs2.team-analytics.v1", () => {
  it("overview: W/L only from decided matches; best/worst map need >= 3 matches", () => {
    const o = teamOverview(ms);
    expect(o).toMatchObject({ matches: 7, decided: 6, wins: 3, losses: 3, winRate: 50 });
    expect(o.recentForm).toEqual([null, "L", "L", "W", "W"]);
    expect(o.bestMap).toBe("mirage");
    expect(o.worstMap).toBe("inferno");
    expect(outcome({ roundsWon: 12, roundsLost: 12 })).toBe("D");
  });

  it("player comparison averages OFFICIAL rows only and counts MVPs", () => {
    const pc = playerComparison(ms, ["a", "e"]);
    expect(pc[0]).toMatchObject({
      memberId: "a",
      matches: 7,
      withMetrics: 7,
      mvps: 3,
      rating: 1.2,
      adr: 90,
      openingNet: 1,
    });
    expect(pc[1]).toMatchObject({ memberId: "e", matches: 1, withMetrics: 0, rating: null });
  });

  it("evolution compares full windows only", () => {
    const ev = evolution(ms);
    expect(ev[0]).toMatchObject({ window: 5, matches: 5 });
    expect(ev[0]?.previousWinRate).toBeNull();
    expect(ev[1]?.winRate).toBeNull();
  });

  it("lineups and pairs keep samples; pairs below the minimum are not highlighted", () => {
    const lu = lineups(ms, ["a", "b", "c"]);
    expect(lu[0]).toMatchObject({ members: ["a", "b", "c"], matches: 3, current: true });
    expect(lu.find((x) => x.members.includes("d"))?.current).toBe(false);
    const pr = pairRecords(ms);
    expect(pr.find((p) => p.a === "a" && p.b === "b")).toMatchObject({
      matches: 7,
      enoughSample: true,
    });
    expect(pr.find((p) => p.a === "a" && p.b === "e")).toMatchObject({
      matches: 1,
      enoughSample: false,
    });
  });
});
