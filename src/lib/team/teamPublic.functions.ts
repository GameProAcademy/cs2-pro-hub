/**
 * CS2 PRO TIMES — T4 public team profile (`/t/$slug`) and public comparison (`/teams/compare`).
 *
 * WHITELIST ONLY (governance §4): the reader uses the service role server-side and returns field
 * by field what may be public. A team that is not published, suspended, archived or blocked by the
 * admin answers exactly like a slug that does not exist (no enumeration). Members appear by nick
 * only when their individual public profile is on AND they allow the association; otherwise as
 * "Jogador" with their sport roles. No e-mail, SteamID or internal id of any member is returned.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import { teamErrorCode, type SportRole } from "@/lib/team/teamCore";
import type { TeamResult } from "@/lib/team/teamCore.functions";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/;
const SIGNED_URL_SECONDS = 600;

export interface PublicTeamMember {
  /** Nick only when the member's own public profile is on and he allows the association. */
  nickname: string | null;
  publicId: string | null;
  adminRole: "owner" | "coach" | "player";
  rosterType: "starter" | "substitute" | "staff";
  isCoach: boolean;
  sportRoles: SportRole[];
}

export interface PublicTeam {
  slug: string;
  name: string;
  tag: string | null;
  description: string;
  history: string;
  goals: string;
  region: string | null;
  country: string | null;
  languages: string[];
  teamType: string | null;
  coachMode: "none" | "dedicated" | "player";
  logoUrl: string | null;
  bannerUrl: string | null;
  contact: Record<string, string>;
  recruiting: boolean;
  members: PublicTeamMember[];
  /** cs2.team-analytics.v1 arrives in T8; until then the state is explicit, never invented. */
  stats: { state: "UNAVAILABLE" };
}

export type PublicTeamResult = { state: "OK"; team: PublicTeam } | { state: "NOT_FOUND" };

async function signed(db: Db, path: string | null): Promise<string | null> {
  if (!path) return null;
  const { compatSignedUrl } = await import("@/lib/storage/storageCompat.server");
  const { data } = await compatSignedUrl(db, "team-media", path, SIGNED_URL_SECONDS);
  return (data?.signedUrl as string | undefined) ?? null;
}

async function loadPublicTeam(db: Db, slug: string): Promise<PublicTeam | null> {
  const { data: t } = await db
    .from("teams")
    .select(
      "id, slug, name, tag, description, history, goals, region, country, languages, team_type, coach_mode, logo_path, banner_path, contact, recruiting, recruiting_blocked, is_public, publish_blocked, status",
    )
    .eq("slug", slug)
    .maybeSingle();
  if (!t || t.status !== "active" || !t.is_public || t.publish_blocked) return null;
  const { data: members } = await db
    .from("team_members")
    .select("user_id, admin_role, roster_type, is_coach, sport_roles, slot, show_publicly")
    .eq("team_id", t.id)
    .is("left_at", null)
    .order("slot", { ascending: true, nullsFirst: false });
  const rows = (members ?? []) as Array<Record<string, unknown>>;
  const userIds = rows.map((m) => m["user_id"] as string);
  const { data: profiles } = userIds.length
    ? await db
        .from("player_profiles")
        .select("user_id, nickname, public_id, public_profile")
        .in("user_id", userIds)
    : { data: [] };
  const byUser = new Map(
    ((profiles ?? []) as Array<Record<string, unknown>>).map((p) => [p["user_id"] as string, p]),
  );
  const [logoUrl, bannerUrl] = await Promise.all([
    signed(db, t.logo_path),
    signed(db, t.banner_path),
  ]);
  return {
    slug: t.slug,
    name: t.name,
    tag: t.tag ?? null,
    description: t.description ?? "",
    history: t.history ?? "",
    goals: t.goals ?? "",
    region: t.region ?? null,
    country: t.country ?? null,
    languages: t.languages ?? [],
    teamType: t.team_type ?? null,
    coachMode: t.coach_mode,
    logoUrl,
    bannerUrl,
    contact: (t.contact as Record<string, string>) ?? {},
    recruiting: Boolean(t.recruiting) && !t.recruiting_blocked,
    members: rows.map((m) => {
      const p = byUser.get(m["user_id"] as string);
      const visible = Boolean(p?.["public_profile"]) && m["show_publicly"] !== false;
      return {
        nickname: visible ? ((p?.["nickname"] as string | null) ?? null) : null,
        publicId: visible ? ((p?.["public_id"] as string | null) ?? null) : null,
        adminRole: m["admin_role"] as PublicTeamMember["adminRole"],
        rosterType: m["roster_type"] as PublicTeamMember["rosterType"],
        isCoach: Boolean(m["is_coach"]),
        sportRoles: (m["sport_roles"] as SportRole[]) ?? [],
      };
    }),
    stats: { state: "UNAVAILABLE" },
  };
}

