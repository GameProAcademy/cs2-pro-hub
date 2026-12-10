/**
 * PM2 4.2.4 — replay segment read (`cs2.replay-segment.v1`): ONE round per request, never the whole
 * demo. Read-only under the caller's own session (RLS `owns_canonical_match` on
 * match_trajectories / round_trajectories / round_events / match_rounds); a match id outside the
 * caller's overview is never queried (NOT_FOUND). No SteamID, name or nickname is returned.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import { loadPlayerOverview, ownPlayerIds } from "@/lib/playerData.functions";
import { stageTimer } from "@/lib/serverTiming";
import {
  buildReplaySegment,
  type ReplaySegment,
  type RosterRow,
  type StoredRoundTrajectory,
  type StoredTrajectoryPlayer,
} from "@/lib/replay/segment";
import { mapSupport } from "@/lib/spatial/maps";
import {
  buildDetonations,
  buildMatchMovement,
  type MatchMovement,
  type UtilityDetonations,
} from "@/lib/spatial/movement";
import { ownParticipantKeys } from "@/lib/xray.functions";

/** Events read for one round; a round never has this many kills/objectives. */
export const REPLAY_EVENTS_PER_ROUND_LIMIT = 500;

export const replayInput = z
  .object({
    matchId: z.string().uuid(),
    round: z.number().int().min(0).max(256).optional(),
  })
  .strict();

export type RoundAvailability =
  "AVAILABLE" | "VOIDED_OR_UNKNOWN" | "WINDOW_UNKNOWN" | "ROUND_TOO_LONG" | "LIMIT" | "NOT_SAMPLED";

export type ReplayResponse =
  | { status: "NOT_FOUND" }
  | { status: "NO_PARTICIPANT" }
  | { status: "NOT_RECORDED"; map: string | null }
  | { status: "UNAVAILABLE"; map: string | null; reason: string | null }
  | {
      status: "MAP_NOT_VALIDATED" | "UNKNOWN_MAP";
      map: string | null;
      rounds: Array<{ number: number; availability: RoundAvailability }>;
    }
  | {
      status: "ROUND_UNAVAILABLE" | "OK";
      map: string;
      trajectoryStatus: "COMPLETE" | "PARTIAL";
      round: number;
      availability: RoundAvailability;
      rounds: Array<{ number: number; availability: RoundAvailability }>;
      segment: ReplaySegment | null;
    };

/** Pure: availability of each played round from match_rounds, the stored rounds and the skips. */
export function roundAvailability(
  playedRounds: number[],
  storedRounds: number[],
  skipped: Array<{ round: number | null; reason: string | null }>,
): Array<{ number: number; availability: RoundAvailability }> {
  const stored = new Set(storedRounds);
  const skip = new Map(
    skipped.filter((s) => s.round !== null).map((s) => [s.round as number, s.reason]),
  );
  const all = [...new Set([...playedRounds, ...storedRounds])].sort((a, b) => a - b);
  const played = new Set(playedRounds);
  return all.map((number) => {
    if (!played.has(number)) return { number, availability: "VOIDED_OR_UNKNOWN" as const };
    if (stored.has(number)) return { number, availability: "AVAILABLE" as const };
    const reason = skip.get(number);
    return {
      number,
      availability:
        reason === "WINDOW_UNKNOWN" || reason === "ROUND_TOO_LONG" || reason === "LIMIT"
          ? reason
          : ("NOT_SAMPLED" as const),
    };
  });
}

export const getReplaySegment = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => replayInput.parse(input))
  .handler(async ({ context, data }): Promise<ReplayResponse> => {
    const { supabase, userId } = context;
    // PM3 observability: per-stage durations in a Server-Timing header (no behaviour change).
    const timer = stageTimer();
    try {
      return await replaySegment(supabase, userId, data, timer);
    } finally {
      timer.emit();
    }
  });

