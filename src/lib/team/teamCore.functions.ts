/**
 * CS2 PRO TIMES — T1 server functions: activation request, team creation and the admin master
 * decisions. Every database write is an RPC executed with the CALLER's own client (the RPC checks
 * auth.uid(), role and state); the service role is used only server-side to fan out notices.
 */
import { ownAvatarPath } from "@/lib/security/avatarPath";
import type { TeamNavPerms } from "@/lib/team/teamNav";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { assertCountryInRegion } from "@/lib/team/teamRegions";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import {
  activationRequestSchema,
  createTeamSchema,
  decisionSchema,
  teamErrorCode,
  teamStateActionSchema,
  type RequestStatus,
  type SportRole,
  type TeamErrorCode,
  type TeamStatus,
} from "@/lib/team/teamCore";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type TeamResult<T> = { ok: true; data: T } | { ok: false; error: TeamErrorCode };

export interface ActivationRequestView {
  id: string;
  teamName: string;
  teamTag: string | null;
  description: string;
  region: string | null;
  country: string | null;
  languages: string[];
  competitiveGoal: string | null;
  status: RequestStatus;
  decisionReason: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface MyTeamSummary {
  id: string;
  slug: string;
  name: string;
  tag: string | null;
  status: TeamStatus;
  myRole: "owner" | "coach" | "player";
  /** PX 2.0: signed URL of the official logo (short-lived), null when the team has none. */
  logoUrl: string | null;
  /** The caller's own permissions (owner has all). Display only: every RPC re-checks them. */
  perms: TeamNavPerms;
}

export interface MyTeamState {
  team: MyTeamSummary | null;
  request: ActivationRequestView | null;
  hasPlayerProfile: boolean;
}

function navPerms(role: string, isCoach: boolean, p: Record<string, unknown>): TeamNavPerms {
  const owner = role === "owner";
  const has = (k: string) => owner || p[k] === true;
  return {
    staff: owner || role === "coach" || isCoach,
    invite: has("invite"),
    manageApplications: has("manage_applications"),
    publishListing: has("publish_listing"),
    editBoard: has("edit_board"),
  };
}

function requestView(r: Record<string, unknown>): ActivationRequestView {
  return {
    id: r["id"] as string,
    teamName: r["team_name"] as string,
    teamTag: (r["team_tag"] as string | null) ?? null,
    description: (r["description"] as string) ?? "",
    region: (r["region"] as string | null) ?? null,
    country: (r["country"] as string | null) ?? null,
    languages: (r["languages"] as string[]) ?? [],
    competitiveGoal: (r["competitive_goal"] as string | null) ?? null,
    status: r["status"] as RequestStatus,
    decisionReason: (r["decision_reason"] as string | null) ?? null,
    createdAt: r["created_at"] as string,
    decidedAt: (r["decided_at"] as string | null) ?? null,
  };
}

const REQUEST_COLUMNS =
  "id, team_name, team_tag, description, region, country, languages, competitive_goal, status, decision_reason, created_at, decided_at";

export const getMyTeamState = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<MyTeamState> => {
    const db = context.supabase as Db;
    const [member, request, profile] = await Promise.all([
      db
        .from("team_members")
        .select(
          "admin_role, is_coach, permissions, team:teams(id, slug, name, tag, status, logo_path)",
        )
        .eq("user_id", context.userId)
        .is("left_at", null)
        .maybeSingle(),
      db
        .from("team_feature_requests")
        .select(REQUEST_COLUMNS)
        .eq("user_id", context.userId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      db.from("player_profiles").select("id").eq("user_id", context.userId).maybeSingle(),
    ]);
    const t = member.data?.team as Record<string, unknown> | null | undefined;
    // PX 2.0: the sidebar team card shows the official logo (own team only, signed like the
    // team pages do); a missing or unsignable logo falls back to the team initials.
    const logoPath = (t?.["logo_path"] as string | null | undefined) ?? null;
    const logoUrl = logoPath
      ? ((await teamMedia([], logoPath).catch(() => null))?.logo ?? null)
      : null;
    return {
      team: t
        ? {
            id: t["id"] as string,
            slug: t["slug"] as string,
            name: t["name"] as string,
            tag: (t["tag"] as string | null) ?? null,
            status: t["status"] as TeamStatus,
            myRole: member.data.admin_role,
            logoUrl,
            perms: navPerms(
              member.data.admin_role as string,
              member.data.is_coach === true,
              (member.data.permissions as Record<string, unknown> | null) ?? {},
            ),
          }
        : null,
      request: request.data ? requestView(request.data) : null,
      hasPlayerProfile: Boolean(profile.data),
    };
  });

export const requestTeamActivation = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => assertCountryInRegion(activationRequestSchema.parse(input)))
  .handler(async ({ context, data }): Promise<TeamResult<{ id: string }>> => {
    const { data: id, error } = await (context.supabase as Db).rpc("request_team_activation", {
      _team_name: data.teamName,
      _team_tag: data.teamTag,
      _description: data.description,
      _region: data.region,
      _country: data.country,
      _languages: data.languages,
      _competitive_goal: data.competitiveGoal,
    });
    if (error) return { ok: false, error: teamErrorCode(error) };
    // confirmation to the requester (e-mail + in-app) and an in-app notice to the admin masters
    const { notifyTeamEvent, notifyAdminMasters } = await import("@/lib/team/teamNotify.server");
    await notifyTeamEvent({
      event: "request_received",
      userIds: [context.userId],
      teamName: data.teamName,
      reason: null,
      path: "/team/activate",
      eventKey: id as string,
    });
    await notifyAdminMasters({
      type: "team_request_pending_admin",
      path: "/admin",
      teamName: data.teamName,
      eventKey: id as string,
      exceptUserId: context.userId,
    });
    // Missão 3 (F3): e-mail to the configured admin recipient, once per request.
    const { sendAdminAlert } = await import("@/lib/admin/adminAlerts.server");
    await sendAdminAlert({
      kind: "team_request",
      dedupeKey: id as string,
      detail: `${data.teamName}${data.teamTag ? ` [${data.teamTag}]` : ""}`,
      path: "/admin/teams",
    });
    return { ok: true, data: { id: id as string } };
  });