export const getPublicTeam = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) =>
    z
      .object({ slug: z.string().max(48) })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }): Promise<PublicTeamResult> => {
    const slug = data.slug.toLowerCase();
    if (!SLUG_RE.test(slug)) return { state: "NOT_FOUND" };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const team = await loadPublicTeam(supabaseAdmin as Db, slug);
    return team ? { state: "OK", team } : { state: "NOT_FOUND" };
  });

/** Public comparison: up to 4 published teams; unknown or private slugs are simply absent. */
export const getPublicTeamsCompare = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) =>
    z
      .object({ slugs: z.array(z.string().max(48)).min(1).max(4) })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }): Promise<PublicTeam[]> => {
    const slugs = [...new Set(data.slugs.map((s) => s.toLowerCase()))].filter((s) =>
      SLUG_RE.test(s),
    );
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const teams = await Promise.all(slugs.map((s) => loadPublicTeam(supabaseAdmin as Db, s)));
    return teams.filter((t): t is PublicTeam => t !== null);
  });

// ───────────────────────────────────────────── owner: publication & media ──────────────────────

export const setTeamPublication = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z.object({ teamId: z.string().uuid(), isPublic: z.boolean() }).strict().parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<null>> => {
    const { error } = await (context.supabase as Db).rpc("set_team_publication", {
      _team_id: data.teamId,
      _is_public: data.isPublic,
    });
    return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: null };
  });

export const MEDIA_LIMITS = { logo: 1_048_576, banner: 3_145_728 } as const;
const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as const;

/** Magic bytes: the declared type must match the file content. */
export function sniffImage(bytes: Uint8Array): keyof typeof EXT | null {
  if (
    bytes.length > 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  )
    return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return "image/jpeg";
  if (
    bytes.length > 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  )
    return "image/webp";
  return null;
}

export const uploadTeamMedia = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        teamId: z.string().uuid(),
        kind: z.enum(["logo", "banner"]),
        // base64, at most ~3 MB of image
        data: z.string().max(4_300_000),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<{ path: string }>> => {
    const db = context.supabase as Db;
    // owner check first (cheap read under RLS), the RPC re-checks
    const { data: role } = await db.rpc("team_member_role", { _team_id: data.teamId });
    if (role !== "owner") return { ok: false, error: "TEAM_FORBIDDEN" };
    let bytes: Uint8Array;
    try {
      bytes = Uint8Array.from(atob(data.data), (c) => c.charCodeAt(0));
    } catch {
      return { ok: false, error: "TEAM_BAD_MEDIA" };
    }
    const mime = sniffImage(bytes);
    if (!mime || bytes.length > MEDIA_LIMITS[data.kind])
      return { ok: false, error: "TEAM_BAD_MEDIA" };
    const path = `${data.teamId}/${data.kind}-${Date.now()}.${EXT[mime]}`;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { compatRemove, compatUploadImage } = await import("@/lib/storage/storageCompat.server");
    const { error: upErr } = await compatUploadImage(
      supabaseAdmin as Db,
      "team-media",
      path,
      bytes,
      {
        contentType: mime,
        upsert: false,
        maxBytes: MEDIA_LIMITS[data.kind],
      },
    );
    if (upErr) return { ok: false, error: "TEAM_UNKNOWN" };
    const { error } = await db.rpc("set_team_media", {
      _team_id: data.teamId,
      _logo_path: data.kind === "logo" ? path : null,
      _banner_path: data.kind === "banner" ? path : null,
    });
    if (error) {
      await compatRemove(supabaseAdmin as Db, "team-media", [path]);
      return { ok: false, error: teamErrorCode(error) };
    }
    return { ok: true, data: { path } };
  });

/**
 * The owner removes the team banner (or logo). The RPC re-checks ownership, clears the path and
 * returns the old one; only then is the file deleted from the private bucket. Without a banner the
 * dashboard and the public profile show the team's automatic CS2 map artwork.
 */
export const removeTeamMedia = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({ teamId: z.string().uuid(), kind: z.enum(["logo", "banner"]) })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<{ removed: boolean }>> => {
    const db = context.supabase as Db;
    const { data: old, error } = await db.rpc("clear_team_media", {
      _team_id: data.teamId,
      _kind: data.kind,
    });
    if (error) return { ok: false, error: teamErrorCode(error) };
    if (typeof old === "string" && old.startsWith(`${data.teamId}/${data.kind}-`)) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      // best effort: a leftover file is private and unreferenced
      const { compatRemove } = await import("@/lib/storage/storageCompat.server");
      await compatRemove(supabaseAdmin as Db, "team-media", [old]).catch(() => null);
    }
    return { ok: true, data: { removed: typeof old === "string" } };
  });