export async function replaySegment(
  supabase: Parameters<typeof loadPlayerOverview>[0],
  userId: string,
  data: z.infer<typeof replayInput>,
  timer: ReturnType<typeof stageTimer>,
): Promise<ReplayResponse> {
  // PM3 latency: player ids do not depend on the overview, so both are read together.
  const [overview, playerIds] = await Promise.all([
    loadPlayerOverview(supabase, userId),
    ownPlayerIds(supabase, userId, "REPLAY"),
  ]);
  timer.mark("overview");
  const match = overview.matches.find((m) => m.matchId === data.matchId);
  // A match id outside the caller's own overview is never queried (IDOR → NOT_FOUND).
  if (!match) return { status: "NOT_FOUND" };
  // Once the match is the caller's own, the participant key, the trajectory status and the
  // rounds are independent reads: they run together and are evaluated in the original order.
  const [keys, statusRead, played, stored] = await Promise.all([
    playerIds.length
      ? ownParticipantKeys(supabase, playerIds, [match.matchId])
      : Promise.resolve(new Map<string, string>()),
    supabase
      .from("match_trajectories")
      .select("status, reason, skipped")
      .eq("match_id", match.matchId)
      .maybeSingle(),
    supabase
      .from("match_rounds")
      .select("round_number, start_tick, end_tick")
      .eq("match_id", match.matchId),
    supabase.from("round_trajectories").select("round_number").eq("match_id", match.matchId),
  ]);
  timer.mark("match_reads");
  const ownKey = keys.get(match.matchId);
  if (!ownKey) return { status: "NO_PARTICIPANT" };

  const { data: status, error: statusError } = statusRead;
  if (statusError) throw new Error(`REPLAY_READ_FAILED:${statusError.code ?? "unknown"}`);
  if (!status) return { status: "NOT_RECORDED", map: match.map };
  if (status.status === "UNAVAILABLE")
    return { status: "UNAVAILABLE", map: match.map, reason: status.reason };

  const failed = played.error ?? stored.error;
  if (failed) throw new Error(`REPLAY_READ_FAILED:${failed.code ?? "unknown"}`);
  const skipped = Array.isArray(status.skipped)
    ? (status.skipped as Array<{ round: number | null; reason: string | null }>)
    : [];
  const rounds = roundAvailability(
    (played.data ?? [])
      .filter((r) => r.start_tick !== null && r.end_tick !== null && r.end_tick >= r.start_tick)
      .map((r) => r.round_number),
    (stored.data ?? []).map((r) => r.round_number),
    skipped,
  );
  const support = mapSupport(match.map).status;
  if (support !== "SUPPORTED")
    return {
      status: support === "NOT_VALIDATED" ? "MAP_NOT_VALIDATED" : "UNKNOWN_MAP",
      map: match.map,
      rounds,
    };

  const roundNumber =
    data.round ??
    rounds.find((r) => r.availability === "AVAILABLE")?.number ??
    rounds[0]?.number ??
    1;
  const availability =
    rounds.find((r) => r.number === roundNumber)?.availability ?? "VOIDED_OR_UNKNOWN";
  const base = {
    map: match.map as string,
    trajectoryStatus: status.status as "COMPLETE" | "PARTIAL",
    round: roundNumber,
    availability,
    rounds,
  };
  if (availability !== "AVAILABLE") return { status: "ROUND_UNAVAILABLE", ...base, segment: null };

  const [traj, events, roster, utilityRead] = await Promise.all([
    supabase
      .from("round_trajectories")
      .select("round_number, first_tick, end_tick, step_ticks, sample_count, players")
      .eq("match_id", match.matchId)
      .eq("round_number", roundNumber)
      .maybeSingle(),
    supabase
      .from("round_events")
      .select(
        "id, tick, time_seconds, event_type, actor_steam_id, victim_steam_id, weapon, headshot",
      )
      .eq("match_id", match.matchId)
      .eq("round_number", roundNumber)
      .in("event_type", ["kill", "bomb_plant", "bomb_defuse", "bomb_explode"])
      .limit(REPLAY_EVENTS_PER_ROUND_LIMIT),
    // UX-1.0 (D-33): the whole match roster, so each player keeps one anonymous label in every
    // round. Read under RLS for the caller's own match; keys never leave the server.
    supabase
      .from("round_players")
      .select("participant_key, round_number, side")
      .eq("match_id", match.matchId),
    // VGL 7.0: grenade detonations of this round only (positions are world units, never arcs).
    supabase
      .from("round_events")
      .select("id, tick, event_type, actor_steam_id, data")
      .eq("match_id", match.matchId)
      .eq("round_number", roundNumber)
      .in("event_type", ["flash", "smoke", "he", "incendiary"])
      .limit(REPLAY_EVENTS_PER_ROUND_LIMIT),
  ]);
  timer.mark("segment_reads");
  const readError = traj.error ?? events.error ?? roster.error ?? utilityRead.error;
  if (readError) throw new Error(`REPLAY_READ_FAILED:${readError.code ?? "unknown"}`);
  if (!traj.data)
    return { status: "ROUND_UNAVAILABLE", ...base, availability: "NOT_SAMPLED", segment: null };
  if ((events.data ?? []).length >= REPLAY_EVENTS_PER_ROUND_LIMIT)
    throw new Error("REPLAY_EVENTS_LIMIT");
  const round: StoredRoundTrajectory = {
    ...traj.data,
    players: (Array.isArray(traj.data.players)
      ? traj.data.players
      : []) as unknown as StoredTrajectoryPlayer[],
  };
  const segment = buildReplaySegment({
    map: match.map,
    round,
    ownKey,
    roster: (roster.data ?? []) as RosterRow[],
    events: (events.data ?? []).map((e) => ({
      id: e.id,
      tick: e.tick,
      timeSeconds:
        typeof e.time_seconds === "number"
          ? e.time_seconds
          : e.time_seconds === null
            ? null
            : Number(e.time_seconds),
      type: e.event_type,
      actor: e.actor_steam_id,
      victim: e.victim_steam_id,
      weapon: e.weapon,
      headshot: e.headshot,
    })),
    utilityEvents: (utilityRead.data ?? []).map((e) => {
      const data = (e.data ?? null) as Record<string, unknown> | null;
      const det = data?.["detonation_position"];
      return {
        id: e.id,
        tick: e.tick,
        type: e.event_type,
        actor: e.actor_steam_id,
        detonation: det && typeof det === "object" ? (det as Record<string, unknown>) : null,
      };
    }),
  });
  timer.mark("build");
  console.info(
    JSON.stringify({
      event: "replay_segment",
      version: segment?.version ?? null,
      samples: segment?.sampleCount ?? 0,
      players: segment?.coverage.players ?? 0,
      observed: segment?.coverage.observedSamples ?? 0,
    }),
  );
  return { status: "OK", ...base, segment };
}

