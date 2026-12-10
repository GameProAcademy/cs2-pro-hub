/**
 * CS2 PRO TIMES — T14 opponents and T15 calendar. Reads with the caller's client (RLS: members);
 * writes through RPCs (owner/coach). The opponent report reads only matches the team already has.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import { opponentReport, type OppRound, type OpponentReport } from "@/lib/team/opponentReport";
import { teamErrorCode } from "@/lib/team/teamCore";
import type { TeamResult } from "@/lib/team/teamCore.functions";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

const ok = (data: string | null): TeamResult<string | null> => ({ ok: true, data });
const call = async (
  db: Db,
  fn: string,
  args: Record<string, unknown>,
): Promise<TeamResult<string | null>> => {
  const { data, error } = await db.rpc(fn, args);
  return error
    ? { ok: false, error: teamErrorCode(error) }
    : ok(typeof data === "string" ? data : null);
};

export interface OpponentRow {
  id: string;
  name: string;
  tag: string | null;
  notes: string;
  matchIds: string[];
}
export interface TeamMatchOption {
  matchId: string;
  map: string | null;
  playedAt: string | null;
}

export const listOpponents = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ teamId: z.string().uuid() }).strict().parse(input))
  .handler(
    async ({
      context,
      data,
    }): Promise<{ opponents: OpponentRow[]; matches: TeamMatchOption[]; staff: boolean }> => {
      const db = context.supabase as Db;
      const [{ data: ops }, { data: links }, { data: tms }, { data: staff }] = await Promise.all([
        db
          .from("team_opponents")
          .select("id, name, tag, notes")
          .eq("team_id", data.teamId)
          .order("name"),
        db.from("team_opponent_matches").select("opponent_id, match_id"),
        db.from("team_matches").select("match_id").eq("team_id", data.teamId).limit(200),
        db.rpc("team_is_staff", { _team_id: data.teamId }),
      ]);
      const ids = ((tms ?? []) as Array<{ match_id: string }>).map((r) => r.match_id);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: ms } = ids.length
        ? await (supabaseAdmin as Db)
            .from("matches")
            .select("id, map, played_at, match_date")
            .in("id", ids)
        : { data: [] };
      const l = (links ?? []) as Array<{ opponent_id: string; match_id: string }>;
      return {
        opponents: ((ops ?? []) as Array<Record<string, unknown>>).map((o) => ({
          id: o["id"] as string,
          name: o["name"] as string,
          tag: (o["tag"] as string | null) ?? null,
          notes: (o["notes"] as string) ?? "",
          matchIds: l.filter((x) => x.opponent_id === o["id"]).map((x) => x.match_id),
        })),
        matches: ((ms ?? []) as Array<Record<string, unknown>>)
          .map((m) => ({
            matchId: m["id"] as string,
            map: (m["map"] as string | null) ?? null,
            playedAt: ((m["played_at"] ?? m["match_date"]) as string | null) ?? null,
          }))
          .sort((a, b) => (b.playedAt ?? "").localeCompare(a.playedAt ?? "")),
        staff: staff === true,
      };
    },
  );

export const saveOpponent = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid().nullable(),
        name: z.string().trim().min(2).max(40),
        tag: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9]{0,6}$/)
          .nullable(),
        notes: z.string().trim().max(2000),
      })
      .strict()
      .parse(input),
  )
  .handler(({ context, data }) =>
    call(context.supabase, "upsert_team_opponent", {
      _id: data.id,
      _name: data.name,
      _tag: data.tag,
      _notes: data.notes,
    }),
  );

export const deleteOpponent = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(({ context, data }) =>
    call(context.supabase, "delete_team_opponent", { _opponent_id: data.id }),
  );

export const linkOpponentMatch = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({ opponentId: z.string().uuid(), matchId: z.string().uuid(), on: z.boolean() })
      .strict()
      .parse(input),
  )
  .handler(({ context, data }) =>
    call(context.supabase, "link_team_opponent_match", {
      _opponent_id: data.opponentId,
      _match_id: data.matchId,
      _on: data.on,
    }),
  );

export const getOpponentReport = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z.object({ opponentId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<OpponentReport>> => {
    const db = context.supabase as Db;
    const { data: op } = await db
      .from("team_opponents")
      .select("id, team_id")
      .eq("id", data.opponentId)
      .maybeSingle();
    if (!op) return { ok: false, error: "TEAM_NOT_FOUND" };
    const { data: links } = await db
      .from("team_opponent_matches")
      .select("match_id")
      .eq("opponent_id", data.opponentId);
    const matchIds = ((links ?? []) as Array<{ match_id: string }>).map((l) => l.match_id);
    if (!matchIds.length) return { ok: true, data: opponentReport([], new Set()) };
    const { data: tms } = await db
      .from("team_matches")
      .select("id, match_id")
      .eq("team_id", op.team_id)
      .in("match_id", matchIds);
    const tmRows = (tms ?? []) as Array<{ id: string; match_id: string }>;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as Db;
    const [{ data: lp }, { data: ms }, { data: rounds }, { data: events }] = await Promise.all([
      tmRows.length
        ? admin
            .from("team_match_players")
            .select("team_match_id, participant:match_participants(participant_key, steam_id64)")
            .in(
              "team_match_id",
              tmRows.map((t) => t.id),
            )
        : { data: [] },
      admin.from("matches").select("id, map").in("id", matchIds),
      admin
        .from("match_rounds")
        .select("match_id, round_number, winning_side")
        .in("match_id", matchIds),
      admin
        .from("round_events")
        .select("match_id, round_number, tick, event_type, actor_steam_id, victim_steam_id")
        .in("match_id", matchIds)
        .in("event_type", ["kill", "bomb_plant", "smoke", "flash", "he", "incendiary"])
        .limit(30000),
    ]);
    const team = new Set<string>();
    const keyOf = new Map<string, string>();
    for (const l of (lp ?? []) as Array<Record<string, unknown>>) {
      const p = l["participant"] as { participant_key?: string; steam_id64?: string | null } | null;
      const tm = tmRows.find((t) => t.id === l["team_match_id"]);
      if (p?.steam_id64) team.add(p.steam_id64);
      if (tm && p?.participant_key && !keyOf.has(tm.match_id))
        keyOf.set(tm.match_id, p.participant_key);
    }
    const keys = [...keyOf.values()];
    const { data: sides } = keys.length
      ? await admin
          .from("round_players")
          .select("match_id, round_number, participant_key, side")
          .in("match_id", matchIds)
          .in("participant_key", keys)
      : { data: [] };
    const sideOf = new Map<string, string>();
    for (const s of (sides ?? []) as Array<Record<string, unknown>>)
      if (keyOf.get(s["match_id"] as string) === s["participant_key"] && s["side"])
        sideOf.set(
          `${s["match_id"] as string}:${s["round_number"] as number}`,
          s["side"] as string,
        );
    const mapOf = new Map(
      ((ms ?? []) as Array<Record<string, unknown>>).map((m) => [
        m["id"] as string,
        (m["map"] as string | null) ?? null,
      ]),
    );
    const ev = (events ?? []) as Array<Record<string, unknown>>;
    const rs: OppRound[] = ((rounds ?? []) as Array<Record<string, unknown>>).map((r) => {
      const side = sideOf.get(`${r["match_id"] as string}:${r["round_number"] as number}`);
      const ws = r["winning_side"] as string | null;
      return {
        matchId: r["match_id"] as string,
        map: mapOf.get(r["match_id"] as string) ?? null,
        round: r["round_number"] as number,
        teamSide: side === "CT" || side === "T" ? side : null,
        winningSide: ws === "CT" || ws === "T" ? ws : null,
        events: ev
          .filter((e) => e["match_id"] === r["match_id"] && e["round_number"] === r["round_number"])
          .map((e) => ({
            type: e["event_type"] as string,
            actor: (e["actor_steam_id"] as string | null) ?? null,
            victim: (e["victim_steam_id"] as string | null) ?? null,
            tick: Number(e["tick"]),
          })),
      };
    });
    return { ok: true, data: opponentReport(rs, team) };
  });

// ---- T15 calendar ----
export const EVENT_KINDS = ["practice", "match", "review", "tryout", "other"] as const;
export interface TeamEvent {
  id: string;
  kind: (typeof EVENT_KINDS)[number];
  title: string;
  startsAt: string;
  endsAt: string | null;
  notes: string;
  opponentId: string | null;
  boardId: string | null;
}

export const listTeamEvents = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        teamId: z.string().uuid(),
        // Missão 3 (F10): the visible range of the month/week view (at most ~7 weeks).
        from: z.string().datetime().optional(),
        to: z.string().datetime().optional(),
      })
      .strict()
      .refine(
        (v) =>
          !v.from ||
          !v.to ||
          (Date.parse(v.to) > Date.parse(v.from) &&
            Date.parse(v.to) - Date.parse(v.from) <= 62 * 86_400_000),
      )
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<{ events: TeamEvent[]; staff: boolean }> => {
    const db = context.supabase as Db;
    const since = data.from ?? new Date(Date.now() - 7 * 86_400_000).toISOString();
    let query = db
      .from("team_events")
      .select("*")
      .eq("team_id", data.teamId)
      .gte("starts_at", since)
      .order("starts_at")
      .limit(300);
    if (data.to) query = query.lt("starts_at", data.to);
    const [{ data: rows }, { data: staff }] = await Promise.all([
      query,
      db.rpc("team_is_staff", { _team_id: data.teamId }),
    ]);
    return {
      events: ((rows ?? []) as Array<Record<string, unknown>>).map((e) => ({
        id: e["id"] as string,
        kind: e["kind"] as TeamEvent["kind"],
        title: e["title"] as string,
        startsAt: e["starts_at"] as string,
        endsAt: (e["ends_at"] as string | null) ?? null,
        notes: (e["notes"] as string) ?? "",
        opponentId: (e["opponent_id"] as string | null) ?? null,
        boardId: (e["board_id"] as string | null) ?? null,
      })),
      staff: staff === true,
    };
  });

export const saveTeamEvent = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid().nullable(),
        kind: z.enum(EVENT_KINDS),
        title: z.string().trim().min(2).max(80),
        startsAt: z.string().datetime({ offset: true }),
        endsAt: z.string().datetime({ offset: true }).nullable(),
        notes: z.string().trim().max(500),
        opponentId: z.string().uuid().nullable(),
        boardId: z.string().uuid().nullable(),
      })
      .strict()
      .parse(input),
  )
  .handler(({ context, data }) =>
    call(context.supabase, "upsert_team_event", {
      _id: data.id,
      _e: {
        kind: data.kind,
        title: data.title,
        starts_at: data.startsAt,
        ends_at: data.endsAt,
        notes: data.notes,
        opponent_id: data.opponentId,
        board_id: data.boardId,
      },
    }),
  );

export const deleteTeamEvent = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(({ context, data }) => call(context.supabase, "delete_team_event", { _id: data.id }));
