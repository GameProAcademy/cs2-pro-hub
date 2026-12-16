/**
 * CS2 PRO TIMES — T6 Player Finder: LFT players directory, cs2.team-candidate-fit.v1,
 * favorites (private team shortlist) and tryouts.
 *
 * Only players who turned LFT on (looking / open to offers / in tryout) AND have a public
 * individual profile are ever listed. Returned fields are a whitelist: nick, public id, avatar-free
 * LFT preferences and the individual CS2 PRO Score exactly as pro-score-v1 computes it (READY
 * only; never re-weighted). Never e-mail, SteamID or account ids. The fit is a preference match.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import { candidateFit, type CandidateFit } from "@/lib/team/candidateFit";
import {
  playerLabel,
  COMPETITIVE_GOALS,
  TEAM_LANGUAGES,
  TEAM_REGIONS,
  teamErrorCode,
} from "@/lib/team/teamCore";
import type { TeamResult } from "@/lib/team/teamCore.functions";
import { CS2_MAPS, FINDER_ROLES, PERIODS, notifyTeamUsers } from "@/lib/team/teamFinder.functions";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

const SCOUT_LIMIT = 60;

export const scoutFiltersSchema = z
  .object({
    teamId: z.string().uuid(),
    role: z.enum(FINDER_ROLES).nullable().default(null),
    region: z.enum(TEAM_REGIONS).nullable().default(null),
    language: z.enum(TEAM_LANGUAGES).nullable().default(null),
    map: z.enum(CS2_MAPS).nullable().default(null),
    day: z.number().int().min(0).max(6).nullable().default(null),
    period: z.enum(PERIODS).nullable().default(null),
    scoreMin: z.number().int().min(0).max(100).nullable().default(null),
    scoreMax: z.number().int().min(0).max(100).nullable().default(null),
    goal: z.enum(COMPETITIVE_GOALS).nullable().default(null),
    slot: z.enum(["any", "starter", "substitute"]).default("any"),
    favoritesOnly: z.boolean().default(false),
    sort: z.enum(["fit", "score", "recent"]).default("fit"),
  })
  .strict();
export type ScoutFilters = z.infer<typeof scoutFiltersSchema>;

export interface ScoutPlayer {
  publicId: string;
  nickname: string;
  status: string;
  title: string;
  bio: string;
  primaryRole: string | null;
  secondaryRoles: string[];
  languages: string[];
  maps: string[];
  region: string | null;
  country: string | null;
  days: number[];
  periods: string[];
  experience: string;
  goal: string | null;
  wantsStarter: boolean;
  wantsSubstitute: boolean;
  proScore: number | null;
  fit: CandidateFit;
  favorite: boolean;
  favoriteNote: string;
  updatedAt: string;
  /**
   * UX 1.1: the player's profile photo (own uploaded file only), signed for 10 minutes — always
   * shown to the recruiting team, see src/lib/team/playerIdentity.server.ts.
   */
  avatarUrl?: string | null;
}

export interface ScoutPage {
  players: ScoutPlayer[];
  hasListing: boolean;
  canTryout: boolean;
}

export function matchesScout(p: ScoutPlayer, f: ScoutFilters): boolean {
  if (f.favoritesOnly && !p.favorite) return false;
  if (f.role && p.primaryRole !== f.role && !p.secondaryRoles.includes(f.role)) return false;
  if (f.region && p.region !== f.region) return false;
  if (f.language && !p.languages.includes(f.language)) return false;
  if (f.map && !p.maps.includes(f.map)) return false;
  if (f.day !== null && !p.days.includes(f.day)) return false;
  if (f.period && !p.periods.includes(f.period)) return false;
  if (f.goal && p.goal !== f.goal) return false;
  if (f.slot === "starter" && !p.wantsStarter) return false;
  if (f.slot === "substitute" && !p.wantsSubstitute) return false;
  if (f.scoreMin !== null && (p.proScore === null || p.proScore < f.scoreMin)) return false;
  if (f.scoreMax !== null && (p.proScore === null || p.proScore > f.scoreMax)) return false;
  return true;
}

