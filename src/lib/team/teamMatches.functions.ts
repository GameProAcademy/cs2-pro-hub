/**
 * CS2 PRO TIMES — T9: team matches (read model) and team demo uploads.
 *
 * `team_matches` is read with the caller's client (RLS: members only); match details are then
 * read server-side as a WHITELIST: map, date, rounds, the team's rounds won (counted from
 * `match_rounds.winning_side` against the team's side in each round) and the members' nicknames.
 * Never SteamIDs, participant keys or account ids. Nothing is written to canonical tables.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import { playerLabel, teamErrorCode } from "@/lib/team/teamCore";
import type { TeamResult } from "@/lib/team/teamCore.functions";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface TeamMatchRow {
  id: string;
  map: string | null;
  playedAt: string | null;
  rounds: number | null;
  /** Rounds won by the team's side; null when the round data does not allow it. */
  roundsWon: number | null;
  roundsLost: number | null;
  recognized: number;
  fullLineup: boolean;
  players: string[];
}

/** Rounds won/lost by a team given its side in round 1 and the swap at the half (MR12 → 13). */
export function teamRoundScore(
  rounds: Array<{ round: number; winningSide: string | null }>,
  sideByRound: Map<number, string>,
): { won: number; lost: number } | null {
  if (!rounds.length) return null;
  let won = 0;
  let lost = 0;
  for (const r of rounds) {
    const side = sideByRound.get(r.round);
    if (!side || !r.winningSide) return null;
    if (side === r.winningSide) won += 1;
    else lost += 1;
  }
  return { won, lost };
}

export const listTeamMatches = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ teamId: z.string().uuid() }).strict().parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<TeamMatchRow[]>> => {
    const { data: tms, error } = await (context.supabase as Db)
      .from("team_matches")
      .select("id, match_id, recognized_count, full_lineup, match_team_label")
      .eq("team_id", data.teamId)
      .order("detected_at", { ascending: false })
      .limit(100);
    if (error) return { ok: false, error: teamErrorCode(error) };
    const rows = (tms ?? []) as Array<Record<string, unknown>>;
    if (!rows.length) return { ok: true, data: [] };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as Db;
    const matchIds = rows.map((r) => r["match_id"] as string);
    const tmIds = rows.map((r) => r["id"] as string);
    const [{ data: matches }, { data: links }, { data: rounds }] = await Promise.all([
      admin.from("matches").select("id, map, played_at, match_date, rounds").in("id", matchIds),
      admin
        .from("team_match_players")
        .select(
          "team_match_id, participant:match_participants(participant_key), player:player_profiles(nickname, public_id)",
        )
        .in("team_match_id", tmIds),
      admin
        .from("match_rounds")
        .select("match_id, round_number, winning_side")
        .in("match_id", matchIds),
    ]);
    const linkRows = (links ?? []) as Array<Record<string, unknown>>;
    const keysByTm = new Map<string, string[]>();
    for (const l of linkRows) {
      const k = (l["participant"] as { participant_key?: string } | null)?.participant_key;
      if (!k) continue;
      const id = l["team_match_id"] as string;
      keysByTm.set(id, [...(keysByTm.get(id) ?? []), k]);
    }
    // the team's side per round, read from one recognized player of each match
    const anyKey = [...keysByTm.values()].map((ks) => ks[0]).filter(Boolean) as string[];
    const { data: sides } = anyKey.length
      ? await admin
          .from("round_players")
          .select("match_id, round_number, participant_key, side")
          .in("match_id", matchIds)
          .in("participant_key", anyKey)
      : { data: [] };
    const out: TeamMatchRow[] = rows.map((r) => {
      const m = ((matches ?? []) as Array<Record<string, unknown>>).find(
        (x) => x["id"] === r["match_id"],
      );
      const key = keysByTm.get(r["id"] as string)?.[0];
      const sideByRound = new Map<number, string>();
      for (const s of (sides ?? []) as Array<Record<string, unknown>>)
        if (s["match_id"] === r["match_id"] && s["participant_key"] === key && s["side"])
          sideByRound.set(s["round_number"] as number, s["side"] as string);
      const rr = ((rounds ?? []) as Array<Record<string, unknown>>)
        .filter((x) => x["match_id"] === r["match_id"])
        .map((x) => ({
          round: x["round_number"] as number,
          winningSide: (x["winning_side"] as string | null) ?? null,
        }));
      const score = teamRoundScore(rr, sideByRound);
      return {
        id: r["id"] as string,
        map: (m?.["map"] as string | null) ?? null,
        playedAt: ((m?.["played_at"] ?? m?.["match_date"]) as string | null) ?? null,
        rounds: (m?.["rounds"] as number | null) ?? null,
        roundsWon: score?.won ?? null,
        roundsLost: score?.lost ?? null,
        recognized: r["recognized_count"] as number,
        fullLineup: r["full_lineup"] === true,
        players: linkRows
          .filter((l) => l["team_match_id"] === r["id"])
          .map((l) => {
            const pl = l["player"] as {
              nickname?: string | null;
              public_id?: string | null;
            } | null;
            return playerLabel(pl?.nickname, pl?.public_id);
          }),
      };
    });
    return { ok: true, data: out };
  });

export const detectTeamMatches = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ teamId: z.string().uuid() }).strict().parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<{ found: number }>> => {
    const { data: n, error } = await (context.supabase as Db).rpc("team_detect_matches", {
      _team_id: data.teamId,
    });
    return error
      ? { ok: false, error: teamErrorCode(error) }
      : { ok: true, data: { found: (n as number) ?? 0 } };
  });

/** The member's preference: count my uploads as team demos (owner / `upload_demo` only). */
export const setMyUploadAsTeam = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ on: z.boolean() }).strict().parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<null>> => {
    const { error } = await (context.supabase as Db).rpc("set_my_upload_as_team", { _on: data.on });
    return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: null };
  });