export const updateTeamActivationRequest = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    assertCountryInRegion(
      activationRequestSchema.extend({ requestId: z.string().uuid() }).strict().parse(input),
    ),
  )
  .handler(async ({ context, data }): Promise<TeamResult<null>> => {
    const { error } = await (context.supabase as Db).rpc("update_team_activation_request", {
      _request_id: data.requestId,
      _team_name: data.teamName,
      _team_tag: data.teamTag,
      _description: data.description,
      _region: data.region,
      _country: data.country,
      _languages: data.languages,
      _competitive_goal: data.competitiveGoal,
    });
    if (error) return { ok: false, error: teamErrorCode(error) };
    // Missão 3 (F3): one alert per resubmission (the request's updated_at makes the key).
    const { data: req } = await (context.supabase as Db)
      .from("team_feature_requests")
      .select("updated_at, status")
      .eq("id", data.requestId)
      .maybeSingle();
    if (req?.status === "pending") {
      const { sendAdminAlert } = await import("@/lib/admin/adminAlerts.server");
      await sendAdminAlert({
        kind: "team_request_updated",
        dedupeKey: `${data.requestId}:${req.updated_at}`,
        detail: `${data.teamName}${data.teamTag ? ` [${data.teamTag}]` : ""}`,
        path: "/admin/teams",
      });
    }
    return { ok: true, data: null };
  });

export const cancelTeamActivationRequest = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z.object({ requestId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<null>> => {
    const { error } = await (context.supabase as Db).rpc("cancel_team_activation_request", {
      _request_id: data.requestId,
    });
    return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: null };
  });

