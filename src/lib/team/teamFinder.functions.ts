/**
 * CS2 PRO TIMES — T5 Team Finder: LFT profile, recruitment listing, team directory, applications.
 *
 * Directory and applicant lists are read server-side (service role) and returned as WHITELISTS:
 * team public fields, listing, roster counts; for applicants: nick, public id (only when the
 * individual public profile is on) and what they wrote. Never e-mail, SteamID or account ids.
 * Writes are RPCs with the caller's client (rules re-checked in the database).
 * Days: 0 = Monday … 6 = Sunday. Periods: morning, afternoon, night, late.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import {
  COMPETITIVE_GOALS,
  TEAM_LANGUAGES,
  TEAM_REGIONS,
  teamErrorCode,
} from "@/lib/team/teamCore";
import type { TeamResult } from "@/lib/team/teamCore.functions";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export const FINDER_ROLES = [
  "igl",
  "awp",
  "entry",
  "support",
  "lurker",
  "anchor",
  "rifle",
  "coach",
] as const;
export type FinderRole = (typeof FINDER_ROLES)[number];
export const PERIODS = ["morning", "afternoon", "night", "late"] as const;
export const LFT_STATUSES = ["looking", "open_to_offers", "unavailable", "tryout"] as const;
export const CS2_MAPS = [
  "ancient",
  "anubis",
  "dust2",
  "inferno",
  "mirage",
  "nuke",
  "overpass",
  "train",
  "vertigo",
] as const;

const days = z.array(z.number().int().min(0).max(6)).max(7);
const periods = z.array(z.enum(PERIODS)).max(4);
const maps = z.array(z.enum(CS2_MAPS)).max(10);
const languages = z.array(z.enum(TEAM_LANGUAGES)).max(5);

export const lftSchema = z
  .object({
    status: z.enum(LFT_STATUSES),
    title: z.string().trim().max(80),
    bio: z.string().trim().max(1000),
    primaryRole: z.enum(FINDER_ROLES).nullable(),
    secondaryRoles: z.array(z.enum(FINDER_ROLES)).max(4),
    maps,
    languages,
    region: z.enum(TEAM_REGIONS).nullable(),
    country: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullable(),
    days,
    periods,
    goal: z.enum(COMPETITIVE_GOALS).nullable(),
    experience: z.string().trim().max(500),
    wantsStarter: z.boolean(),
    wantsSubstitute: z.boolean(),
  })
  .strict();
export type LftProfile = z.infer<typeof lftSchema>;

export const listingSchema = z
  .object({
    roles: z.array(z.enum(FINDER_ROLES)).max(9),
    starterSlots: z.number().int().min(0).max(5),
    substituteSlots: z.number().int().min(0).max(2),
    coachSlot: z.boolean(),
    scoreMin: z.number().int().min(0).max(100).nullable(),
    scoreMax: z.number().int().min(0).max(100).nullable(),
    languages,
    maps,
    days,
    periods,
    requirements: z.string().trim().max(1000),
    instructions: z.string().trim().max(1000),
  })
  .strict();
export type Listing = z.infer<typeof listingSchema>;

export const applicationSchema = z
  .object({
    slug: z.string().max(48),
    role: z.enum(FINDER_ROLES),
    message: z.string().trim().min(10).max(2000),
    experience: z.string().trim().max(1000),
    days,
    periods,
    maps,
    goals: z.string().trim().max(500),
    extra: z.string().trim().max(1000),
  })
  .strict();

function lftFromRow(r: Record<string, unknown> | null): LftProfile | null {
  if (!r) return null;
  return {
    status: r["status"] as LftProfile["status"],
    title: (r["title"] as string) ?? "",
    bio: (r["bio"] as string) ?? "",
    primaryRole: (r["primary_role"] as FinderRole | null) ?? null,
    secondaryRoles: (r["secondary_roles"] as FinderRole[]) ?? [],
    maps: (r["maps"] as LftProfile["maps"]) ?? [],
    languages: (r["languages"] as LftProfile["languages"]) ?? [],
    region: (r["region"] as LftProfile["region"]) ?? null,
    country: (r["country"] as string | null) ?? null,
    days: (r["days"] as number[]) ?? [],
    periods: (r["periods"] as LftProfile["periods"]) ?? [],
    goal: (r["goal"] as LftProfile["goal"]) ?? null,
    experience: (r["experience"] as string) ?? "",
    wantsStarter: r["wants_starter"] !== false,
    wantsSubstitute: r["wants_substitute"] === true,
  };
}

function listingFromRow(r: Record<string, unknown> | null): Listing | null {
  if (!r) return null;
  return {
    roles: (r["roles"] as FinderRole[]) ?? [],
    starterSlots: Number(r["starter_slots"] ?? 0),
    substituteSlots: Number(r["substitute_slots"] ?? 0),
    coachSlot: r["coach_slot"] === true,
    scoreMin: (r["score_min"] as number | null) ?? null,
    scoreMax: (r["score_max"] as number | null) ?? null,
    languages: (r["languages"] as Listing["languages"]) ?? [],
    maps: (r["maps"] as Listing["maps"]) ?? [],
    days: (r["days"] as number[]) ?? [],
    periods: (r["periods"] as Listing["periods"]) ?? [],
    requirements: (r["requirements"] as string) ?? "",
    instructions: (r["instructions"] as string) ?? "",
  };
}

export async function notifyTeamUsers(
  userIds: string[],
  type: string,
  path: string,
  params: Record<string, string>,
  key: string,
) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await Promise.all(
      [...new Set(userIds)].map((uid) =>
        (supabaseAdmin as Db).rpc("notification_ingest", {
          p_user_id: uid,
          p_events: [
            {
              type,
              version: 1,
              category: "operational",
              occurred_at: new Date().toISOString(),
              source: "team",
              source_ref: key.slice(0, 80),
              payload: {},
              idempotency_key: `${type}:${key}:${uid}`.slice(0, 160),
              link: path,
              params,
            },
          ],
        }),
      ),
    );
  } catch {
    /* best effort */
  }
}

