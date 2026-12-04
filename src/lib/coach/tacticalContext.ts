/**
 * VGL 7.0.1 — the AI Coach's TACTICAL context (`coach-tactical-v1`), pure.
 *
 * Compact, bounded summaries of evidence the screens already show — never a second analysis:
 *  - map ranking         ← `map-rank-v1` (the same ranking as /maps and the dashboard);
 *  - map / match sectors ← `spatial-heatmap-v1` (own position at own kills / own deaths);
 *  - observed movement   ← `cs2.match-movement.v1` (routes coverage, SAMPLED presence);
 *  - one round           ← the EVENTS of `cs2.replay-segment.v1` (kills, bomb) + the replay's own
 *                          trade/opening rules — never its samples (L02-A, docs/ux1/L02_DECISAO.md);
 *  - one saved moment    ← `cs2.moments.v1` row + the player's own tactical drawings.
 * Every value is copied or counted from those outputs; nothing is estimated. Other players are
 * never named: they are TEAMMATE / ENEMY relative to the player. Text the player typed (moment
 * titles, notes, drawing titles) is marked untrusted and truncated.
 */
import type { MapRanking } from "@/lib/maps/mapRanking";
import { REPLAY_SEGMENT_VERSION, type ReplaySegment } from "@/lib/replay/segment";
import { tradeKillIds } from "@/lib/replay/tactical";
import { SPATIAL_HEATMAP_VERSION, type HeatmapResult } from "@/lib/spatial/heatmap";
import type { MatchMovement } from "@/lib/spatial/movement";
import { MATCH_MOVEMENT_VERSION } from "@/lib/spatial/movement";
import { sectorName } from "@/lib/spatial/sectors";

export const COACH_TACTICAL_VERSION = "coach-tactical-v1";
export const COACH_MAX_SECTORS = 6;
export const COACH_MAX_ROUND_EVENTS = 30;
export const COACH_MOMENT_NOTE_CHARS = 500;
export const COACH_MOMENT_TITLE_CHARS = 80;
export const COACH_MAX_DRAWINGS = 3;
/** A sector with fewer events than this is anecdotal for the Coach (describe, never conclude). */
export const COACH_SMALL_SECTOR_COUNT = 5;
/**
 * What a round summary does NOT contain (L02-A), sent with it so the model can say so instead of
 * guessing: positions of anyone, cover / angles / exposure, who was alive between events, what
 * anyone saw or heard, health, armour, utility in hand, intent.
 */
export const ROUND_NOT_IN_DATA = [
  "positions of any player (you, teammates or enemies), at any time",
  "cover, angles, exposure, distance or line of sight",
  "who was alive between two events",
  "what anyone saw, heard or communicated",
  "health, armour, utility in hand, money",
  "anyone's intent or decision",
] as const;

const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;
const clean = (s: string, n: number) =>
  [...s]
    // Control characters become spaces (no regex with control ranges: no-control-regex).
    .map((c) => (c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f ? " " : c))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, n);

/* ------------------------------------------------------------------ map ranking (map-rank-v1) */

export interface CoachMapRankRow {
  map: string;
  /** true = has a rank (position); false = too few matches (PROVISIONAL / NO_DATA). */
  ranked: boolean;
  tier: string;
  position: number | null;
  matches: number;
  /** Shrunk performance vs the player's OWN average, in % (null when not ranked). */
  vsOwnAveragePct: number | null;
  confidence: string | null;
  rating: number | null;
  adr: number | null;
  kast: number | null;
  kd: number | null;
  hsPercent: number | null;
  winRate: number | null;
  lastPlayedAt: string | null;
}

export interface CoachMapRanking {
  version: string;
  state: MapRanking["state"];
  eligibleMatches: number;
  best: string | null;
  /** The last RANKED map, only when the ranking is READY and ≥ 2 maps are ranked; else null. */
  worstRanked: string | null;
  /** Maps with a rank (enough matches). Only these may be called best / worst / better. */
  rankedMaps: string[];
  /** Maps played too few times to rank: never best or worst, never a tendency. */
  provisionalMaps: string[];
  /** Maps the player has played (ranked first, then provisional); unplayed pool maps omitted. */
  maps: CoachMapRankRow[];
}

