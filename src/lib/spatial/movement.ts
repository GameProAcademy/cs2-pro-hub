/**
 * VGL 7.0 — `cs2.match-movement.v1`: the caller's OWN observed movement in ONE match, built from
 * the stored `cs2.round-trajectory.v1` samples (no new parsing, no new persistence). Pure.
 *
 * Semantics (resolves the PM1 L02 note in docs/reference/SPATIAL_HEATMAP.md, which predates the
 * PM2 trajectories):
 *  - ROUTES: per round, the player's observed radar positions while ALIVE; consecutive observed
 *    samples are joined only when both are alive and present (same rule as the 2D replay); gaps
 *    split the route. These are SAMPLED positions joined by straight lines, not a continuous
 *    movement trace.
 *  - SAMPLED PRESENCE: number of alive position SAMPLES per grid cell, split by the player's
 *    real side in that round. It is a count of samples, not time spent ("permanência"), not
 *    exposure and not occupancy probability. Samples are equally spaced in ticks within a round
 *    (`step_ticks`), which is stated with the counts.
 *  - Levels (nuke/train/vertigo) are separate planes: a route never joins two levels, and every
 *    cell carries its level.
 *  - Only on a VALIDATED map; a world position outside the radar frame is a gap (never clamped).
 */
import { mapSupport, RADAR_SIZE, worldToRadar, type MapLevel } from "./maps";
import { decodeAlive, decodeSamples } from "@/lib/replay/trajectory";

export const MATCH_MOVEMENT_VERSION = "cs2.match-movement.v1";
export const PRESENCE_GRID = 32;

export interface MovementRoundInput {
  round_number: number;
  step_ticks: number;
  sample_count: number;
  /** Only the caller's own trajectory row ({participant_key, side, xyz, alive}). */
  own: { side: "T" | "CT"; xyz: string; alive: string } | null;
}

export interface MovementRoute {
  round: number;
  side: "T" | "CT";
  stepTicks: number;
  /** Polylines in radar pixels; each is one unbroken run of observed alive samples on one level. */
  lines: Array<{ level: MapLevel; points: Array<[number, number]> }>;
  aliveSamples: number;
  possibleSamples: number;
}

export interface PresenceCell {
  level: MapLevel;
  side: "T" | "CT";
  cx: number;
  cy: number;
  samples: number;
}

export interface MatchMovement {
  version: typeof MATCH_MOVEMENT_VERSION;
  map: string;
  grid: number;
  routes: MovementRoute[];
  presence: PresenceCell[];
  coverage: {
    roundsWithOwnTrajectory: number;
    aliveSamples: number;
    possibleSamples: number;
    offFrameSamples: number;
  };
}