export const createTeamFromRequest = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => createTeamSchema.parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<{ id: string; slug: string }>> => {
    const { data: team, error } = await (context.supabase as Db).rpc("create_team_from_request", {
      _request_id: data.requestId,
      _name: data.name,
      _tag: data.tag,
      _coach_mode: data.coachMode,
      _sport_roles: data.sportRoles as SportRole[],
      _consent_version: data.consentVersion,
    });
    if (error) return { ok: false, error: teamErrorCode(error) };
    const row = (Array.isArray(team) ? team[0] : team) as { id: string; slug: string };
    return { ok: true, data: { id: row.id, slug: row.slug } };
  });

// ───────────────────────────────────────────── admin master ─────────────────────────────────────

export interface AdminRequestRow extends ActivationRequestView {
  requester: { nickname: string | null; publicId: string | null };
}

export interface AdminTeamRow {
  id: string;
  slug: string;
  name: string;
  tag: string | null;
  status: TeamStatus;
  isPublic: boolean;
  recruiting: boolean;
  publishBlocked: boolean;
  recruitingBlocked: boolean;
  owner: { nickname: string | null; publicId: string | null };
  members: number;
  hasCoach: boolean;
  createdAt: string;
  lastActivityAt: string;
  suspendedReason: string | null;
  purgeAfter: string | null;
}

export interface AdminTeamEvent {
  action: string;
  actorKind: string;
  reason: string | null;
  at: string;
}

async function profilesByUser(
  db: Db,
  userIds: string[],
): Promise<Map<string, { nickname: string | null; publicId: string | null }>> {
  if (!userIds.length) return new Map();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await (supabaseAdmin as Db)
    .from("player_profiles")
    .select("user_id, nickname, public_id")
    .in("user_id", userIds);
  void db;
  return new Map(
    ((data ?? []) as Array<Record<string, string | null>>).map((r) => [
      r["user_id"] as string,
      { nickname: r["nickname"] ?? null, publicId: r["public_id"] ?? null },
    ]),
  );
}

/**
 * Missão 3 (F14): photos for the team dashboard, signed server-side for 10 minutes (members
 * cannot sign each other's avatar paths). Only URLs leave the server — no paths, no ids.
 * External URLs (e.g. a Steam/FACEIT avatar saved as http(s)) are passed through.
 */
async function teamMedia(
  userIds: string[],
  logoPath: string | null,
  bannerPath: string | null = null,
): Promise<{ logo: string | null; banner: string | null; avatars: Map<string, string> }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = supabaseAdmin as Db;
  const avatars = new Map<string, string>();
  const sign = async (bucket: string, path: string) =>
    /^https?:\/\//i.test(path)
      ? path
      : ((
          await (
            await import("@/lib/storage/storageCompat.server")
          ).compatSignedUrl(admin, bucket, path, 600)
        ).data?.signedUrl ?? null);
  const [{ data: rows }, logo, banner] = await Promise.all([
    userIds.length
      ? admin.from("profiles").select("id, avatar_url").in("id", userIds)
      : Promise.resolve({ data: [] }),
    logoPath ? sign("team-media", logoPath).catch(() => null) : Promise.resolve(null),
    bannerPath ? sign("team-media", bannerPath).catch(() => null) : Promise.resolve(null),
  ]);
  await Promise.all(
    ((rows ?? []) as Array<{ id: string; avatar_url: string | null }>).map(async (r) => {
      // Security Hardening 1.0: only the member's own avatar file is signed.
      if (!r.avatar_url || r.avatar_url !== ownAvatarPath(r.id)) return;
      const url = await sign("avatars", r.avatar_url).catch(() => null);
      if (url) avatars.set(r.id, url);
    }),
  );
  return { logo, banner, avatars };
}

async function assertAdminMaster(db: Db, userId: string): Promise<boolean> {
  const { data } = await db.rpc("is_admin_master", { _user_id: userId });
  return data === true;
}