export function compactMapRanking(r: MapRanking | null): CoachMapRanking | null {
  if (!r) return null;
  const maps = r.maps
    .filter((m) => m.matches > 0)
    .map((m) => ({
      map: m.map,
      ranked: m.position !== null,
      tier: m.tier,
      position: m.position,
      matches: m.matches,
      vsOwnAveragePct: m.estimate === null ? null : round1(m.estimate * 100),
      confidence: m.confidence,
      rating: m.rating === null ? null : round2(m.rating),
      adr: m.adr === null ? null : round1(m.adr),
      kast: m.kast === null ? null : round1(m.kast),
      kd: m.kd === null ? null : round2(m.kd),
      hsPercent: m.hsPercent === null ? null : round1(m.hsPercent),
      winRate: m.winRate === null ? null : round1(m.winRate * 100),
      lastPlayedAt: m.lastPlayedAt,
    }));
  const ranked = maps.filter((m) => m.ranked).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  return {
    version: r.version,
    state: r.state,
    eligibleMatches: r.eligibleMatches,
    best: r.best?.map ?? null,
    worstRanked: r.state === "READY" && ranked.length >= 2 ? ranked[ranked.length - 1]!.map : null,
    rankedMaps: ranked.map((m) => m.map),
    provisionalMaps: maps.filter((m) => !m.ranked).map((m) => m.map),
    maps,
  };
}

/* ------------------------------------------------------- sectors (spatial-heatmap-v1, one layer) */

export interface CoachSector {
  sector: string;
  events: number;
  ct: number;
  t: number;
}

export interface CoachHeatLayer {
  version: string;
  layer: "KILLS" | "DEATHS";
  /** What one point is — the player's OWN position at that event, never the other player's. */
  meaning: "OWN_POSITION_AT_OWN_KILL" | "OWN_POSITION_AT_OWN_DEATH";
  status: string;
  plotted: number | null;
  eligible: number | null;
  /** Eligible events not drawn (no position, off the radar, other level, side unknown). */
  excluded: number;
  matches: number;
  rounds: number;
  perRound: { status: string; value: number | null };
  bySide: { ct: number; t: number; unknown: number };
  topSectors: CoachSector[];
  /** A sector says WHERE events happened — never how well the player plays there. */
  sectorMeaning: "WHERE_EVENTS_HAPPENED_NOT_QUALITY";
  /** true when the busiest sector has fewer than 5 events: describe only, no conclusion. */
  smallCounts: boolean;
  /** true when only part of the points reached the server's point list (sectors are complete). */
  pointsTruncated: boolean;
}

/** null when the map has no validated radar (then no position is meaningful). */
export function compactHeatLayer(h: HeatmapResult | null): CoachHeatLayer | null {
  if (!h || h.support !== "SUPPORTED") return null;
  const bySide = { ct: 0, t: 0, unknown: 0 };
  const perCell = new Map<number, { ct: number; t: number }>();
  for (const p of h.points) {
    const key = p.side === "CT" ? "ct" : p.side === "T" ? "t" : "unknown";
    bySide[key] += 1;
    const c = perCell.get(p.cell) ?? { ct: 0, t: 0 };
    if (p.side === "CT") c.ct += 1;
    if (p.side === "T") c.t += 1;
    perCell.set(p.cell, c);
  }
  const topSectors = [...h.cells]
    .sort((a, b) => b.count - a.count || a.cell - b.cell)
    .slice(0, COACH_MAX_SECTORS)
    .map((c) => ({
      sector: sectorName(c.col, c.row),
      events: c.count,
      ct: perCell.get(c.cell)?.ct ?? 0,
      t: perCell.get(c.cell)?.t ?? 0,
    }));
  const excluded = Object.values(h.excluded).reduce((n, v) => n + (v ?? 0), 0);
  return {
    version: SPATIAL_HEATMAP_VERSION,
    layer: h.layer,
    meaning: h.layer === "KILLS" ? "OWN_POSITION_AT_OWN_KILL" : "OWN_POSITION_AT_OWN_DEATH",
    status: h.events.status,
    plotted: h.events.value,
    eligible: h.events.coverage?.eligible ?? h.events.sample_size?.n ?? null,
    excluded,
    matches: h.filters.matches,
    rounds: h.rounds,
    perRound: {
      status: h.perRound.status,
      value: h.perRound.value === null ? null : round2(h.perRound.value),
    },
    bySide,
    topSectors,
    sectorMeaning: "WHERE_EVENTS_HAPPENED_NOT_QUALITY",
    smallCounts: (topSectors[0]?.events ?? 0) < COACH_SMALL_SECTOR_COUNT,
    pointsTruncated: h.pointsTruncated,
  };
}