export function sortScout(list: ScoutPlayer[], sort: ScoutFilters["sort"]): ScoutPlayer[] {
  const n = (v: number | null) => (v === null ? -1 : v);
  return [...list].sort((a, b) =>
    sort === "score"
      ? n(b.proScore) - n(a.proScore)
      : sort === "recent"
        ? b.updatedAt.localeCompare(a.updatedAt)
        : n(b.fit.fit) - n(a.fit.fit) || n(b.proScore) - n(a.proScore),
  );
}

async function canScout(db: Db, teamId: string) {
  const [a, b] = await Promise.all([
    db.rpc("team_can", { _team_id: teamId, _permission: "manage_applications" }),
    db.rpc("team_can", { _team_id: teamId, _permission: "invite" }),
  ]);
  return { manage: a.data === true, scout: a.data === true || b.data === true };
}

export const listScoutPlayers = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => scoutFiltersSchema.parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<ScoutPage>> => {
    const perm = await canScout(context.supabase as Db, data.teamId);
    if (!perm.scout) return { ok: false, error: "TEAM_FORBIDDEN" };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as Db;
    const [{ data: listing }, { data: lft }, { data: favs }, { data: members }] = await Promise.all(
      [
        admin
          .from("team_recruitment_listings")
          .select("*")
          .eq("team_id", data.teamId)
          .maybeSingle(),
        admin
          .from("team_player_preferences")
          .select("*")
          .in("status", ["looking", "open_to_offers", "tryout"])
          .order("updated_at", { ascending: false })
          .limit(300),
        admin.from("team_player_favorites").select("user_id, note").eq("team_id", data.teamId),
        admin.from("team_members").select("user_id").is("left_at", null),
      ],
    );
    const inTeam = new Set(((members ?? []) as Array<{ user_id: string }>).map((m) => m.user_id));
    const rows = ((lft ?? []) as Array<Record<string, unknown>>).filter(
      (r) => !inTeam.has(r["user_id"] as string),
    );
    const ids = rows.map((r) => r["user_id"] as string);
    const { data: profiles } = ids.length
      ? await admin
          .from("player_profiles")
          .select("user_id, nickname, public_id, public_profile")
          .in("user_id", ids)
          .eq("public_profile", true)
      : { data: [] };
    const prof = new Map(
      ((profiles ?? []) as Array<Record<string, unknown>>).map((p) => [p["user_id"] as string, p]),
    );
    const fav = new Map(
      ((favs ?? []) as Array<{ user_id: string; note: string }>).map((f) => [f.user_id, f.note]),
    );
    const l = (listing ?? null) as Record<string, unknown> | null;
    const fitListing = {
      roles: (l?.["roles"] as string[]) ?? [],
      languages: (l?.["languages"] as string[]) ?? [],
      maps: (l?.["maps"] as string[]) ?? [],
      days: (l?.["days"] as number[]) ?? [],
      periods: (l?.["periods"] as string[]) ?? [],
      scoreMin: (l?.["score_min"] as number | null) ?? null,
      scoreMax: (l?.["score_max"] as number | null) ?? null,
    };
    const visible = rows.filter((r) => prof.has(r["user_id"] as string)).slice(0, SCOUT_LIMIT);
    const [{ loadPlayerDna }, { buildProScore }, { loadPlayerIdentities }] = await Promise.all([
      import("@/lib/playerData.functions"),
      import("@/lib/proScore"),
      import("@/lib/team/playerIdentity.server"),
    ]);
    // UX 1.1: nick (canonical) and photo always shown to the recruiting team.
    const identity = await loadPlayerIdentities(
      admin,
      visible.map((r) => r["user_id"] as string),
    );
    const players: ScoutPlayer[] = await Promise.all(
      visible.map(async (r) => {
        const uid = r["user_id"] as string;
        const p = prof.get(uid) as Record<string, unknown>;
        let proScore: number | null = null;
        try {
          const dna = await loadPlayerDna(admin, uid);
          const s = buildProScore(dna.rows);
          proScore = s.state === "READY" ? s.score : null;
        } catch {
          proScore = null;
        }
        const cand = {
          primaryRole: (r["primary_role"] as string | null) ?? null,
          secondaryRoles: (r["secondary_roles"] as string[]) ?? [],
          languages: (r["languages"] as string[]) ?? [],
          maps: (r["maps"] as string[]) ?? [],
          days: (r["days"] as number[]) ?? [],
          periods: (r["periods"] as string[]) ?? [],
          proScore,
        };
        return {
          publicId: p["public_id"] as string,
          nickname: identity.get(uid)?.nickname || ((p["nickname"] as string | null) ?? ""),
          status: r["status"] as string,
          title: (r["title"] as string) ?? "",
          bio: ((r["bio"] as string) ?? "").slice(0, 600),
          ...cand,
          region: (r["region"] as string | null) ?? null,
          goal: (r["goal"] as string | null) ?? null,
          country: (r["country"] as string | null) ?? null,
          experience: (r["experience"] as string) ?? "",
          wantsStarter: r["wants_starter"] === true,
          wantsSubstitute: r["wants_substitute"] === true,
          fit: candidateFit(fitListing, cand),
          favorite: fav.has(uid),
          favoriteNote: fav.get(uid) ?? "",
          updatedAt: String(r["updated_at"] ?? ""),
          avatarUrl: identity.get(uid)?.avatarUrl ?? null,
        };
      }),
    );
    return {
      ok: true,
      data: {
        players: sortScout(
          players.filter((p) => matchesScout(p, data)),
          data.sort,
        ),
        hasListing: l !== null,
        canTryout: perm.manage,
      },
    };
  });