// ───────────────────────────────────────────── LFT ─────────────────────────────────────────────

export const getMyLft = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<{ lft: LftProfile | null; publicProfile: boolean }> => {
    const db = context.supabase as Db;
    const [{ data: lft }, { data: profile }] = await Promise.all([
      db.from("team_player_preferences").select("*").eq("user_id", context.userId).maybeSingle(),
      db
        .from("player_profiles")
        .select("public_profile")
        .eq("user_id", context.userId)
        .maybeSingle(),
    ]);
    return { lft: lftFromRow(lft), publicProfile: profile?.public_profile === true };
  });

export const saveMyLft = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => lftSchema.parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<null>> => {
    const { error } = await (context.supabase as Db).rpc("upsert_my_lft_profile", {
      _p: {
        status: data.status,
        title: data.title,
        bio: data.bio,
        primary_role: data.primaryRole ?? "",
        secondary_roles: data.secondaryRoles,
        maps: data.maps,
        languages: data.languages,
        region: data.region ?? "",
        country: data.country ?? "",
        days: data.days,
        periods: data.periods,
        goal: data.goal ?? "",
        experience: data.experience,
        wants_starter: data.wantsStarter,
        wants_substitute: data.wantsSubstitute,
      },
    });
    return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: null };
  });

// ───────────────────────────────────────────── recruitment (team side) ──────────────────────────