export const adminListTeamRequests = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({ status: z.enum(["open", "all"]).default("open") })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ context, data }): Promise<TeamResult<AdminRequestRow[]>> => {
    const db = context.supabase as Db;
    if (!(await assertAdminMaster(db, context.userId)))
      return { ok: false, error: "TEAM_FORBIDDEN" };
    let q = db
      .from("team_feature_requests")
      .select(`${REQUEST_COLUMNS}, user_id`)
      .order("created_at", { ascending: false })
      .limit(200);
    if (data.status === "open") q = q.in("status", ["pending", "changes_requested"]);
    const { data: rows, error } = await q;
    if (error) return { ok: false, error: "TEAM_UNKNOWN" };
    const profiles = await profilesByUser(
      db,
      (rows ?? []).map((r: Record<string, unknown>) => r["user_id"] as string),
    );
    return {
      ok: true,
      data: (rows ?? []).map((r: Record<string, unknown>) => ({
        ...requestView(r),
        requester: profiles.get(r["user_id"] as string) ?? { nickname: null, publicId: null },
      })),
    };
  });

export const adminDecideTeamRequest = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => decisionSchema.parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<{ status: RequestStatus }>> => {
    const db = context.supabase as Db;
    const { data: row, error } = await db.rpc("admin_decide_team_request", {
      _request_id: data.requestId,
      _decision: data.decision,
      _reason: data.reason,
    });
    if (error) return { ok: false, error: teamErrorCode(error) };
    const r = (Array.isArray(row) ? row[0] : row) as Record<string, unknown>;
    const status = r["status"] as RequestStatus;
    const { notifyTeamEvent } = await import("@/lib/team/teamNotify.server");
    await notifyTeamEvent({
      event:
        status === "approved"
          ? "request_approved"
          : status === "rejected"
            ? "request_rejected"
            : "request_changes",
      userIds: [r["user_id"] as string],
      teamName: r["team_name"] as string,
      reason: (r["decision_reason"] as string | null) ?? null,
      path: "/team/activate",
      eventKey: `${r["id"] as string}:${r["decided_at"] as string}`,
    });
    return { ok: true, data: { status } };
  });

export const adminListTeams = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<TeamResult<AdminTeamRow[]>> => {
    const db = context.supabase as Db;
    if (!(await assertAdminMaster(db, context.userId)))
      return { ok: false, error: "TEAM_FORBIDDEN" };
    const { data: teams, error } = await db
      .from("teams")
      .select(
        "id, slug, name, tag, status, is_public, recruiting, publish_blocked, recruiting_blocked, owner_user_id, created_at, last_activity_at, suspended_reason, coach_mode, purge_after",
      )
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) return { ok: false, error: "TEAM_UNKNOWN" };
    const ids = (teams ?? []).map((t: Record<string, unknown>) => t["id"] as string);
    const { data: members } = ids.length
      ? await db
          .from("team_members")
          .select("team_id, admin_role, is_coach")
          .in("team_id", ids)
          .is("left_at", null)
      : { data: [] };
    const profiles = await profilesByUser(
      db,
      (teams ?? []).map((t: Record<string, unknown>) => t["owner_user_id"] as string),
    );
    return {
      ok: true,
      data: (teams ?? []).map((t: Record<string, unknown>) => {
        const own = ((members ?? []) as Array<Record<string, unknown>>).filter(
          (m) => m["team_id"] === t["id"],
        );
        return {
          id: t["id"] as string,
          slug: t["slug"] as string,
          name: t["name"] as string,
          tag: (t["tag"] as string | null) ?? null,
          status: t["status"] as TeamStatus,
          isPublic: Boolean(t["is_public"]),
          recruiting: Boolean(t["recruiting"]),
          publishBlocked: Boolean(t["publish_blocked"]),
          recruitingBlocked: Boolean(t["recruiting_blocked"]),
          owner: profiles.get(t["owner_user_id"] as string) ?? { nickname: null, publicId: null },
          members: own.length,
          hasCoach: own.some((m) => m["admin_role"] === "coach" || m["is_coach"] === true),
          createdAt: t["created_at"] as string,
          lastActivityAt: t["last_activity_at"] as string,
          suspendedReason: (t["suspended_reason"] as string | null) ?? null,
          purgeAfter: (t["purge_after"] as string | null) ?? null,
        };
      }),
    };
  });

