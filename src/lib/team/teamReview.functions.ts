/**
 * CS2 PRO TIMES — T12 collective review: deterministic findings over the team's matches
 * (`cs2.team-findings.v1`) + review sessions with at most 2 open actions. Members read; writing
 * needs `manage_reviews`. Findings return match/round/tick evidence only — never SteamIDs.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { teamErrorCode } from "@/lib/team/teamCore";
import type { TeamResult } from "@/lib/team/teamCore.functions";
import { teamFindings, type FindingRound, type FindingsResult } from "@/lib/team/teamFindings";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface ReviewAction {
  id: string;
  text: string;
  status: "open" | "done" | "replaced";
}
export interface ReviewSession {
  id: string;
  question: string;
  rounds: Array<{ match_id: string; round: number }>;
  status: "open" | "closed";
  createdAt: string;
  actions: ReviewAction[];
}
export interface TeamReviewPage {
  findings: FindingsResult;
  matchMaps: Record<string, string | null>;
  sessions: ReviewSession[];
  canManage: boolean;
}

export const getTeamReview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ teamId: z.string().uuid() }).strict().parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<TeamReviewPage>> => {
    const db = context.supabase as Db;
    const [{ data: tms, error }, { data: reviews }, { data: actions }, { data: can }] =
      await Promise.all([
        db.from("team_matches").select("id, match_id").eq("team_id", data.teamId).limit(100),
        db
          .from("team_reviews")
          .select("*")
          .eq("team_id", data.teamId)
          .order("created_at", { ascending: false })
          .limit(50),
        db
          .from("team_review_actions")
          .select("id, review_id, text, status")
          .eq("team_id", data.teamId),
        db.rpc("team_can", { _team_id: data.teamId, _permission: "manage_reviews" }),
      ]);
    if (error) return { ok: false, error: teamErrorCode(error) };
    const rows = (tms ?? []) as Array<{ id: string; match_id: string }>;
    const matchIds = rows.map((r) => r.match_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as Db;
    const [{ data: links }, { data: matches }, { data: rounds }, { data: events }] = matchIds.length
      ? await Promise.all([
          admin
            .from("team_match_players")
            .select("team_match_id, participant:match_participants(participant_key, steam_id64)")
            .in(
              "team_match_id",
              rows.map((r) => r.id),
            ),
          admin.from("matches").select("id, map").in("id", matchIds),
          admin
            .from("match_rounds")
            .select("match_id, round_number, winning_side")
            .in("match_id", matchIds),
          admin
            .from("round_events")
            .select(
              "match_id, round_number, tick, time_seconds, event_type, actor_steam_id, victim_steam_id",
            )
            .in("match_id", matchIds)
            .in("event_type", ["kill", "bomb_plant"])
            .order("tick", { ascending: true })
            .limit(20000),
        ])
      : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];
    const team = new Set<string>();
    const keysByMatch = new Map<string, string[]>();
    for (const l of (links ?? []) as Array<Record<string, unknown>>) {
      const p = l["participant"] as { participant_key?: string; steam_id64?: string | null } | null;
      const tm = rows.find((r) => r.id === l["team_match_id"]);
      if (!p || !tm) continue;
      if (p.steam_id64) team.add(p.steam_id64);
      if (p.participant_key)
        keysByMatch.set(tm.match_id, [...(keysByMatch.get(tm.match_id) ?? []), p.participant_key]);
    }
    const anyKeys = [...keysByMatch.values()].map((k) => k[0]).filter(Boolean) as string[];
    const { data: sides } = anyKeys.length
      ? await admin
          .from("round_players")
          .select("match_id, round_number, participant_key, side")
          .in("match_id", matchIds)
          .in("participant_key", anyKeys)
      : { data: [] };
    const sideOf = new Map<string, string>();
    for (const s of (sides ?? []) as Array<Record<string, unknown>>)
      if (keysByMatch.get(s["match_id"] as string)?.[0] === s["participant_key"] && s["side"])
        sideOf.set(
          `${s["match_id"] as string}:${s["round_number"] as number}`,
          s["side"] as string,
        );
    const evs = (events ?? []) as Array<Record<string, unknown>>;
    const fr: FindingRound[] = ((rounds ?? []) as Array<Record<string, unknown>>).map((r) => {
      const key = `${r["match_id"] as string}:${r["round_number"] as number}`;
      const side = sideOf.get(key);
      const ws = r["winning_side"] as string | null;
      return {
        matchId: r["match_id"] as string,
        round: r["round_number"] as number,
        teamSide: side === "CT" || side === "T" ? side : null,
        winningSide: ws === "CT" || ws === "T" ? ws : null,
        events: evs
          .filter((e) => e["match_id"] === r["match_id"] && e["round_number"] === r["round_number"])
          .map((e) => ({
            tick: Number(e["tick"]),
            time: e["time_seconds"] === null ? null : Number(e["time_seconds"]),
            type: e["event_type"] as string,
            actor: (e["actor_steam_id"] as string | null) ?? null,
            victim: (e["victim_steam_id"] as string | null) ?? null,
          })),
      };
    });
    const acts = (actions ?? []) as Array<Record<string, unknown>>;
    return {
      ok: true,
      data: {
        findings: teamFindings(fr, team),
        matchMaps: Object.fromEntries(
          ((matches ?? []) as Array<Record<string, unknown>>).map((m) => [
            m["id"] as string,
            (m["map"] as string | null) ?? null,
          ]),
        ),
        sessions: ((reviews ?? []) as Array<Record<string, unknown>>).map((r) => ({
          id: r["id"] as string,
          question: r["question"] as string,
          rounds: (r["rounds"] as Array<{ match_id: string; round: number }>) ?? [],
          status: r["status"] as "open" | "closed",
          createdAt: r["created_at"] as string,
          actions: acts
            .filter((a) => a["review_id"] === r["id"])
            .map((a) => ({
              id: a["id"] as string,
              text: a["text"] as string,
              status: a["status"] as ReviewAction["status"],
            })),
        })),
        canManage: can === true,
      },
    };
  });

const rpc =
  (fn: string) =>
  async (db: Db, args: Record<string, unknown>): Promise<TeamResult<string | null>> => {
    const { data, error } = await db.rpc(fn, args);
    return error
      ? { ok: false, error: teamErrorCode(error) }
      : { ok: true, data: typeof data === "string" ? data : null };
  };

export const createReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        question: z.string().trim().min(5).max(300),
        rounds: z
          .array(
            z
              .object({ match_id: z.string().uuid(), round: z.number().int().min(1).max(60) })
              .strict(),
          )
          .max(30),
      })
      .strict()
      .parse(input),
  )
  .handler(({ context, data }) =>
    rpc("create_team_review")(context.supabase, { _question: data.question, _rounds: data.rounds }),
  );

export const addReviewAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ reviewId: z.string().uuid(), text: z.string().trim().min(3).max(200) })
      .strict()
      .parse(input),
  )
  .handler(({ context, data }) =>
    rpc("add_team_review_action")(context.supabase, {
      _review_id: data.reviewId,
      _text: data.text,
    }),
  );

export const setReviewAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ actionId: z.string().uuid(), status: z.enum(["open", "done", "replaced"]) })
      .strict()
      .parse(input),
  )
  .handler(({ context, data }) =>
    rpc("set_team_review_action")(context.supabase, {
      _action_id: data.actionId,
      _status: data.status,
    }),
  );

export const closeReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ reviewId: z.string().uuid() }).strict().parse(input),
  )
  .handler(({ context, data }) =>
    rpc("close_team_review")(context.supabase, { _review_id: data.reviewId }),
  );

/** Open actions for the team overview (members). */
export const listOpenTeamActions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ teamId: z.string().uuid() }).strict().parse(input))
  .handler(async ({ context, data }): Promise<Array<{ id: string; text: string }>> => {
    const { data: rows } = await (context.supabase as Db)
      .from("team_review_actions")
      .select("id, text")
      .eq("team_id", data.teamId)
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(10);
    return (rows ?? []) as Array<{ id: string; text: string }>;
  });

// ---- Playbook (T12 over T11 boards) ----
export const toggleBoardFavorite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ boardId: z.string().uuid(), on: z.boolean() }).strict().parse(input),
  )
  .handler(({ context, data }) =>
    rpc("toggle_team_board_favorite")(context.supabase, { _board_id: data.boardId, _on: data.on }),
  );

export const duplicateBoard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ boardId: z.string().uuid() }).strict().parse(input),
  )
  .handler(({ context, data }) =>
    rpc("duplicate_team_board")(context.supabase, { _board_id: data.boardId }),
  );

export const listBoardFavorites = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<string[]> => {
    const { data } = await (context.supabase as Db).from("team_board_favorites").select("board_id");
    return ((data ?? []) as Array<{ board_id: string }>).map((r) => r.board_id);
  });