export const getTeamRecruitment = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ teamId: z.string().uuid() }).strict().parse(input))
  .handler(
    async ({
      context,
      data,
    }): Promise<
      TeamResult<{
        recruiting: boolean;
        blocked: boolean;
        listing: Listing | null;
        canEdit: boolean;
        canManage: boolean;
      }>
    > => {
      const db = context.supabase as Db;
      const [{ data: team }, { data: listing }, { data: canEdit }, { data: canManage }] =
        await Promise.all([
          db
            .from("teams")
            .select("recruiting, recruiting_blocked")
            .eq("id", data.teamId)
            .maybeSingle(),
          db.from("team_recruitment_listings").select("*").eq("team_id", data.teamId).maybeSingle(),
          db.rpc("team_can", { _team_id: data.teamId, _permission: "publish_listing" }),
          db.rpc("team_can", { _team_id: data.teamId, _permission: "manage_applications" }),
        ]);
      if (!team) return { ok: false, error: "TEAM_FORBIDDEN" };
      return {
        ok: true,
        data: {
          recruiting: team.recruiting === true,
          blocked: team.recruiting_blocked === true,
          listing: listingFromRow(listing),
          canEdit: canEdit === true,
          canManage: canManage === true,
        },
      };
    },
  );

export const saveTeamRecruitment = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({ teamId: z.string().uuid(), recruiting: z.boolean(), listing: listingSchema })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<null>> => {
    const l = data.listing;
    const { error } = await (context.supabase as Db).rpc("set_team_recruitment", {
      _team_id: data.teamId,
      _recruiting: data.recruiting,
      _l: {
        roles: l.roles,
        starter_slots: l.starterSlots,
        substitute_slots: l.substituteSlots,
        coach_slot: l.coachSlot,
        score_min: l.scoreMin,
        score_max: l.scoreMax,
        languages: l.languages,
        maps: l.maps,
        days: l.days,
        periods: l.periods,
        requirements: l.requirements,
        instructions: l.instructions,
      },
    });
    return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: null };
  });

// ───────────────────────────────────────────── directory ───────────────────────────────────────

export interface FinderTeam {
  slug: string;
  name: string;
  tag: string | null;
  logoUrl: string | null;
  /** UX 1.1: the team's own banner (signed 10 min); without one the card shows the slug's map art. */
  bannerUrl?: string | null;
  region: string | null;
  country: string | null;
  languages: string[];
  teamType: string | null;
  description: string;
  starters: number;
  substitutes: number;
  hasCoach: boolean;
  recruiting: boolean;
  listing: Listing | null;
  /** The caller already has an open application to this team. */
  applied: boolean;
}

export const finderFiltersSchema = z
  .object({
    region: z.enum(TEAM_REGIONS).nullable().default(null),
    language: z.enum(TEAM_LANGUAGES).nullable().default(null),
    role: z.enum(FINDER_ROLES).nullable().default(null),
    teamType: z.enum(COMPETITIVE_GOALS).nullable().default(null),
    recruitingOnly: z.boolean().default(false),
    withCoach: z.enum(["any", "yes", "no"]).default("any"),
    vacancy: z.enum(["any", "starter", "substitute", "coach"]).default("any"),
    day: z.number().int().min(0).max(6).nullable().default(null),
    period: z.enum(PERIODS).nullable().default(null),
    map: z.enum(CS2_MAPS).nullable().default(null),
    country: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullable()
      .default(null),
    score: z.number().int().min(0).max(100).nullable().default(null),
  })
  .strict();
export type FinderFilters = z.infer<typeof finderFiltersSchema>;

export function matchesFilters(team: FinderTeam, f: FinderFilters): boolean {
  const l = team.listing;
  const open = team.recruiting && l !== null;
  if (f.recruitingOnly && !open) return false;
  if (f.region && team.region !== f.region) return false;
  if (f.country && team.country !== f.country) return false;
  if (
    f.language &&
    !team.languages.includes(f.language) &&
    !(l?.languages ?? []).includes(f.language)
  )
    return false;
  if (f.teamType && team.teamType !== f.teamType) return false;
  if (f.withCoach === "yes" && !team.hasCoach) return false;
  if (f.withCoach === "no" && team.hasCoach) return false;
  // listing-based filters only apply to open listings (a full team has no openings)
  if (f.role && !(open && l!.roles.includes(f.role))) return false;
  if (f.vacancy === "starter" && !(open && l!.starterSlots > 0)) return false;
  if (f.vacancy === "substitute" && !(open && l!.substituteSlots > 0)) return false;
  if (f.vacancy === "coach" && !(open && l!.coachSlot)) return false;
  if (f.day !== null && !(open && l!.days.includes(f.day))) return false;
  if (f.period && !(open && l!.periods.includes(f.period))) return false;
  if (f.map && !(open && l!.maps.includes(f.map))) return false;
  if (f.score !== null && open) {
    if (l!.scoreMin !== null && f.score < l!.scoreMin) return false;
    if (l!.scoreMax !== null && f.score > l!.scoreMax) return false;
  }
  return true;
}

