import { describe, expect, it } from "vitest";

import { MAP_OVERVIEWS } from "@/lib/spatial/maps";

import { buildDetonations } from "../movement";

const dust2 = MAP_OVERVIEWS["de_dust2"]!;
const world = (rx: number, ry: number) => ({
  x: rx * dust2.scale + dust2.posX,
  y: dust2.posY - ry * dust2.scale,
  z: 0,
});

describe("cs2.utility-detonations.v1", () => {
  const rows = [
    { id: "a", round: 3, tick: 900, type: "smoke", position: world(500, 400), side: "T" as const },
    { id: "b", round: 3, tick: 800, type: "flash", position: null, side: "T" as const },
    { id: "c", round: 5, tick: 1200, type: "he", position: { x: 1, y: 2 }, side: "CT" as const },
    {
      id: "d",
      round: 6,
      tick: 1300,
      type: "incendiary",
      position: { x: 99999, y: -99999, z: 0 },
      side: "CT" as const,
    },
    {
      id: "e",
      round: 7,
      tick: 1400,
      type: "weapon_fire",
      position: world(1, 1),
      side: "CT" as const,
    },
    { id: "f", round: 8, tick: null, type: "smoke", position: world(1, 1), side: "CT" as const },
  ];
  it("draws only detonations with a full position on the radar; counts the rest honestly", () => {
    const d = buildDetonations("de_dust2", rows)!;
    expect(d.points.map((p) => p.id)).toEqual(["a"]);
    expect(d.points[0]).toMatchObject({
      type: "smoke",
      round: 3,
      side: "T",
      x: 500,
      y: 400,
      level: "default",
    });
    // a, b, c, d are grenades with a tick; e is not a grenade; f has no tick
    expect(d.coverage).toEqual({ thrown: 4, withPosition: 2, offFrame: 1 });
  });
  it("nothing on a map that is not validated", () => {
    expect(buildDetonations("de_overpass", rows)).toBeNull();
  });
});