export const adminTeamEvents = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({ teamId: z.string().uuid().optional(), requestId: z.string().uuid().optional() })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<AdminTeamEvent[]>> => {
    const db = context.supabase as Db;
    if (!(await assertAdminMaster(db, context.userId)))
      return { ok: false, error: "TEAM_FORBIDDEN" };
    let q = db
      .from("team_admin_events")
      .select("action, actor_kind, reason, at")
      .order("at", { ascending: false })
      .limit(100);
    if (data.teamId) q = q.eq("team_id", data.teamId);
    if (data.requestId) q = q.eq("request_id", data.requestId);
    const { data: rows, error } = await q;
    if (error) return { ok: false, error: "TEAM_UNKNOWN" };
    return {
      ok: true,
      data: (rows ?? []).map((r: Record<string, unknown>) => ({
        action: r["action"] as string,
        actorKind: r["actor_kind"] as string,
        reason: (r["reason"] as string | null) ?? null,
        at: r["at"] as string,
      })),
    };
  });

export const adminSetTeamState = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => teamStateActionSchema.parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<{ status: TeamStatus }>> => {
    const db = context.supabase as Db;
    const { data: row, error } = await db.rpc("admin_set_team_state", {
      _team_id: data.teamId,
      _action: data.action,
      _reason: data.reason,
    });
    if (error) return { ok: false, error: teamErrorCode(error) };
    const t = (Array.isArray(row) ? row[0] : row) as Record<string, unknown>;
    if (data.action === "suspend" || data.action === "reactivate") {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: members } = await (supabaseAdmin as Db)
        .from("team_members")
        .select("user_id")
        .eq("team_id", data.teamId)
        .is("left_at", null);
      const { notifyTeamEvent } = await import("@/lib/team/teamNotify.server");
      await notifyTeamEvent({
        event: data.action === "suspend" ? "team_suspended" : "team_reactivated",
        userIds: ((members ?? []) as Array<{ user_id: string }>).map((m) => m.user_id),
        teamName: t["name"] as string,
        reason: data.action === "suspend" ? data.reason : null,
        path: "/team",
        eventKey: `${data.teamId}:${data.action}:${t["updated_at"] as string}`,
      });
    }
    return { ok: true, data: { status: t["status"] as TeamStatus } };
  });

// ───────────────────────────────────────────── my team (members only) ──────────────────────────

export interface TeamMemberView {
  memberId: string;
  nickname: string | null;
  /** Missão 3 (F14): short-lived signed URL of the member's own profile photo (never the storage location). */
  avatarUrl: string | null;
  isMe: boolean;
  adminRole: "owner" | "coach" | "player";
  rosterType: "starter" | "substitute" | "staff";
  isCoach: boolean;
  sportRoles: SportRole[];
  slot: number | null;
  joinedAt: string;
  /** Delegated permissions (only meaningful to the owner's settings). */
  permissions: Record<string, boolean>;
}

export interface TeamProfileFields {
  description: string;
  history: string;
  goals: string;
  region: string | null;
  country: string | null;
  languages: string[];
  teamType: string | null;
  contact: Record<string, string>;
}

export interface MyTeamView {
  id: string;
  slug: string;
  name: string;
  /** Missão 3 (F14): short-lived signed URL of the team logo. */
  logoUrl: string | null;
  /** VGL team profile: short-lived signed URL of the owner's banner (null = automatic map art). */
  bannerUrl: string | null;
  tag: string | null;
  status: TeamStatus;
  coachMode: "none" | "dedicated" | "player";
  suspendedReason: string | null;
  myRole: "owner" | "coach" | "player";
  canInvite: boolean;
  members: TeamMemberView[];
  profile: TeamProfileFields;
  isPublic: boolean;
  publishBlocked: boolean;
  me: {
    memberId: string;
    showPublicly: boolean;
    fanoutOptOut: boolean;
    uploadAsTeam: boolean;
    canUploadDemo: boolean;
  };
}

