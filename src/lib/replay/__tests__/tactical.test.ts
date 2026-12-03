import { describe, expect, it } from "vitest";

import type { ReplayPlayer, ReplaySegment } from "../segment";
import {
  activeUtility,
  clutchStart,
  focusEvents,
  playerStateAt,
  roundJumps,
  timelineMarkers,
  tradeKillIds,
  trailUpTo,
} from "../tactical";

const pt = (x: number): [number, number, "default"] => [x, x, "default"];
function player(
  slot: string,
  side: "T" | "CT",
  alive: (boolean | null)[],
  pts?: (number | null)[],
): ReplayPlayer {
  const points = (pts ?? alive.map((_, i) => i * 10)).map((v) => (v === null ? null : pt(v)));
  return {
    slot,
    side,
    isYou: slot === "you",
    points,
    alive,
    interpolable: points.map(
      (p, i) =>
        i + 1 < points.length &&
        p !== null &&
        points[i + 1] !== null &&
        alive[i] === true &&
        alive[i + 1] === true,
    ),
    observedSamples: points.filter(Boolean).length,
  };
}

// 64 ticks/s, step 64 → one sample per second; 11 samples.
const T = (n: number) => 1000 + n * 64;
function seg(over: Partial<ReplaySegment> = {}): ReplaySegment {
  const A = [true, true, true, true, true, true, true, true, true, true, true];
  return {
    version: "cs2.replay-segment.v1",
    round: 3,
    firstTick: 1000,
    endTick: T(10),
    stepTicks: 64,
    sampleCount: 11,
    ticksPerSecond: 64,
    players: [
      player("you", "CT", A),
      player("ally:1", "CT", [
        true,
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
      ]),
      player("enemy:1", "T", [
        true,
        true,
        true,
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
      ]),
      player("enemy:2", "T", A),
    ],
    events: [
      {
        id: "k1",
        tick: T(3),
        type: "kill",
        actorSlot: "enemy:1",
        victimSlot: "ally:1",
        weapon: "ak47",
        headshot: true,
        involvesYou: false,
      },
      {
        id: "k2",
        tick: T(5),
        type: "kill",
        actorSlot: "you",
        victimSlot: "enemy:1",
        weapon: "m4a1",
        headshot: false,
        involvesYou: true,
      },
      {
        id: "p1",
        tick: T(7),
        type: "bomb_plant",
        actorSlot: "enemy:2",
        victimSlot: null,
        weapon: null,
        headshot: null,
        involvesYou: false,
      },
      {
        id: "k3",
        tick: T(9),
        type: "kill",
        actorSlot: "enemy:2",
        victimSlot: "you",
        weapon: "ak47",
        headshot: true,
        involvesYou: true,
      },
    ],
    utility: [
      { id: "u1", tick: T(2), type: "smoke", actorSlot: "you", involvesYou: true, point: pt(50) },
      {
        id: "u2",
        tick: T(4),
        type: "flash",
        actorSlot: "enemy:2",
        involvesYou: false,
        point: null,
      },
    ],
    coverage: { players: 4, observedSamples: 44, possibleSamples: 44 },
    ...over,
  };
}

describe("VGL7 tactical replay — pure presentation", () => {
  it("timeline markers only for events that exist, with opening / trade / headshot / death", () => {
    const m = timelineMarkers(seg(), "you");
    expect(m.map((x) => x.key)).toEqual(["u1", "k1", "u2", "k2", "p1", "k3"]);
    expect(m.find((x) => x.key === "k1")!.kinds).toEqual(["kill", "headshot", "opening"]);
    // you killed the enemy who had just killed your teammate (2 s < 5 s window) → trade
    expect(m.find((x) => x.key === "k2")!.kinds).toContain("trade");
    // 4 s after you killed his teammate → also a trade (TRADE_WINDOW_SECONDS = 5)
    expect(m.find((x) => x.key === "k3")!.kinds).toEqual(["death", "headshot", "trade"]);
    expect(m.find((x) => x.key === "k3")!.focus).toBe(true);
    expect(m.find((x) => x.key === "k3")!.at).toBeCloseTo(0.9);
  });
  it("no proven tick rate → no trade marker (never assumes 64 ticks/s)", () => {
    expect(tradeKillIds(seg({ ticksPerSecond: null })).size).toBe(0);
  });
  it("trade window is respected (TRADE_WINDOW_SECONDS)", () => {
    const s = seg();
    s.events[1] = { ...s.events[1]!, tick: T(3) + 64 * 6 };
    expect(tradeKillIds(s).has("k2")).toBe(false);
  });
  it("round jumps exist only for real events", () => {
    expect(roundJumps(seg(), "you")).toEqual({
      firstKill: 3,
      firstDeath: 9,
      plant: 7,
      defuse: null,
      clutch: 3, // 1v2 once the teammate dies
      lastEvent: 9,
    });
    // No events: no event jumps (the clutch comes from the observed alive flags only).
    expect(roundJumps(seg({ events: [], utility: [] }), "you")).toEqual({
      firstKill: null,
      firstDeath: null,
      plant: null,
      defuse: null,
      clutch: 3,
      lastEvent: null,
    });
  });
  it("clutch start needs every alive flag observed", () => {
    const s = seg();
    const flags: (boolean | null)[] = [
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ];
    flags[3] = null;
    s.players[3] = player("enemy:2", "T", flags);
    expect(clutchStart(s, "you")).toBe(4);
    expect(clutchStart(s, null)).toBeNull();
  });
  it("trail joins only consecutive interpolable samples (gaps stay gaps)", () => {
    const p = player("you", "CT", [true, true, true, true, true], [0, 10, null, 30, 40]);
    expect(trailUpTo(p, 4)).toEqual([
      [
        [0, 0],
        [10, 10],
      ],
      [
        [30, 30],
        [40, 40],
      ],
    ]);
    expect(trailUpTo(p, 1.6)).toEqual([
      [
        [0, 0],
        [10, 10],
      ],
    ]);
    expect(trailUpTo(p, 0)).toEqual([]);
  });
  it("player state: dead is final for the round; unknown is 'not observed'", () => {
    const p = player("x", "T", [true, null, false, null], [0, null, 20, null]);
    expect(playerStateAt(p, 0)).toBe("alive");
    expect(playerStateAt(p, 1)).toBe("not_observed");
    expect(playerStateAt(p, 3)).toBe("dead");
  });
  it("focus events and active detonations (no point → not drawn)", () => {
    expect(focusEvents(seg(), "you").kills.map((e) => e.id)).toEqual(["k2"]);
    expect(focusEvents(seg(), "you").deaths.map((e) => e.id)).toEqual(["k3"]);
    expect(activeUtility(seg(), 3).map((u) => u.id)).toEqual(["u1"]);
    expect(activeUtility(seg(), 4.5).map((u) => u.id)).toEqual(["u1"]);
    expect(activeUtility(seg(), 11).map((u) => u.id)).toEqual([]);
  });
});
