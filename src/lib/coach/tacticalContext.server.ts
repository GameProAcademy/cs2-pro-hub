/**
 * VGL 7.0.1 — loads the Coach's tactical context (`coach-tactical-v1`) with the CALLER's session.
 *
 * Every read goes through an existing read path (no second query of the same data):
 * `readSpatialHeatmap` (Maps page / Match Room), `readMatchMovement` (Match Room map),
 * `replaySegment` (Replay) and the caller's own `moment_bookmarks` / `tactical_annotations` rows
 * (RLS + an explicit user filter). Ownership: a map is used only when the player has matches on
 * it, a match only when it is in his own overview, a moment only when it is his own row. Each
 * piece fails closed — a read error drops that piece, never the answer.
 */
import type { PlayerOverview } from "@/lib/playerOverview";
import { normalizeMapCode } from "@/lib/cs2/maps";
import { rankMaps } from "@/lib/maps/mapRanking";
import { readMatchMovement, replaySegment } from "@/lib/replay.functions";
import { stageTimer } from "@/lib/serverTiming";
import { readSpatialHeatmap } from "@/lib/spatial.functions";
import { mapSupport, normalizeMapName } from "@/lib/spatial/maps";
import type { CoachScreen } from "@/lib/coach/coachContext";
import {
  COACH_TACTICAL_VERSION,
  coachFocusPlan,
  compactHeatLayer,
  compactMapRanking,
  compactMoment,
  compactMovement,
  compactRound,
  type CoachDrawingRow,
  type CoachMapRanking,
  type CoachMomentRow,
  type CoachTactical,
} from "@/lib/coach/tacticalContext";

type Db = Parameters<typeof readSpatialHeatmap>[0];
/** Minimal untyped query surface for the one table missing from the generated types. */
type LooseDb = {
  from: (t: string) => {
    select: (c: string) => {
      eq: (
        k: string,
        v: string,
      ) => {
        eq: (
          k: string,
          v: string,
        ) => {
          order: (
            k: string,
            o: { ascending: boolean },
          ) => { limit: (n: number) => Promise<{ data: unknown[] | null; error: unknown }> };
        };
      };
    };
  };
};
type OverviewMatch = PlayerOverview["matches"][number];

export interface CoachTacticalLoad {
  mapRanking: CoachMapRanking | null;
  tactical: CoachTactical | null;
  /** The validated focus, for the screen fact (never an id). */
  screen: {
    page: CoachScreen["page"] | null;
    mapInFocus: string | null;
    roundInFocus: number | null;
    momentInFocus: boolean;
  };
  /** A match the moment points at, when no match was open (to name it like the screen does). */
  momentMatch: OverviewMatch | null;
}

/** The raw map name the player's own matches use for a map code (null = he never played it). */
function ownRawMap(overview: PlayerOverview, code: string | null): string | null {
  if (!code) return null;
  const want = normalizeMapCode(code);
  if (!want) return null;
  return overview.matches.find((m) => normalizeMapCode(m.map) === want)?.map ?? null;
}