/** The caller's own matches for the replay selector (newest first, at most 50). */
export const getReplayMatches = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }) => {
    const overview = await loadPlayerOverview(context.supabase, context.userId);
    return [...overview.matches]
      .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
      .slice(0, 50)
      .map((m) => ({ matchId: m.matchId, map: m.map, playedAt: m.playedAt }));
  });

export type MovementResponse =
  | { status: "NOT_FOUND" | "NO_PARTICIPANT" }
  | { status: "NOT_RECORDED" | "UNAVAILABLE"; map: string | null }
  | { status: "MAP_NOT_VALIDATED" | "UNKNOWN_MAP"; map: string | null }
  | { status: "OK"; movement: MatchMovement };

/**
 * VGL 7.0 — `cs2.match-movement.v1`: the caller's own observed routes and sampled presence in one
 * of HIS matches (same ownership chain as the replay). Only his own trajectory leaves the server.
 */
export const getMatchMovement = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z.object({ matchId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ context, data }): Promise<MovementResponse> =>
    readMatchMovement(context.supabase, context.userId, data.matchId),
  );

/**
 * The movement read itself, shared by the Match Room (server function above) and the AI Coach
 * context (VGL 7.0.1): the match must be in the caller's own overview (IDOR → NOT_FOUND) and only
 * his own trajectory row is used.
 */
