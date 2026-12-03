/**
 * VGL 7.0 — Tactical Replay, pure presentation over `cs2.replay-segment.v1` (no new data):
 *  - timeline markers for events that EXIST in the segment (kill, death of the focused player,
 *    headshot, opening kill, trade, plant, defuse, explosion, grenade detonations);
 *  - round jumps (first kill, focused player's first death, plant, defuse, clutch start, last
 *    event) — a jump is null when the round has no such event;
 *  - the focused player's observed trail up to the current position (only consecutive
 *    interpolable samples are joined: gaps stay gaps);
 *  - per-player state at the current position (alive / dead / not observed).
 *
 * Trades reuse TRADE_WINDOW_SECONDS (cs2.rounds.v1 definition) and are only marked when the
 * round proves its tick rate (`ticksPerSecond`); otherwise no trade marker is shown. The clutch
 * start is only reported when every player's alive flag at that sample is OBSERVED.
 */
import { TRADE_WINDOW_SECONDS } from "@/config/pipeline";

import type { ReplayEvent, ReplayPlayer, ReplaySegment, ReplayUtility } from "./segment";

export type MarkerKind =
  | "kill"
  | "death"
  | "headshot"
  | "opening"
  | "trade"
  | "bomb_plant"
  | "bomb_defuse"
  | "bomb_explode"
  | "flash"
  | "smoke"
  | "he"
  | "incendiary";

export interface TimelineMarker {
  key: string;
  tick: number;
  /** Fractional sample index on the replay timeline. */
  index: number;
  /** Position on the timeline in [0, 1]. */
  at: number;
  kinds: MarkerKind[];
  /** The focused player is the actor or the victim. */
  focus: boolean;
  eventId: string;
}

export function sampleIndex(
  segment: Pick<ReplaySegment, "firstTick" | "stepTicks" | "sampleCount">,
  tick: number,
) {
  const last = Math.max(0, segment.sampleCount - 1);
  return Math.min(last, Math.max(0, (tick - segment.firstTick) / segment.stepTicks));
}

function sideOf(segment: ReplaySegment, slot: string | null): "T" | "CT" | null {
  if (!slot) return null;
  return segment.players.find((p) => p.slot === slot)?.side ?? null;
}

/** Kill ids that are trades: the victim killed a teammate of the actor within the window. */
export function tradeKillIds(segment: ReplaySegment): Set<string> {
  const out = new Set<string>();
  const tps = segment.ticksPerSecond;
  if (!tps) return out;
  const window = TRADE_WINDOW_SECONDS * tps;
  const kills = segment.events.filter((e) => e.type === "kill");
  for (const k of kills) {
    if (!k.actorSlot || !k.victimSlot) continue;
    const actorSide = sideOf(segment, k.actorSlot);
    if (!actorSide) continue;
    const traded = kills.some(
      (prev) =>
        prev.id !== k.id &&
        prev.actorSlot === k.victimSlot &&
        prev.victimSlot !== null &&
        prev.victimSlot !== k.actorSlot &&
        sideOf(segment, prev.victimSlot) === actorSide &&
        prev.tick <= k.tick &&
        k.tick - prev.tick <= window,
    );
    if (traded) out.add(k.id);
  }
  return out;
}

export function timelineMarkers(segment: ReplaySegment, focus: string | null): TimelineMarker[] {
  const last = Math.max(1, segment.sampleCount - 1);
  const trades = tradeKillIds(segment);
  const firstKill = segment.events.find((e) => e.type === "kill" && e.weapon !== "planted_c4");
  const out: TimelineMarker[] = [];
  for (const e of segment.events) {
    const kinds: MarkerKind[] = [];
    if (e.type === "kill") {
      kinds.push(focus && e.victimSlot === focus ? "death" : "kill");
      if (e.headshot === true) kinds.push("headshot");
      if (firstKill && e.id === firstKill.id) kinds.push("opening");
      if (trades.has(e.id)) kinds.push("trade");
    } else kinds.push(e.type);
    const index = sampleIndex(segment, e.tick);
    out.push({
      key: e.id,
      tick: e.tick,
      index,
      at: index / last,
      kinds,
      focus: Boolean(focus) && (e.actorSlot === focus || e.victimSlot === focus),
      eventId: e.id,
    });
  }
  for (const u of segment.utility ?? []) {
    const index = sampleIndex(segment, u.tick);
    out.push({
      key: u.id,
      tick: u.tick,
      index,
      at: index / last,
      kinds: [u.type],
      focus: Boolean(focus) && u.actorSlot === focus,
      eventId: u.id,
    });
  }
  return out.sort((a, b) => a.tick - b.tick || a.key.localeCompare(b.key));
}