/**
 * The caller's own team with its roster. Membership is checked with the caller's client (RLS);
 * only then are the teammates' nicknames read server-side (whitelist: nickname only — no e-mail,
 * no SteamID, no user/player ids; members are addressed by their team_members id).
 */
export const getMyTeam = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<MyTeamView | null> => {
    const db = context.supabase as Db;
    const { data: me } = await db
      .from("team_members")
      .select("id, team_id, admin_role, show_publicly, fanout_opt_out, upload_as_team, permissions")
      .eq("user_id", context.userId)
      .is("left_at", null)
      .maybeSingle();
    if (!me) return null;
    const [{ data: team }, { data: members }, { data: canInvite }] = await Promise.all([
      db
        .from("teams")
        .select(
          "id, slug, name, tag, status, coach_mode, suspended_reason, description, history, goals, region, country, languages, team_type, contact, is_public, publish_blocked, logo_path, banner_path",
        )
        .eq("id", me.team_id)
        .maybeSingle(),
      db
        .from("team_members")
        .select(
          "id, user_id, admin_role, roster_type, is_coach, sport_roles, slot, joined_at, permissions",
        )
        .eq("team_id", me.team_id)
        .is("left_at", null)
        .order("slot", { ascending: true, nullsFirst: false }),
      db.rpc("team_can", { _team_id: me.team_id, _permission: "invite" }),
    ]);
    if (!team) return null;
    const rows = (members ?? []) as Array<Record<string, unknown>>;
    const userIds = rows.map((m) => m["user_id"] as string);
    const [profiles, media] = await Promise.all([
      profilesByUser(db, userIds),
      teamMedia(
        userIds,
        (team.logo_path as string | null) ?? null,
        (team.banner_path as string | null) ?? null,
      ),
    ]);
    return {
      id: team.id,
      slug: team.slug,
      name: team.name,
      logoUrl: media.logo,
      bannerUrl: media.banner,
      tag: team.tag ?? null,
      status: team.status,
      coachMode: team.coach_mode,
      suspendedReason: team.suspended_reason ?? null,
      myRole: me.admin_role,
      canInvite: canInvite === true,
      profile: {
        description: team.description ?? "",
        history: team.history ?? "",
        goals: team.goals ?? "",
        region: team.region ?? null,
        country: team.country ?? null,
        languages: team.languages ?? [],
        teamType: team.team_type ?? null,
        contact: (team.contact as Record<string, string>) ?? {},
      },
      isPublic: team.is_public === true,
      publishBlocked: team.publish_blocked === true,
      me: {
        memberId: me.id,
        showPublicly: me.show_publicly !== false,
        fanoutOptOut: me.fanout_opt_out === true,
        uploadAsTeam: me.upload_as_team !== false,
        canUploadDemo:
          me.admin_role === "owner" ||
          (me.permissions as Record<string, unknown> | null)?.["upload_demo"] === true,
      },
      members: rows.map((m) => ({
        memberId: m["id"] as string,
        nickname: profiles.get(m["user_id"] as string)?.nickname ?? null,
        avatarUrl: media.avatars.get(m["user_id"] as string) ?? null,
        isMe: m["user_id"] === context.userId,
        adminRole: m["admin_role"] as TeamMemberView["adminRole"],
        rosterType: m["roster_type"] as TeamMemberView["rosterType"],
        isCoach: Boolean(m["is_coach"]),
        sportRoles: (m["sport_roles"] as SportRole[]) ?? [],
        slot: (m["slot"] as number | null) ?? null,
        joinedAt: m["joined_at"] as string,
        permissions:
          me.admin_role === "owner" ? ((m["permissions"] as Record<string, boolean>) ?? {}) : {},
      })),
    };
  });