export const listFinderTeams = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => finderFiltersSchema.parse(input ?? {}))
  .handler(async ({ context, data }): Promise<FinderTeam[]> => {
    // Missão 3 (F13): the Team Finder is for players without a team. A member of a team gets
    // nothing here (the page redirects to the team dashboard; apply/create RPCs refuse too).
    const { data: myTeam } = await (context.supabase as Db).rpc("my_active_team");
    if (myTeam) return [];
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as Db;
    const { data: teams } = await admin
      .from("teams")
      .select(
        "id, slug, name, tag, logo_path, banner_path, region, country, languages, team_type, description, recruiting, recruiting_blocked",
      )
      .eq("status", "active")
      .eq("is_public", true)
      .eq("publish_blocked", false)
      .order("last_activity_at", { ascending: false })
      .limit(200);
    const rows = (teams ?? []) as Array<Record<string, unknown>>;
    if (!rows.length) return [];
    const ids = rows.map((t) => t["id"] as string);
    const [{ data: members }, { data: listings }, { data: mine }] = await Promise.all([
      admin
        .from("team_members")
        .select("team_id, roster_type, admin_role, is_coach")
        .in("team_id", ids)
        .is("left_at", null),
      admin.from("team_recruitment_listings").select("*").in("team_id", ids),
      admin
        .from("team_applications")
        .select("team_id")
        .eq("applicant_user_id", context.userId)
        .in("status", ["sent", "viewed", "in_review", "tryout_invited"]),
    ]);
    const byTeam = new Map<string, Array<Record<string, unknown>>>();
    for (const m of (members ?? []) as Array<Record<string, unknown>>) {
      const k = m["team_id"] as string;
      byTeam.set(k, [...(byTeam.get(k) ?? []), m]);
    }
    const listingBy = new Map(
      ((listings ?? []) as Array<Record<string, unknown>>).map((l) => [l["team_id"] as string, l]),
    );
    const applied = new Set(((mine ?? []) as Array<{ team_id: string }>).map((a) => a.team_id));
    const out: FinderTeam[] = await Promise.all(
      rows.map(async (t) => {
        const ms = byTeam.get(t["id"] as string) ?? [];
        const starters = ms.filter((m) => m["roster_type"] === "starter").length;
        const media = async (path: unknown) =>
          typeof path === "string" && path
            ? ((
                await (
                  await import("@/lib/storage/storageCompat.server")
                ).compatSignedUrl(admin, "team-media", path, 600)
              ).data?.signedUrl ?? null)
            : null;
        const [logo, banner] = await Promise.all([media(t["logo_path"]), media(t["banner_path"])]);
        return {
          slug: t["slug"] as string,
          name: t["name"] as string,
          tag: (t["tag"] as string | null) ?? null,
          logoUrl: logo,
          bannerUrl: banner,
          region: (t["region"] as string | null) ?? null,
          country: (t["country"] as string | null) ?? null,
          languages: (t["languages"] as string[]) ?? [],
          teamType: (t["team_type"] as string | null) ?? null,
          description: ((t["description"] as string) ?? "").slice(0, 280),
          starters,
          substitutes: ms.filter((m) => m["roster_type"] === "substitute").length,
          hasCoach: ms.some((m) => m["admin_role"] === "coach" || m["is_coach"] === true),
          // a full starting five never shows as recruiting starters (plan §6.2)
          recruiting: t["recruiting"] === true && t["recruiting_blocked"] !== true,
          listing: listingFromRow(listingBy.get(t["id"] as string) ?? null),
          applied: applied.has(t["id"] as string),
        };
      }),
    );
    return out
      .filter((t) => matchesFilters(t, data))
      .sort((a, b) => Number(b.recruiting) - Number(a.recruiting));
  });