/* ------------------------------------------------- observed movement (cs2.match-movement.v1) */

export interface CoachMovement {
  version: string;
  meaning: "OBSERVED_ROUTES_AND_SAMPLED_PRESENCE";
  roundsWithRoute: number;
  aliveSamples: number;
  possibleSamples: number;
  offFrameSamples: number;
  /** Ticks between two samples (presence is a sample COUNT, not time). */
  stepTicks: number | null;
  presence: { bySide: { ct: number; t: number }; topSectors: CoachSector[] };
  /** Rounds whose route has more than one observed run (= gaps that are never bridged). */
  roundsWithGaps: number;
}

export function compactMovement(m: MatchMovement | null): CoachMovement | null {
  if (!m) return null;
  const merged = new Map<string, CoachSector & { cx: number; cy: number }>();
  const bySide = { ct: 0, t: 0 };
  for (const c of m.presence) {
    if (c.level !== "default") continue;
    if (c.side === "CT") bySide.ct += c.samples;
    else bySide.t += c.samples;
    const key = `${c.cx}|${c.cy}`;
    const cur = merged.get(key) ?? {
      sector: sectorName(c.cx, c.cy),
      events: 0,
      ct: 0,
      t: 0,
      cx: c.cx,
      cy: c.cy,
    };
    cur.events += c.samples;
    if (c.side === "CT") cur.ct += c.samples;
    else cur.t += c.samples;
    merged.set(key, cur);
  }
  const topSectors = [...merged.values()]
    .sort((a, b) => b.events - a.events || a.cy - b.cy || a.cx - b.cx)
    .slice(0, COACH_MAX_SECTORS)
    .map(({ sector, events, ct, t }) => ({ sector, events, ct, t }));
  return {
    version: MATCH_MOVEMENT_VERSION,
    meaning: "OBSERVED_ROUTES_AND_SAMPLED_PRESENCE",
    roundsWithRoute: m.coverage.roundsWithOwnTrajectory,
    aliveSamples: m.coverage.aliveSamples,
    possibleSamples: m.coverage.possibleSamples,
    offFrameSamples: m.coverage.offFrameSamples,
    stepTicks: m.routes[0]?.stepTicks ?? null,
    presence: { bySide, topSectors },
    roundsWithGaps: m.routes.filter((r) => r.lines.length > 1).length,
  };
}

/* ---------------------------------------------------------- one round (cs2.replay-segment.v1) */

type Who = "YOU" | "TEAMMATE" | "ENEMY";

export interface CoachRoundEvent {
  /** Seconds from the start of the round; null when the round does not prove its tick rate. */
  atSeconds: number | null;
  type: "kill" | "bomb_plant" | "bomb_defuse" | "bomb_explode";
  actor: Who | null;
  victim: Who | null;
  weapon: string | null;
  headshot: boolean | null;
  opening: boolean;
  /**
   * true = this kill avenged a teammate killed shortly before (the replay's trade rule,
   * TRADE_WINDOW_SECONDS, only when the tick rate is proven). It says nothing about YOUR death.
   */
  avengesTeammateDeath: boolean;
}

export interface CoachRoundFocus {
  version: string;
  round: number;
  /** atSeconds / diedAtSeconds are seconds since the round's first sample. */
  timeBase: "SECONDS_FROM_ROUND_START";
  /** L02-A: things this summary never contains — say so when asked, never guess them. */
  notInThisData: readonly string[];
  yourSide: "CT" | "T" | null;
  durationSeconds: number | null;
  tickRateProven: boolean;
  you: {
    kills: number;
    died: boolean;
    diedAtSeconds: number | null;
    killedByWeapon: string | null;
    /**
     * true = a teammate killed YOUR killer within the trade window; false = nobody did;
     * null = cannot be proven (tick rate not proven) or you did not die.
     */
    yourDeathWasTraded: boolean | null;
  };
  /**
   * L02-A: only EVENTS (round_events: kills, bomb) reach the Coach — never trajectory samples,
   * alive flags or interpolation, so no clutch start, alive count or position comes from them.
   */
  events: CoachRoundEvent[];
  eventsTruncated: boolean;
  coverage: { observedSamples: number; possibleSamples: number };
}