export const toggleFavorite = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        teamId: z.string().uuid(),
        publicId: z.string().trim().min(4).max(16),
        on: z.boolean(),
        note: z.string().trim().max(300).nullable(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<null>> => {
    const { error } = await (context.supabase as Db).rpc("toggle_team_favorite", {
      _team_id: data.teamId,
      _public_id: data.publicId,
      _on: data.on,
      _note: data.note,
    });
    return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: null };
  });

export const scheduleTryout = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        teamId: z.string().uuid(),
        publicId: z.string().trim().min(4).max(16).nullable(),
        applicationId: z.string().uuid().nullable(),
        at: z.string().datetime({ offset: true }),
        notes: z.string().trim().max(1000),
        role: z.enum(FINDER_ROLES).nullable(),
      })
      .strict()
      .refine((v) => v.publicId !== null || v.applicationId !== null)
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<{ id: string }>> => {
    const { data: id, error } = await (context.supabase as Db).rpc("schedule_team_tryout", {
      _team_id: data.teamId,
      _public_id: data.publicId,
      _at: data.at,
      _application_id: data.applicationId,
      _notes: data.notes,
      _role: data.role,
    });
    if (error) return { ok: false, error: teamErrorCode(error) };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as Db;
    const [{ data: tr }, { data: team }] = await Promise.all([
      admin.from("team_tryouts").select("user_id").eq("id", id).maybeSingle(),
      admin.from("teams").select("name").eq("id", data.teamId).maybeSingle(),
    ]);
    if (tr?.user_id)
      await notifyTeamUsers(
        [tr.user_id as string],
        "team_tryout_scheduled",
        "/teams",
        { team: (team?.name as string) ?? "", date: data.at },
        `tryout:${id as string}`,
      );
    return { ok: true, data: { id: id as string } };
  });

export const updateTryout = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        tryoutId: z.string().uuid(),
        status: z.enum(["scheduled", "done", "cancelled", "no_show"]),
        notes: z.string().trim().max(1000).nullable(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<null>> => {
    const { error } = await (context.supabase as Db).rpc("update_team_tryout", {
      _tryout_id: data.tryoutId,
      _status: data.status,
      _notes: data.notes,
    });
    return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: null };
  });

export const setTryoutResult = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        tryoutId: z.string().uuid(),
        result: z.enum(["pending", "approved", "rejected"]),
        notes: z.string().trim().max(1000).nullable(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<{ invited: boolean }>> => {
    const { data: row, error } = await (context.supabase as Db).rpc("set_team_tryout_result", {
      _tryout_id: data.tryoutId,
      _result: data.result,
      _notes: data.notes,
    });
    if (error) return { ok: false, error: teamErrorCode(error) };
    const tr = (Array.isArray(row) ? row[0] : row) as Record<string, unknown>;
    if (data.result === "approved" && tr["invite_id"]) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: team } = await (supabaseAdmin as Db)
        .from("teams")
        .select("name")
        .eq("id", tr["team_id"])
        .maybeSingle();
      await notifyTeamUsers(
        [tr["user_id"] as string],
        "team_invite_received",
        "/team/invites",
        { team: (team?.name as string) ?? "" },
        `tryout-approved:${data.tryoutId}`,
      );
    }
    return { ok: true, data: { invited: !!tr["invite_id"] } };
  });