// ───────────────────────────────────────────── applications ────────────────────────────────────

export const applyToTeam = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => applicationSchema.parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<{ id: string }>> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as Db;
    const { data: team } = await admin
      .from("teams")
      .select("id, name")
      .eq("slug", data.slug.toLowerCase())
      .maybeSingle();
    if (!team) return { ok: false, error: "TEAM_NOT_RECRUITING" };
    const { data: id, error } = await (context.supabase as Db).rpc("apply_to_team", {
      _team_id: team.id,
      _a: {
        role: data.role,
        message: data.message,
        experience: data.experience,
        days: data.days,
        periods: data.periods,
        maps: data.maps,
        goals: data.goals,
        extra: data.extra,
      },
    });
    if (error) return { ok: false, error: teamErrorCode(error) };
    const { data: managers } = await admin
      .from("team_members")
      .select("user_id, admin_role, permissions")
      .eq("team_id", team.id)
      .is("left_at", null);
    const targets = (
      (managers ?? []) as Array<{
        user_id: string;
        admin_role: string;
        permissions: Record<string, boolean>;
      }>
    )
      .filter((m) => m.admin_role === "owner" || m.permissions?.["manage_applications"] === true)
      .map((m) => m.user_id);
    await notifyTeamUsers(
      targets,
      "team_application_received",
      "/team/recruit",
      { team: team.name, reason: "" },
      String(id),
    );
    return { ok: true, data: { id: id as string } };
  });

export interface MyApplication {
  id: string;
  teamName: string;
  teamSlug: string;
  /** UX 1.1: the team logo (signed 10 min); the card shows the GamePro symbol without one. */
  teamLogoUrl?: string | null;
  role: FinderRole;
  status: string;
  note: string | null;
  createdAt: string;
  expiresAt: string;
}

export const listMyApplications = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<MyApplication[]> => {
    const db = context.supabase as Db;
    const { data: apps } = await db
      .from("team_applications")
      .select("id, team_id, role, status, decision_note, created_at, expires_at")
      .eq("applicant_user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (!apps?.length) return [];
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: teams } = await (supabaseAdmin as Db)
      .from("teams")
      .select("id, name, slug, logo_path")
      .in(
        "id",
        apps.map((a: Record<string, unknown>) => a["team_id"]),
      );
    const t = new Map(
      (
        (teams ?? []) as Array<{ id: string; name: string; slug: string; logo_path: string | null }>
      ).map((x) => [x.id, x]),
    );
    const logos = new Map<string, string>();
    await Promise.all(
      [...t.values()].map(async (x) => {
        if (!x.logo_path) return;
        const { compatSignedUrl } = await import("@/lib/storage/storageCompat.server");
        const signed = await compatSignedUrl(
          supabaseAdmin as Db,
          "team-media",
          x.logo_path,
          600,
        ).catch(() => null);
        const url = signed?.data?.signedUrl;
        if (url) logos.set(x.id, url);
      }),
    );
    const now = Date.now();
    return apps.map((a: Record<string, unknown>) => ({
      id: a["id"] as string,
      teamName: t.get(a["team_id"] as string)?.name ?? "—",
      teamSlug: t.get(a["team_id"] as string)?.slug ?? "",
      teamLogoUrl: logos.get(a["team_id"] as string) ?? null,
      role: a["role"] as FinderRole,
      status:
        ["sent", "viewed", "in_review"].includes(a["status"] as string) &&
        Date.parse(a["expires_at"] as string) <= now
          ? "expired"
          : (a["status"] as string),
      note: (a["decision_note"] as string | null) ?? null,
      createdAt: a["created_at"] as string,
      expiresAt: a["expires_at"] as string,
    }));
  });