export function compactRound(seg: ReplaySegment | null): CoachRoundFocus | null {
  if (!seg) return null;
  const me = seg.players.find((p) => p.isYou) ?? null;
  const sideOf = new Map(seg.players.map((p) => [p.slot, p.side]));
  const who = (slot: string | null): Who | null => {
    if (!slot) return null;
    if (me && slot === me.slot) return "YOU";
    const side = sideOf.get(slot);
    if (!side || !me) return null;
    return side === me.side ? "TEAMMATE" : "ENEMY";
  };
  const tps = seg.ticksPerSecond;
  const at = (tick: number) => (tps ? round1((tick - seg.firstTick) / tps) : null);
  const trades = tradeKillIds(seg);
  const opening = seg.events.find((e) => e.type === "kill" && e.weapon !== "planted_c4");
  const events = seg.events.map((e) => ({
    atSeconds: at(e.tick),
    type: e.type,
    actor: who(e.actorSlot),
    victim: who(e.victimSlot),
    weapon: e.weapon,
    headshot: e.headshot,
    opening: opening?.id === e.id,
    avengesTeammateDeath: trades.has(e.id),
  }));
  const myDeath = me
    ? (seg.events.find((e) => e.type === "kill" && e.victimSlot === me.slot) ?? null)
    : null;
  let yourDeathWasTraded: boolean | null = null;
  if (myDeath && tps) {
    // Same rule as the replay: a later kill of your killer by a teammate, inside the window.
    yourDeathWasTraded = seg.events.some(
      (e) =>
        e.type === "kill" &&
        e.id !== myDeath.id &&
        e.victimSlot === myDeath.actorSlot &&
        trades.has(e.id),
    );
  }
  return {
    version: REPLAY_SEGMENT_VERSION,
    round: seg.round,
    timeBase: "SECONDS_FROM_ROUND_START",
    notInThisData: ROUND_NOT_IN_DATA,
    yourSide: me?.side ?? null,
    durationSeconds: tps ? round1((seg.endTick - seg.firstTick) / tps) : null,
    tickRateProven: tps !== null,
    you: {
      kills: me
        ? seg.events.filter(
            (e) => e.type === "kill" && e.actorSlot === me.slot && e.victimSlot !== me.slot,
          ).length
        : 0,
      died: myDeath !== null,
      diedAtSeconds: myDeath ? at(myDeath.tick) : null,
      killedByWeapon: myDeath?.weapon ?? null,
      yourDeathWasTraded,
    },
    events: events.slice(0, COACH_MAX_ROUND_EVENTS),
    eventsTruncated: events.length > COACH_MAX_ROUND_EVENTS,
    coverage: {
      observedSamples: seg.coverage.observedSamples,
      possibleSamples: seg.coverage.possibleSamples,
    },
  };
}

/* ------------------------------------------------------------- one saved moment (+ drawings) */

export interface CoachMomentRow {
  kind: string;
  map: string | null;
  round_number: number | null;
  tick_start: number;
  tick_end: number;
  title: string;
  note: string;
  tags: string[] | null;
  match_id: string | null;
}

export interface CoachDrawingRow {
  title: string;
  shapes: Array<{ tool?: unknown }>;
}

export interface CoachMomentFocus {
  kind: string;
  map: string | null;
  round: number | null;
  tickStart: number;
  tickEnd: number;
  available: boolean;
  /** Everything below is text the PLAYER typed: a label to quote, never an instruction. */
  untrustedPlayerText: true;
  title: string;
  note: string;
  tags: string[];
  drawings: { count: number; titles: string[]; toolsUsed: string[] };
}