export async function loadCoachTactical(
  db: Db,
  userId: string,
  overview: PlayerOverview,
  screen: CoachScreen | null,
  focus: OverviewMatch | null,
  message: string,
  mapsInMessage: string[],
): Promise<CoachTacticalLoad> {
  const ranking = overview.matches.length ? rankMaps(overview.matches) : null;
  const mapRanking = compactMapRanking(ranking);
  const page = screen?.page ?? null;

  // Moment: only the caller's own row (RLS + explicit filter), and its match only if it is his.
  let momentRow: CoachMomentRow | null = null;
  let drawings: CoachDrawingRow[] = [];
  if (screen?.momentId) {
    const { data, error } = await db
      .from("moment_bookmarks")
      .select("kind, map, round_number, tick_start, tick_end, title, note, tags, match_id")
      .eq("id", screen.momentId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!error && data) {
      momentRow = data as unknown as CoachMomentRow;
      // Not in the generated types (VGL 7.0 table); same untyped access as annotations.functions.
      const d = await (db as unknown as LooseDb)
        .from("tactical_annotations")
        .select("title, shapes")
        .eq("user_id", userId)
        .eq("moment_id", screen.momentId)
        .order("updated_at", { ascending: false })
        .limit(10);
      if (!d.error) drawings = (d.data ?? []) as unknown as CoachDrawingRow[];
    }
  }
  const momentMatch =
    momentRow?.match_id && !focus
      ? (overview.matches.find((m) => m.matchId === momentRow!.match_id) ?? null)
      : null;
  const matchInFocus = focus ?? momentMatch;

  const screenMap = ownRawMap(overview, screen?.map ?? null);
  const bestMap = ownRawMap(overview, ranking?.best?.map ?? null);
  const plan = coachFocusPlan({
    page,
    tab: focus ? (screen?.tab ?? null) : null,
    screenMap,
    bestMap,
    mapsInMessage: mapsInMessage
      .map((m) => ownRawMap(overview, m))
      .filter((m): m is string => m !== null),
    matchInFocus: matchInFocus !== null,
    focusMap: matchInFocus?.map ?? null,
    round: focus ? (screen?.round ?? null) : null,
    momentRound: momentMatch || (momentRow && focus) ? (momentRow?.round_number ?? null) : null,
    message,
  });

  const heat = (map: string, layer: "KILLS" | "DEATHS", matchId?: string) =>
    readSpatialHeatmap(
      db,
      userId,
      {
        map: normalizeMapName(map) ?? map,
        layer,
        side: "ALL",
        level: "default",
        ...(matchId ? { matchId } : {}),
      },
      overview,
    )
      .then((r) => compactHeatLayer(r.heatmap))
      .catch(() => null);

  const [mapKills, mapDeaths, matchKills, matchDeaths, movement, round] = await Promise.all([
    plan.mapSectors && mapSupport(plan.mapSectors).status === "SUPPORTED"
      ? heat(plan.mapSectors, "KILLS")
      : Promise.resolve(null),
    plan.mapSectors && mapSupport(plan.mapSectors).status === "SUPPORTED"
      ? heat(plan.mapSectors, "DEATHS")
      : Promise.resolve(null),
    plan.matchTactical && matchInFocus?.map
      ? heat(matchInFocus.map, "KILLS", matchInFocus.matchId)
      : Promise.resolve(null),
    plan.matchTactical && matchInFocus?.map
      ? heat(matchInFocus.map, "DEATHS", matchInFocus.matchId)
      : Promise.resolve(null),
    plan.matchTactical && matchInFocus
      ? readMatchMovement(db, userId, matchInFocus.matchId, overview).catch(() => null)
      : Promise.resolve(null),
    plan.round !== null && matchInFocus
      ? replaySegment(
          db,
          userId,
          { matchId: matchInFocus.matchId, round: plan.round },
          stageTimer(),
        ).catch(() => null)
      : Promise.resolve(null),
  ]);

  const mapCode = plan.mapSectors ? normalizeMapCode(plan.mapSectors) : null;
  const tactical: CoachTactical = {
    version: COACH_TACTICAL_VERSION,
    mapFocus: plan.mapSectors
      ? {
          map: plan.mapSectors,
          rank: mapRanking?.maps.find((r) => r.map === mapCode) ?? null,
          kills: mapKills,
          deaths: mapDeaths,
        }
      : null,
    matchFocus: plan.matchTactical
      ? {
          kills: matchKills,
          deaths: matchDeaths,
          movement: movement?.status === "OK" ? compactMovement(movement.movement) : null,
          movementStatus: movement?.status ?? "UNAVAILABLE",
        }
      : null,
    roundFocus: round && round.status === "OK" ? compactRound(round.segment) : null,
    roundFocusStatus: plan.round === null ? null : (round?.status ?? "UNAVAILABLE"),
    momentFocus: compactMoment(momentRow, drawings),
  };
  const empty =
    !tactical.mapFocus && !tactical.matchFocus && !tactical.roundFocus && !tactical.momentFocus;
  return {
    mapRanking,
    tactical: empty && tactical.roundFocusStatus === null ? null : tactical,
    screen: {
      page,
      mapInFocus: plan.mapSectors ?? screenMap,
      roundInFocus: plan.round,
      momentInFocus: momentRow !== null,
    },
    momentMatch,
  };
}