export interface TeamTryoutRow {
  id: string;
  nickname: string;
  /** UX 1.1: the player's photo (own file only), signed for 10 minutes. */
  avatarUrl: string | null;
  publicId: string | null;
  scheduledAt: string;
  status: string;
  notes: string;
  role: string | null;
  result: string;
}

export const listTeamTryouts = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ teamId: z.string().uuid() }).strict().parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<TeamTryoutRow[]>> => {
    const db = context.supabase as Db;
    const { data: rows, error } = await db
      .from("team_tryouts")
      .select("id, user_id, scheduled_at, status, notes, role, result")
      .eq("team_id", data.teamId)
      .order("scheduled_at", { ascending: false })
      .limit(60);
    if (error) return { ok: false, error: teamErrorCode(error) };
    const list = (rows ?? []) as Array<Record<string, unknown>>;
    const ids = list.map((r) => r["user_id"] as string);
    const [{ supabaseAdmin }, { loadPlayerIdentities }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("@/lib/team/playerIdentity.server"),
    ]);
    const [{ data: profiles }, identity] = await Promise.all([
      ids.length
        ? (supabaseAdmin as Db)
            .from("player_profiles")
            .select("user_id, nickname, public_id, public_profile")
            .in("user_id", ids)
        : Promise.resolve({ data: [] }),
      loadPlayerIdentities(supabaseAdmin as Db, ids),
    ]);
    const p = new Map(
      ((profiles ?? []) as Array<Record<string, unknown>>).map((x) => [x["user_id"] as string, x]),
    );
    return {
      ok: true,
      data: list.map((r) => {
        const pr = p.get(r["user_id"] as string);
        return {
          id: r["id"] as string,
          nickname: playerLabel(
            identity.get(r["user_id"] as string)?.nickname || (pr?.["nickname"] as string | null),
            pr?.["public_profile"] ? ((pr?.["public_id"] as string | null) ?? null) : null,
          ),
          avatarUrl: identity.get(r["user_id"] as string)?.avatarUrl ?? null,
          publicId: pr?.["public_profile"] ? ((pr?.["public_id"] as string | null) ?? null) : null,
          scheduledAt: r["scheduled_at"] as string,
          status: r["status"] as string,
          notes: (r["notes"] as string) ?? "",
          role: (r["role"] as string | null) ?? null,
          result: (r["result"] as string) ?? "pending",
        };
      }),
    };
  });

export interface MyTryoutRow {
  id: string;
  teamName: string;
  teamSlug: string;
  /** UX 1.1: the team logo (signed 10 min). */
  teamLogoUrl?: string | null;
  scheduledAt: string;
  status: string;
}

/** The player's own tryouts: date, status and team only (team notes stay with the team). */
export const listMyTryouts = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<MyTryoutRow[]> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as Db)
      .from("team_tryouts")
      .select("id, scheduled_at, status, team:teams(name, slug, logo_path)")
      .eq("user_id", context.userId)
      .order("scheduled_at", { ascending: false })
      .limit(30);
    return Promise.all(
      ((data ?? []) as Array<Record<string, unknown>>).map(async (r) => {
        const t = r["team"] as { name: string; slug: string; logo_path: string | null } | null;
        const signed = t?.logo_path
          ? await (
              await import("@/lib/storage/storageCompat.server")
            )
              .compatSignedUrl(supabaseAdmin as Db, "team-media", t.logo_path, 600)
              .catch(() => null)
          : null;
        return {
          id: r["id"] as string,
          teamName: t?.name ?? "",
          teamSlug: t?.slug ?? "",
          teamLogoUrl: signed?.data?.signedUrl ?? null,
          scheduledAt: r["scheduled_at"] as string,
          status: r["status"] as string,
        };
      }),
    );
  });