export const cancelApplication = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z.object({ applicationId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<null>> => {
    const { error } = await (context.supabase as Db).rpc("cancel_team_application", {
      _application_id: data.applicationId,
    });
    return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: null };
  });

export interface TeamApplicationRow {
  id: string;
  /** UX 1.1: nick (canonical) and photo always shown to the team (playerIdentity.server.ts). */
  applicant: { nickname: string | null; publicId: string | null; avatarUrl: string | null };
  role: FinderRole;
  message: string;
  experience: string;
  days: number[];
  periods: string[];
  maps: string[];
  goals: string;
  extra: string;
  status: string;
  createdAt: string;
}

export const listTeamApplications = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ teamId: z.string().uuid() }).strict().parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<TeamApplicationRow[]>> => {
    const db = context.supabase as Db;
    const { data: can } = await db.rpc("team_can", {
      _team_id: data.teamId,
      _permission: "manage_applications",
    });
    if (can !== true) return { ok: false, error: "TEAM_FORBIDDEN" };
    const { data: apps } = await db
      .from("team_applications")
      .select(
        "id, applicant_user_id, role, message, experience, days, periods, maps, goals, extra, status, created_at",
      )
      .eq("team_id", data.teamId)
      .order("created_at", { ascending: false })
      .limit(100);
    const rows = (apps ?? []) as Array<Record<string, unknown>>;
    const ids = rows.map((a) => a["applicant_user_id"] as string);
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
      data: rows.map((a) => {
        const pr = p.get(a["applicant_user_id"] as string);
        return {
          id: a["id"] as string,
          applicant: {
            nickname:
              identity.get(a["applicant_user_id"] as string)?.nickname ||
              ((pr?.["nickname"] as string | null) ?? null),
            avatarUrl: identity.get(a["applicant_user_id"] as string)?.avatarUrl ?? null,
            publicId: pr?.["public_profile"]
              ? ((pr?.["public_id"] as string | null) ?? null)
              : null,
          },
          role: a["role"] as FinderRole,
          message: a["message"] as string,
          experience: (a["experience"] as string) ?? "",
          days: (a["days"] as number[]) ?? [],
          periods: (a["periods"] as string[]) ?? [],
          maps: (a["maps"] as string[]) ?? [],
          goals: (a["goals"] as string) ?? "",
          extra: (a["extra"] as string) ?? "",
          status: a["status"] as string,
          createdAt: a["created_at"] as string,
        };
      }),
    };
  });

export const decideApplication = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        applicationId: z.string().uuid(),
        status: z.enum(["viewed", "in_review", "tryout_invited", "rejected", "accepted"]),
        note: z.string().trim().max(500).nullable(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<{ status: string }>> => {
    const { data: row, error } = await (context.supabase as Db).rpc("decide_team_application", {
      _application_id: data.applicationId,
      _status: data.status,
      _note: data.note,
    });
    if (error) return { ok: false, error: teamErrorCode(error) };
    const a = (Array.isArray(row) ? row[0] : row) as Record<string, unknown>;
    if (data.status !== "viewed") {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: team } = await (supabaseAdmin as Db)
        .from("teams")
        .select("name")
        .eq("id", a["team_id"])
        .maybeSingle();
      await notifyTeamUsers(
        [a["applicant_user_id"] as string],
        data.status === "accepted" ? "team_application_accepted" : "team_application_update",
        data.status === "accepted" ? "/team/invites" : "/teams",
        { team: (team?.name as string) ?? "", reason: data.note ?? "" },
        `${data.applicationId}:${data.status}`,
      );
    }
    return { ok: true, data: { status: a["status"] as string } };
  });
