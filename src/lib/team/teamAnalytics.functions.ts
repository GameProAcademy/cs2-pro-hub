/**
 * CS2 PRO TIMES — T8: team analytics and MVP (members only).
 *
 * Reads the team read model (team_matches) with the caller's client (RLS) and the OFFICIAL
 * per-player rows server-side (match_metrics, match_rounds/round_players for the score and kills in
 * won rounds). The MVP of each match is computed with `cs2.team-match-mvp.v1` and stored (service)
 * when its input changed. Returns nicknames and numbers only — no SteamIDs, keys or account ids.
 */
import { createHash } from "node:crypto";

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  evolution,
  lineups,
  pairRecords,
  playerComparison,
  teamOverview,
  TEAM_ANALYTICS_VERSION,
  type AnalyticsMatch,
  type AnalyticsPlayerMetrics,
  type EvolutionWindow,
  type LineupRecord,
  type PairRecord,
  type PlayerComparison,
  type TeamOverview,
} from "@/lib/team/teamAnalytics";
import type { PairChemistry } from "@/lib/team/pairChemistry";
import type { ChemistryInput } from "@/lib/team/teamChemistry.server";
import { playerLabel, teamErrorCode } from "@/lib/team/teamCore";
import type { TeamResult } from "@/lib/team/teamCore.functions";
import { teamRoundScore } from "@/lib/team/teamMatches.functions";
import {
  teamMatchMvp,
  TEAM_MVP_VERSION,
  type MvpComponent,
  type MvpState,
} from "@/lib/team/teamMatchMvp";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface TeamStatsMatch {
  id: string;
  map: string | null;
  playedAt: string | null;
  roundsWon: number | null;
  roundsLost: number | null;
  mvp: {
    nickname: string;
    state: MvpState;
    reasons: Array<{ component: MvpComponent; value: number }>;
  } | null;
  mvpState: MvpState;
  coverage: { withMetrics: number; recognized: number };
}
export interface TeamStats {
  version: typeof TEAM_ANALYTICS_VERSION;
  overview: TeamOverview;
  players: Array<
    PlayerComparison & { nickname: string; proScore: number | null; current: boolean }
  >;
  evolution: EvolutionWindow[];
  lineups: Array<LineupRecord & { nicknames: string[] }>;
  pairs: Array<PairRecord & { aName: string; bName: string }>;
  /** `cs2.team-pair-chemistry.v1`: only pairs with enough shared rounds carry numbers */
  chemistry: Array<PairChemistry & { aName: string; bName: string }>;
  matches: TeamStatsMatch[];
}

const num = (v: unknown): number | null =>
  v === null || v === undefined || v === "" ? null : Number(v);

export const getTeamStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ teamId: z.string().uuid() }).strict().parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<TeamStats>> =>
    buildTeamStats(context.supabase, data.teamId),
  );