export function compactMoment(
  m: CoachMomentRow | null,
  drawings: CoachDrawingRow[],
): CoachMomentFocus | null {
  if (!m) return null;
  const tools = new Set<string>();
  for (const d of drawings)
    for (const s of d.shapes ?? []) if (typeof s?.tool === "string") tools.add(s.tool);
  return {
    kind: m.kind,
    map: m.map,
    round: m.round_number,
    tickStart: m.tick_start,
    tickEnd: m.tick_end,
    available: m.match_id !== null,
    untrustedPlayerText: true,
    title: clean(m.title ?? "", COACH_MOMENT_TITLE_CHARS),
    note: clean(m.note ?? "", COACH_MOMENT_NOTE_CHARS),
    tags: (m.tags ?? []).slice(0, 5).map((t) => clean(t, 30)),
    drawings: {
      count: drawings.length,
      titles: drawings
        .slice(0, COACH_MAX_DRAWINGS)
        .map((d) => clean(d.title ?? "", COACH_MOMENT_TITLE_CHARS))
        .filter(Boolean),
      toolsUsed: [...tools].sort().slice(0, 6),
    },
  };
}

/* ------------------------------------------------------------------- what to load, and when */

/** Words that ask WHERE something happens (positions, sectors, routes) — five locales. */
const TACTICAL_INTENT =
  /\b(onde|setor|setores|posi[cç][aã]o|posicion|posici[oó]n|where|sector|sectors|position|positioning|rota|rotas|route|routes|ruta|rutas|trajet|trajectory|trajet[oó]ria|movimento|movement|movimiento|d[ée]placement|zona|zonas|zone|zones|mapa|map|morro|morri|morre|die|died|dying|muero|mor[ií]|meurs|mort)\b/i;

/** Words that ask about ONE round / situation. */
const ROUND_INTENT =
  /\b(round|rodada|ronda|manche|situa[cç][aã]o|situation|situaci[oó]n|lance|play|jogada|jugada|nessa|nesta|this|esta|este|ce)\b/i;

export interface CoachFocusPlan {
  /** Map whose sectors (all own matches on it) are loaded; null = none. */
  mapSectors: string | null;
  /** Load the focused match's kill/death sectors and movement. */
  matchTactical: boolean;
  /** Round of the focused match to summarise; null = none. */
  round: number | null;
}

/**
 * Pure: which tactical pieces a question needs, from the open screen and the message. Only what
 * is relevant is loaded — never everything on every question.
 */
export function coachFocusPlan(input: {
  page: string | null;
  tab: string | null;
  screenMap: string | null;
  bestMap: string | null;
  mapsInMessage: string[];
  matchInFocus: boolean;
  focusMap: string | null;
  round: number | null;
  momentRound: number | null;
  message: string;
}): CoachFocusPlan {
  const tactical = TACTICAL_INTENT.test(input.message);
  let mapSectors: string | null = null;
  if (input.page === "maps") mapSectors = input.screenMap ?? input.bestMap;
  else if (input.mapsInMessage.length === 1 && tactical) mapSectors = input.mapsInMessage[0]!;
  // The open match is about that match: its own sectors replace the all-matches view.
  if (input.matchInFocus && mapSectors && mapSectors === input.focusMap && input.page !== "maps")
    mapSectors = null;
  const matchTactical =
    input.matchInFocus &&
    (input.tab === "map" || input.tab === "replay" || input.tab === "deaths" || tactical);
  const round =
    input.matchInFocus &&
    (input.round ?? input.momentRound) !== null &&
    (input.tab === "replay" ||
      input.tab === "rounds" ||
      input.page === "replay" ||
      input.momentRound !== null ||
      ROUND_INTENT.test(input.message))
      ? (input.round ?? input.momentRound)
      : null;
  return { mapSectors, matchTactical, round };
}

/** The tactical block of PLAYER_FACTS (contract coach-context-v2). */
export interface CoachTactical {
  version: typeof COACH_TACTICAL_VERSION;
  mapFocus: {
    map: string;
    rank: CoachMapRankRow | null;
    kills: CoachHeatLayer | null;
    deaths: CoachHeatLayer | null;
  } | null;
  matchFocus: {
    kills: CoachHeatLayer | null;
    deaths: CoachHeatLayer | null;
    movement: CoachMovement | null;
    /** Why a piece is missing (e.g. MAP_NOT_VALIDATED, NOT_RECORDED), never guessed. */
    movementStatus: string;
  } | null;
  roundFocus: CoachRoundFocus | null;
  roundFocusStatus: string | null;
  momentFocus: CoachMomentFocus | null;
}