export function buildMatchMovement(
  map: string | null,
  rounds: MovementRoundInput[],
): MatchMovement | null {
  const support = mapSupport(map);
  if (support.status !== "SUPPORTED" || !map) return null;
  const cell = RADAR_SIZE / PRESENCE_GRID;
  const presence = new Map<string, PresenceCell>();
  const routes: MovementRoute[] = [];
  let aliveTotal = 0;
  let possibleTotal = 0;
  let offFrame = 0;
  for (const r of [...rounds].sort((a, b) => a.round_number - b.round_number)) {
    if (!r.own) continue;
    const samples = decodeSamples(r.own.xyz, r.sample_count);
    const alive = decodeAlive(r.own.alive);
    const lines: MovementRoute["lines"] = [];
    let current: { level: MapLevel; points: Array<[number, number]> } | null = null;
    let aliveSamples = 0;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const isAlive = alive[i] === true;
      let pt: { x: number; y: number; level: MapLevel } | null = null;
      if (s && isAlive) {
        const radar = worldToRadar(support.overview, s);
        if (radar.ok) pt = radar.point;
        else offFrame += 1;
      }
      if (!pt) {
        if (current && current.points.length > 1) lines.push(current);
        current = null;
        continue;
      }
      aliveSamples += 1;
      const x = Math.round(pt.x * 10) / 10;
      const y = Math.round(pt.y * 10) / 10;
      if (!current || current.level !== pt.level) {
        if (current && current.points.length > 1) lines.push(current);
        current = { level: pt.level, points: [] };
      }
      current.points.push([x, y]);
      const cx = Math.min(PRESENCE_GRID - 1, Math.floor(pt.x / cell));
      const cy = Math.min(PRESENCE_GRID - 1, Math.floor(pt.y / cell));
      const key = `${pt.level}|${r.own.side}|${cx}|${cy}`;
      const c = presence.get(key) ?? { level: pt.level, side: r.own.side, cx, cy, samples: 0 };
      c.samples += 1;
      presence.set(key, c);
    }
    if (current && current.points.length > 1) lines.push(current);
    aliveTotal += aliveSamples;
    possibleTotal += r.sample_count;
    routes.push({
      round: r.round_number,
      side: r.own.side,
      stepTicks: r.step_ticks,
      lines,
      aliveSamples,
      possibleSamples: r.sample_count,
    });
  }
  return {
    version: MATCH_MOVEMENT_VERSION,
    map,
    grid: PRESENCE_GRID,
    routes,
    presence: [...presence.values()].sort(
      (a, b) =>
        a.level.localeCompare(b.level) ||
        a.side.localeCompare(b.side) ||
        a.cy - b.cy ||
        a.cx - b.cx,
    ),
    coverage: {
      roundsWithOwnTrajectory: routes.length,
      aliveSamples: aliveTotal,
      possibleSamples: possibleTotal,
      offFrameSamples: offFrame,
    },
  };
}

/* ------------------------------------------------------------ detonations (cs2.utility-detonations.v1) */

export const UTILITY_DETONATIONS_VERSION = "cs2.utility-detonations.v1";
export type DetonationType = "flash" | "smoke" | "he" | "incendiary";

export interface DetonationInput {
  id: string;
  round: number;
  tick: number | null;
  type: string;
  /** round_events.data.detonation_position (world units), as recorded by the parser. */
  position: { x?: unknown; y?: unknown; z?: unknown } | null;
  side: "T" | "CT" | null;
}

export interface DetonationPoint {
  id: string;
  round: number;
  tick: number;
  type: DetonationType;
  side: "T" | "CT" | null;
  x: number;
  y: number;
  level: MapLevel;
}

export interface UtilityDetonations {
  version: typeof UTILITY_DETONATIONS_VERSION;
  map: string;
  points: DetonationPoint[];
  coverage: { thrown: number; withPosition: number; offFrame: number };
}

/**
 * Pure: the caller's OWN grenade detonation points (never flight paths: the contract only has the
 * detonation position, parser R5.8.30). An event without a full position is counted, not drawn.
 */
export function buildDetonations(
  map: string | null,
  rows: DetonationInput[],
): UtilityDetonations | null {
  const support = mapSupport(map);
  if (support.status !== "SUPPORTED" || !map) return null;
  const TYPES = new Set(["flash", "smoke", "he", "incendiary"]);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  let thrown = 0;
  let offFrame = 0;
  const points: DetonationPoint[] = [];
  for (const r of rows) {
    if (!TYPES.has(r.type) || r.tick === null || !Number.isFinite(r.tick)) continue;
    thrown += 1;
    const x = num(r.position?.x);
    const y = num(r.position?.y);
    const z = num(r.position?.z);
    if (x === null || y === null || z === null) continue;
    const radar = worldToRadar(support.overview, { x, y, z });
    if (!radar.ok) {
      offFrame += 1;
      continue;
    }
    points.push({
      id: r.id,
      round: r.round,
      tick: r.tick,
      type: r.type as DetonationType,
      side: r.side,
      x: Math.round(radar.point.x * 10) / 10,
      y: Math.round(radar.point.y * 10) / 10,
      level: radar.point.level,
    });
  }
  points.sort((a, b) => a.round - b.round || a.tick - b.tick || a.id.localeCompare(b.id));
  return {
    version: UTILITY_DETONATIONS_VERSION,
    map,
    points,
    coverage: { thrown, withPosition: points.length + offFrame, offFrame },
  };
}