/** Shared by the stats page and the Team Coach context (members only: RLS on team_matches). */
export async function buildTeamStats(
  userDb: unknown,
  teamId: string,
): Promise<TeamResult<TeamStats>> {
  // Security Hardening 1.0: the roster and the scores below are read with the service role, so the
  // caller must be a current member of THIS team first (a non-member used to get them).
  const { data: member, error: memberError } = await (userDb as Db).rpc("is_team_member", {
    _team_id: teamId,
  });
  if (memberError) return { ok: false, error: teamErrorCode(memberError) };
  if (member !== true) return { ok: false, error: "TEAM_FORBIDDEN" };
  const { data: tms, error } = await (userDb as Db)
    .from("team_matches")
    .select("id, match_id, recognized_count")
    .eq("team_id", teamId)
    .order("detected_at", { ascending: false })
    .limit(200);
  if (error) return { ok: false, error: teamErrorCode(error) };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = supabaseAdmin as Db;
  const rows = (tms ?? []) as Array<{ id: string; match_id: string; recognized_count: number }>;
  const matchIds = rows.map((r) => r.match_id);
  const tmIds = rows.map((r) => r.id);
  const [
    { data: members },
    { data: links },
    { data: matches },
    { data: rounds },
    { data: mvpRows },
  ] = await Promise.all([
    admin
      .from("team_members")
      .select("id, user_id, left_at, player:player_profiles(id, nickname, public_id)")
      .eq("team_id", teamId),
    tmIds.length
      ? admin
          .from("team_match_players")
          .select(
            "team_match_id, member_id, player_id, participant:match_participants(participant_key)",
          )
          .in("team_match_id", tmIds)
      : { data: [] },
    matchIds.length
      ? admin.from("matches").select("id, map, played_at, match_date").in("id", matchIds)
      : { data: [] },
    matchIds.length
      ? admin
          .from("match_rounds")
          .select("match_id, round_number, winning_side")
          .in("match_id", matchIds)
      : { data: [] },
    tmIds.length
      ? admin.from("team_match_mvp").select("*").in("team_match_id", tmIds)
      : { data: [] },
  ]);
  const memberRows = (members ?? []) as Array<Record<string, unknown>>;
  const nick = new Map<string, string>();
  const playerOf = new Map<string, string>();
  for (const m of memberRows) {
    const p = m["player"] as {
      id?: string;
      nickname?: string | null;
      public_id?: string | null;
    } | null;
    nick.set(m["id"] as string, playerLabel(p?.nickname, p?.public_id));
    if (p?.id) playerOf.set(m["id"] as string, p.id);
  }
  const linkRows = (links ?? []) as Array<Record<string, unknown>>;
  const playerIds = [...new Set(linkRows.map((l) => l["player_id"] as string).filter(Boolean))];
  const keys = [
    ...new Set(
      linkRows
        .map((l) => (l["participant"] as { participant_key?: string } | null)?.participant_key)
        .filter(Boolean) as string[],
    ),
  ];
  const [{ data: metricRows }, { data: rp }] = await Promise.all([
    matchIds.length && playerIds.length
      ? admin.from("match_metrics").select("*").in("match_id", matchIds).in("player_id", playerIds)
      : { data: [] },
    matchIds.length && keys.length
      ? admin
          .from("round_players")
          .select("match_id, round_number, participant_key, side, kills")
          .in("match_id", matchIds)
          .in("participant_key", keys)
      : { data: [] },
  ]);
  const mm = (metricRows ?? []) as Array<Record<string, unknown>>;
  const rpRows = (rp ?? []) as Array<Record<string, unknown>>;
  const roundRows = (rounds ?? []) as Array<Record<string, unknown>>;
  const storedMvp = new Map(
    ((mvpRows ?? []) as Array<Record<string, unknown>>).map((r) => [
      r["team_match_id"] as string,
      r,
    ]),
  );

  const analytics: AnalyticsMatch[] = [];
  const chemInput: ChemistryInput[] = [];
  const statsMatches: TeamStatsMatch[] = [];
  const upserts: Array<Record<string, unknown>> = [];
  for (const tm of rows) {
    const m = ((matches ?? []) as Array<Record<string, unknown>>).find(
      (x) => x["id"] === tm.match_id,
    );
    const ls = linkRows.filter((l) => l["team_match_id"] === tm.id && l["member_id"]);
    const keyOf = new Map(
      ls.map((l) => [
        l["member_id"] as string,
        (l["participant"] as { participant_key?: string } | null)?.participant_key ?? "",
      ]),
    );
    chemInput.push({ matchId: tm.match_id, memberKeys: keyOf });
    const anyKey = [...keyOf.values()][0];
    const sideByRound = new Map<number, string>();
    for (const r of rpRows)
      if (r["match_id"] === tm.match_id && r["participant_key"] === anyKey && r["side"])
        sideByRound.set(r["round_number"] as number, r["side"] as string);
    const mRounds = roundRows
      .filter((r) => r["match_id"] === tm.match_id)
      .map((r) => ({
        round: r["round_number"] as number,
        winningSide: (r["winning_side"] as string | null) ?? null,
      }));
    const score = teamRoundScore(mRounds, sideByRound);
    const wonRounds = new Set(
      mRounds
        .filter((r) => r.winningSide && sideByRound.get(r.round) === r.winningSide)
        .map((r) => r.round),
    );
    const metrics: Record<string, AnalyticsPlayerMetrics> = {};
    const mvpInputs = [];
    for (const l of ls) {
      const memberId = l["member_id"] as string;
      const row = mm.find(
        (x) => x["match_id"] === tm.match_id && x["player_id"] === l["player_id"],
      );
      if (!row) continue;
      const pm: AnalyticsPlayerMetrics = {
        rating: num(row["rating"]),
        adr: num(row["adr"]),
        kast: num(row["kast"]),
        hsPercent: num(row["hs_percent"]),
        firstKills: num(row["first_kills"]),
        firstDeaths: num(row["first_deaths"]),
        tradeKills: num(row["trade_kills"]),
        clutchWins: num(row["clutch_wins"]),
        utilityDamage: num(row["utility_damage"]),
        flashAssists: num(row["flash_assists"]),
      };
      metrics[memberId] = pm;
      const k = keyOf.get(memberId);
      const winKills = score
        ? rpRows
            .filter(
              (r) =>
                r["match_id"] === tm.match_id &&
                r["participant_key"] === k &&
                wonRounds.has(r["round_number"] as number),
            )
            .reduce((s, r) => s + (num(r["kills"]) ?? 0), 0)
        : null;
      mvpInputs.push({ memberId, ...pm, winRoundKills: winKills });
    }
    const digest = createHash("sha256")
      .update(JSON.stringify([TEAM_MVP_VERSION, mvpInputs]))
      .digest("hex")
      .slice(0, 64);
    const prior = storedMvp.get(tm.id);
    const mvp = teamMatchMvp(mvpInputs);
    if (!prior || prior["input_digest"] !== digest)
      upserts.push({
        team_match_id: tm.id,
        team_id: teamId,
        contract_version: TEAM_MVP_VERSION,
        member_id: mvp.mvp,
        state: mvp.state,
        score: mvp.ranking[0]?.score ?? null,
        components: {
          ranking: mvp.ranking.map((r) => ({
            member: r.memberId,
            score: r.score,
            reasons: r.reasons,
          })),
        },
        input_digest: digest,
        computed_at: new Date().toISOString(),
      });
    const members = ls.map((l) => l["member_id"] as string);
    analytics.push({
      id: tm.id,
      map: (m?.["map"] as string | null) ?? null,
      playedAt: ((m?.["played_at"] ?? m?.["match_date"]) as string | null) ?? null,
      roundsWon: score?.won ?? null,
      roundsLost: score?.lost ?? null,
      members,
      metrics,
      mvp: mvp.state === "INSUFFICIENT_SAMPLE" ? null : mvp.mvp,
    });
    statsMatches.push({
      id: tm.id,
      map: (m?.["map"] as string | null) ?? null,
      playedAt: ((m?.["played_at"] ?? m?.["match_date"]) as string | null) ?? null,
      roundsWon: score?.won ?? null,
      roundsLost: score?.lost ?? null,
      mvp:
        mvp.mvp && mvp.state !== "INSUFFICIENT_SAMPLE"
          ? {
              nickname: nick.get(mvp.mvp) ?? "#?",
              state: mvp.state,
              reasons: mvp.ranking[0]?.reasons ?? [],
            }
          : null,
      mvpState: mvp.state,
      coverage: { withMetrics: mvp.eligible, recognized: members.length },
    });
  }
  if (upserts.length) {
    const { error: upErr } = await admin
      .from("team_match_mvp")
      .upsert(upserts, { onConflict: "team_match_id" });
    if (upErr) console.warn("[team] mvp not stored", { code: upErr.code });
  }

  const current = memberRows.filter((m) => m["left_at"] === null).map((m) => m["id"] as string);
  const everyone = [...new Set([...current, ...analytics.flatMap((a) => a.members)])];
  // individual CS2 PRO Score, exactly as pro-score-v1 reports it (READY only)
  const [{ loadPlayerDna }, { buildProScore }] = await Promise.all([
    import("@/lib/playerData.functions"),
    import("@/lib/proScore"),
  ]);
  const scores = new Map<string, number | null>();
  await Promise.all(
    everyone.map(async (id) => {
      const pid = playerOf.get(id);
      if (!pid) {
        scores.set(id, null);
        return;
      }
      try {
        const userId = memberRows.find((m) => m["id"] === id)?.["user_id"] as string;
        const s = buildProScore((await loadPlayerDna(admin, userId)).rows);
        scores.set(id, s.state === "READY" ? s.score : null);
      } catch {
        scores.set(id, null);
      }
    }),
  );
  const name = (id: string) => nick.get(id) ?? "#?";
  const { loadPairChemistry } = await import("@/lib/team/teamChemistry.server");
  const chemistry = await loadPairChemistry(admin, chemInput).catch(() => []);
  return {
    ok: true,
    data: {
      version: TEAM_ANALYTICS_VERSION,
      overview: teamOverview(analytics),
      players: playerComparison(analytics, everyone).map((p) => ({
        ...p,
        nickname: name(p.memberId),
        proScore: scores.get(p.memberId) ?? null,
        current: current.includes(p.memberId),
      })),
      evolution: evolution(analytics),
      lineups: lineups(analytics, current).map((l) => ({ ...l, nicknames: l.members.map(name) })),
      pairs: pairRecords(analytics).map((p) => ({ ...p, aName: name(p.a), bName: name(p.b) })),
      chemistry: chemistry.map((p) => ({ ...p, aName: name(p.a), bName: name(p.b) })),
      matches: statsMatches,
    },
  };
}