export interface RoundJumps {
  firstKill: number | null;
  firstDeath: number | null;
  plant: number | null;
  defuse: number | null;
  clutch: number | null;
  lastEvent: number | null;
}

/**
 * Sample index where the focused player becomes the last OBSERVED living player of his side with
 * at least one enemy alive. Null when any alive flag at that sample is unknown.
 */
export function clutchStart(segment: ReplaySegment, focus: string | null): number | null {
  if (!focus) return null;
  const me = segment.players.find((p) => p.slot === focus);
  if (!me) return null;
  for (let i = 0; i < segment.sampleCount; i++) {
    const flags = segment.players.map((p) => p.alive[i] ?? null);
    if (flags.some((f) => f === null)) continue;
    if (me.alive[i] !== true) continue;
    const mates = segment.players.filter((p) => p.side === me.side && p.slot !== focus);
    const enemies = segment.players.filter((p) => p.side !== me.side);
    if (
      mates.length &&
      mates.every((p) => p.alive[i] === false) &&
      enemies.some((p) => p.alive[i] === true)
    )
      return i;
  }
  return null;
}

export function roundJumps(segment: ReplaySegment, focus: string | null): RoundJumps {
  const idx = (e: ReplayEvent | undefined) => (e ? sampleIndex(segment, e.tick) : null);
  const kills = segment.events.filter((e) => e.type === "kill");
  const all = [
    ...segment.events.map((e) => e.tick),
    ...(segment.utility ?? []).map((u: ReplayUtility) => u.tick),
  ];
  return {
    firstKill: idx(kills.find((e) => e.weapon !== "planted_c4")),
    firstDeath: focus ? idx(kills.find((e) => e.victimSlot === focus)) : null,
    plant: idx(segment.events.find((e) => e.type === "bomb_plant")),
    defuse: idx(segment.events.find((e) => e.type === "bomb_defuse")),
    clutch: clutchStart(segment, focus),
    lastEvent: all.length ? sampleIndex(segment, Math.max(...all)) : null,
  };
}

/** Observed trail up to fractional position `pos`: separate polylines across gaps. */
export function trailUpTo(
  p: Pick<ReplayPlayer, "points" | "interpolable">,
  pos: number,
): Array<Array<[number, number]>> {
  const end = Math.min(p.points.length - 1, Math.floor(pos));
  const lines: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [];
  for (let i = 0; i <= end; i++) {
    const pt = p.points[i];
    if (pt) current.push([pt[0], pt[1]]);
    const joinsNext = Boolean(pt) && i + 1 <= end && p.interpolable[i] === true;
    if (!joinsNext) {
      if (current.length > 1) lines.push(current);
      current = [];
    }
  }
  return lines;
}

export type PlayerState = "alive" | "dead" | "not_observed";

export function playerStateAt(p: Pick<ReplayPlayer, "alive" | "points">, pos: number): PlayerState {
  const i = Math.max(0, Math.min(p.alive.length - 1, Math.floor(pos)));
  // A death observed earlier in the round is final for the round.
  for (let k = 0; k <= i; k++) if (p.alive[k] === false) return "dead";
  if (p.alive[i] === true && p.points[i]) return "alive";
  return "not_observed";
}

/** Kills and deaths of one slot in the round (for the Player Focus panel). */
export function focusEvents(segment: ReplaySegment, slot: string) {
  const kills = segment.events.filter((e) => e.type === "kill" && e.actorSlot === slot);
  const deaths = segment.events.filter((e) => e.type === "kill" && e.victimSlot === slot);
  const utility = (segment.utility ?? []).filter((u) => u.actorSlot === slot);
  return { kills, deaths, utility };
}

/** Utility detonations to draw at fractional position `pos` (shown for `holdSamples` after). */
export function activeUtility(segment: ReplaySegment, pos: number, holdSamples = 8) {
  return (segment.utility ?? []).filter((u) => {
    if (!u.point) return false;
    const i = sampleIndex(segment, u.tick);
    return pos >= i && pos - i <= holdSamples;
  });
}
