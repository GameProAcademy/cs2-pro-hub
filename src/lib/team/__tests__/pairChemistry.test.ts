import { describe, expect, it } from "vitest";

import {
  MIN_SHARED_MATCHES,
  MIN_SHARED_ROUNDS,
  pairChemistry,
  type ChemEvent,
  type ChemMatch,
  type Side,
} from "@/lib/team/pairChemistry";

// team members A, B, C (tokens a, b, c) always CT; enemies x, y, z always T; random teammate r (CT)
const members = { a: "A", b: "B", c: "C" };
const sides: Record<string, Side> = { a: "ct", b: "ct", c: "ct", r: "ct", x: "t", y: "t", z: "t" };
const match = (events: ChemEvent[], rounds = 24): ChemMatch => ({
  members,
  side: (_r, tok) => sides[tok] ?? null,
  rounds: Array.from({ length: rounds }, (_, i) => i + 1),
  events,
});
const kill = (
  round: number,
  t: number,
  actor: string,
  victim: string,
  assister: string | null = null,
): ChemEvent => ({
  round,
  t,
  type: "kill",
  actor,
  victim,
  assister,
});
const flash = (
  round: number,
  t: number,
  actor: string,
  victim: string,
  duration = 2,
): ChemEvent => ({
  round,
  t,
  type: "flash",
  actor,
  victim,
  duration,
});
const pair = (res: ReturnType<typeof pairChemistry>, a: string, b: string) =>
  res.find((p) => p.a === a && p.b === b);

describe("pairChemistry — sample threshold", () => {
  it("below 3 matches / 60 rounds: no rates, explicit insufficient sample", () => {
    const res = pairChemistry([match([kill(1, 10, "x", "a"), kill(1, 12, "b", "x")])]);
    const ab = pair(res, "A", "B");
    expect(ab?.status).toBe("insufficient_sample");
    expect(ab?.sharedRounds).toBe(24);
    expect(ab?.matches).toBe(1);
    expect(ab?.trades).toBeNull();
    expect(ab?.per100).toBeNull();
  });
  it("thresholds are 60 rounds and 3 matches", () => {
    expect(MIN_SHARED_ROUNDS).toBe(60);
    expect(MIN_SHARED_MATCHES).toBe(3);
    const res = pairChemistry([match([], 24), match([], 24), match([], 24)]);
    expect(pair(res, "A", "B")?.status).toBe("ok");
    expect(pair(res, "A", "B")?.per100).toEqual({
      trades: 0,
      flashAssists: 0,
      killAssists: 0,
      teamFlashes: 0,
    });
  });
});

describe("pairChemistry — events", () => {
  const three = (events: ChemEvent[]) => pairChemistry([match(events), match([]), match([])]);

  it("trade only inside 5 s, by a member, on the enemy who killed the member", () => {
    const res = three([
      kill(1, 10, "x", "a"),
      kill(1, 14, "b", "x"), // B trades A (4 s)
      kill(2, 10, "y", "a"),
      kill(2, 16, "b", "y"), // too late (6 s)
      kill(3, 10, "z", "a"),
      kill(3, 11, "b", "y"), // B killed another enemy: no trade
      kill(4, 10, "x", "c"),
      kill(4, 12, "r", "x"), // random teammate refrag: not a member pair
    ]);
    expect(pair(res, "A", "B")?.trades).toBe(1);
    expect(pair(res, "A", "C")?.trades).toBe(0);
    expect(pair(res, "B", "C")?.trades).toBe(0);
  });

  it("flash assist: enemy blinded >= 1 s by one member, killed by another within 3 s", () => {
    const res = three([
      flash(5, 20, "a", "x"),
      kill(5, 22, "b", "x"), // A→B flash assist
      flash(6, 20, "a", "y", 0.5),
      kill(6, 21, "b", "y"), // too short a blind
      flash(7, 20, "a", "z"),
      kill(7, 24, "b", "z"), // too late (4 s)
      flash(8, 20, "a", "x"),
      kill(8, 21, "a", "x"), // own kill: not a pair action
    ]);
    expect(pair(res, "A", "B")?.flashAssists).toBe(1);
  });

  it("kill assists and team flashes between members, symmetric pair", () => {
    const res = three([
      kill(9, 5, "a", "x", "c"),
      kill(10, 5, "c", "y", "a"),
      flash(11, 3, "b", "c"), // B blinds C: team flash
      flash(12, 3, "b", "r"), // random teammate: ignored
    ]);
    expect(pair(res, "A", "C")?.killAssists).toBe(2);
    expect(pair(res, "B", "C")?.teamFlashes).toBe(1);
    expect(pair(res, "A", "B")?.teamFlashes).toBe(0);
    expect(pair(res, "A", "C")?.per100?.killAssists).toBe(2.8); // 2 / 72 rounds * 100
  });

  it("events with unknown sides are skipped, never guessed", () => {
    const m: ChemMatch = {
      ...match([kill(1, 1, "x", "a"), kill(1, 2, "b", "x")]),
      side: () => null,
    };
    // the unknown-side match adds no shared round; three other matches make the sample
    const res = pairChemistry([m, match([]), match([]), match([])]);
    expect(pair(res, "A", "B")?.sharedRounds).toBe(72);
    expect(pair(res, "A", "B")?.matches).toBe(3);
    expect(pair(res, "A", "B")?.trades).toBe(0);
  });
});