export async function readMatchMovement(
  supabase: Parameters<typeof loadPlayerOverview>[0],
  userId: string,
  matchId: string,
  preloaded?: Awaited<ReturnType<typeof loadPlayerOverview>>,
): Promise<MovementResponse> {
  const data = { matchId };
  const [overview, playerIds] = await Promise.all([
    preloaded ? Promise.resolve(preloaded) : loadPlayerOverview(supabase, userId),
    ownPlayerIds(supabase, userId, "REPLAY"),
  ]);
  const match = overview.matches.find((m) => m.matchId === data.matchId);
  if (!match) return { status: "NOT_FOUND" };
  const keys = playerIds.length
    ? await ownParticipantKeys(supabase, playerIds, [match.matchId])
    : new Map<string, string>();
  const ownKey = keys.get(match.matchId);
  if (!ownKey) return { status: "NO_PARTICIPANT" };
  const { data: status, error: statusError } = await supabase
    .from("match_trajectories")
    .select("status")
    .eq("match_id", match.matchId)
    .maybeSingle();
  if (statusError) throw new Error(`MOVEMENT_READ_FAILED:${statusError.code ?? "unknown"}`);
  if (!status) return { status: "NOT_RECORDED", map: match.map };
  if (status.status === "UNAVAILABLE") return { status: "UNAVAILABLE", map: match.map };
  const support = mapSupport(match.map).status;
  if (support !== "SUPPORTED")
    return {
      status: support === "NOT_VALIDATED" ? "MAP_NOT_VALIDATED" : "UNKNOWN_MAP",
      map: match.map,
    };
  const { data: rows, error } = await supabase
    .from("round_trajectories")
    .select("round_number, step_ticks, sample_count, players")
    .eq("match_id", match.matchId)
    .order("round_number")
    .limit(64);
  if (error) throw new Error(`MOVEMENT_READ_FAILED:${error.code ?? "unknown"}`);
  const movement = buildMatchMovement(
    match.map,
    (rows ?? []).map((r) => {
      const players = (Array.isArray(r.players)
        ? r.players
        : []) as unknown as StoredTrajectoryPlayer[];
      const own = players.find((p) => p.participant_key === ownKey) ?? null;
      return {
        round_number: r.round_number,
        step_ticks: r.step_ticks,
        sample_count: r.sample_count,
        own: own ? { side: own.side, xyz: own.xyz, alive: own.alive } : null,
      };
    }),
  );
  return movement ? { status: "OK", movement } : { status: "UNKNOWN_MAP", map: match.map };
}

export type DetonationsResponse =
  | { status: "NOT_FOUND" | "NO_PARTICIPANT" }
  | { status: "MAP_NOT_VALIDATED" | "UNKNOWN_MAP"; map: string | null }
  | { status: "OK"; detonations: UtilityDetonations };

/** VGL 7.0 — the caller's own grenade detonation points in one of his matches. */
export const getMatchDetonations = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z.object({ matchId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ context, data }): Promise<DetonationsResponse> => {
    const { supabase, userId } = context;
    const [overview, playerIds] = await Promise.all([
      loadPlayerOverview(supabase, userId),
      ownPlayerIds(supabase, userId, "REPLAY"),
    ]);
    const match = overview.matches.find((m) => m.matchId === data.matchId);
    if (!match) return { status: "NOT_FOUND" };
    const keys = playerIds.length
      ? await ownParticipantKeys(supabase, playerIds, [match.matchId])
      : new Map<string, string>();
    const ownKey = keys.get(match.matchId);
    if (!ownKey) return { status: "NO_PARTICIPANT" };
    const support = mapSupport(match.map).status;
    if (support !== "SUPPORTED")
      return {
        status: support === "NOT_VALIDATED" ? "MAP_NOT_VALIDATED" : "UNKNOWN_MAP",
        map: match.map,
      };
    const [events, sides] = await Promise.all([
      supabase
        .from("round_events")
        .select("id, round_number, tick, event_type, data")
        .eq("match_id", match.matchId)
        .eq("actor_steam_id", ownKey)
        .in("event_type", ["flash", "smoke", "he", "incendiary"])
        .limit(REPLAY_EVENTS_PER_ROUND_LIMIT * 2),
      supabase
        .from("round_players")
        .select("round_number, side")
        .eq("match_id", match.matchId)
        .eq("participant_key", ownKey),
    ]);
    const err = events.error ?? sides.error;
    if (err) throw new Error(`DETONATIONS_READ_FAILED:${err.code ?? "unknown"}`);
    const sideByRound = new Map<number, "T" | "CT">();
    for (const s of sides.data ?? []) {
      const v = typeof s.side === "string" ? s.side.toUpperCase() : null;
      if (v === "T" || v === "CT") sideByRound.set(s.round_number, v);
    }
    const detonations = buildDetonations(
      match.map,
      (events.data ?? []).map((e) => {
        const d = (e.data ?? null) as Record<string, unknown> | null;
        const pos = d?.["detonation_position"];
        return {
          id: e.id,
          round: e.round_number ?? 0,
          tick: e.tick,
          type: e.event_type,
          position: pos && typeof pos === "object" ? (pos as Record<string, unknown>) : null,
          side: sideByRound.get(e.round_number ?? -1) ?? null,
        };
      }),
    );
    return detonations ? { status: "OK", detonations } : { status: "UNKNOWN_MAP", map: match.map };
  });
