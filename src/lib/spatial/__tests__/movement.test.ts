import { describe, expect, it } from "vitest";

import { TRAJECTORY_GAP } from "@/lib/replay/trajectory";
import { MAP_OVERVIEWS, RADAR_SIZE } from "@/lib/spatial/maps";

import { buildMatchMovement, PRESENCE_GRID } from "../movement";

const dust2 = MAP_OVERVIEWS["de_dust2"]!;
const world = (rx: number, ry: number) => ({
  x: Math.round(rx * dust2.scale + dust2.posX),
  y: Math.round(dust2.posY - ry * dust2.scale),
  z: 0,
});
const encode = (samples: ({ x: number; y: number; z: number } | null)[]) => {
  const buf = Buffer.alloc(samples.length * 6);
  samples.forEach((s, i) => {
    buf.writeInt16LE(s ? s.x : TRAJECTORY_GAP, i * 6);
    buf.writeInt16LE(s ? s.y : TRAJECTORY_GAP, i * 6 + 2);
    buf.writeInt16LE(s ? s.z : TRAJECTORY_GAP, i * 6 + 4);
  });
  return buf.toString("base64");
};

describe("cs2.match-movement.v1 — own observed routes and sampled presence", () => {
  const rounds = [
    {
      round_number: 2,
      step_ticks: 32,
      sample_count: 5,
      own: {
        side: "T" as const,
        // alive, alive, gap, alive, dead
        xyz: encode([world(100, 100), world(110, 100), null, world(130, 100), world(140, 100)]),
        alive: "11110",
      },
    },
    { round_number: 1, step_ticks: 32, sample_count: 3, own: null },
    {
      round_number: 14,
      step_ticks: 32,
      sample_count: 3,
      own: {
        side: "CT" as const,
        xyz: encode([world(500, 500), world(500, 510), world(500, 520)]),
        alive: "1-1",
      },
    },
  ];

  it("routes join only consecutive observed alive samples; gaps and deaths split them", () => {
    const m = buildMatchMovement("de_dust2", rounds)!;
    expect(m.routes.map((r) => r.round)).toEqual([2, 14]);
    const r2 = m.routes[0]!;
    expect(r2.side).toBe("T");
    expect(r2.lines).toHaveLength(1); // [100,110] — 130 alone (gap before, death after) is not a line
    expect(r2.lines[0]!.points).toHaveLength(2);
    expect(r2.aliveSamples).toBe(3);
    // unknown alive flag ("-") is never counted as alive
    expect(m.routes[1]!.aliveSamples).toBe(2);
    expect(m.routes[1]!.lines).toHaveLength(0);
  });

  it("sampled presence = alive sample counts per cell, split by the real side of the round", () => {
    const m = buildMatchMovement("de_dust2", rounds)!;
    const total = m.presence.reduce((a, c) => a + c.samples, 0);
    expect(total).toBe(m.coverage.aliveSamples);
    expect(m.coverage).toMatchObject({
      roundsWithOwnTrajectory: 2,
      aliveSamples: 5,
      possibleSamples: 8,
    });
    expect(new Set(m.presence.map((c) => c.side))).toEqual(new Set(["T", "CT"]));
    for (const c of m.presence) {
      expect(c.cx).toBeGreaterThanOrEqual(0);
      expect(c.cx).toBeLessThan(PRESENCE_GRID);
    }
    // 100 px and 110 px fall in the same 32 px cell of a 1024 px radar
    expect(RADAR_SIZE / PRESENCE_GRID).toBe(32);
    expect(m.presence.find((c) => c.side === "T" && c.cx === 3)?.samples).toBe(2);
  });

  it("no data on a map that is not validated, and nothing for unknown maps", () => {
    expect(buildMatchMovement("de_overpass", rounds)).toBeNull();
    expect(buildMatchMovement(null, rounds)).toBeNull();
  });

  it("an off-frame position is a gap, never clamped", () => {
    const m = buildMatchMovement("de_dust2", [
      {
        round_number: 1,
        step_ticks: 32,
        sample_count: 2,
        own: { side: "T", xyz: encode([world(100, 100), world(5000, 5000)]), alive: "11" },
      },
    ])!;
    expect(m.coverage.offFrameSamples).toBe(1);
    expect(m.coverage.aliveSamples).toBe(1);
  });
});
