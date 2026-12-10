/**
 * Administrative server functions (Master Admin area).
 *
 * Every function is authenticated through the existing `requireSupabaseAuth`
 * middleware and re-verifies authorisation server-side against the database
 * (profiles + the authoritative `user_roles` table through the existing
 * `is_staff` / `is_admin_master` security-definer functions).
 *
 * Nothing here trusts a client-provided role. Authorisation is fail-closed:
 * any missing profile, unconfirmed status or failed role check aborts.
 */
import { createServerFn } from "@tanstack/react-start";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import type { Database } from "@/integrations/supabase/types";

/** Single-administrator product model: one `admin_master`, everyone else is a player. */
export type AdminRole = "admin_master" | "player";
export type AccountStatus = "active" | "inactive";

export interface AdminSession {
  userId: string;
  role: "admin_master";
  isMaster: true;
}

export interface AdminUserRow {
  id: string;
  display_name: string | null;
  nickname: string | null;
  email: string | null;
  role: AdminRole;
  status: AccountStatus;
  country: string | null;
  locale: string;
  created_at: string;
  last_login_at: string | null;
  avatar_url: string | null;
}

export interface AdminProfileDetail {
  id: string;
  email: string | null;
  display_name: string | null;
  nickname: string | null;
  avatar_url: string | null;
  country: string | null;
  locale: string;
  role: AdminRole;
  status: AccountStatus;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface AdminPlayerDetail {
  id: string;
  user_id: string;
  nickname: string | null;
  country: string | null;
  main_platform: string | null;
  current_level: string | null;
  /** LEGACY column — never a source of truth. Goals live in player_profile_goals. */
  competitive_goal: string | null;
  role: string | null;
  experience: string | null;
  team: string | null;
  faceit_username: string | null;
  faceit_player_id: string | null;
  gamersclub_username: string | null;
  gamersclub_player_id: string | null;
  steam_id: string | null;
}

/** JSON-serialisable value (audit metadata crosses the server boundary). */
export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface AdminIdentity {
  id: string;
  platform: string;
  username: string | null;
  external_id: string | null;
  is_verified: boolean;
  profile_url: string | null;
  created_at?: string;
  /** FASE 2.5.1 — trust state, so the admin sees WHY an identity is trusted. */
  identity_status?: string | null;
  confidence_score?: number | null;
  verification_method?: string | null;
  verified_at?: string | null;
}

export interface AdminUpload {
  id: string;
  file_name: string;
  type: string;
  source: string;
  file_size: number | null;
  mime_type: string | null;
  status: string;
  error_message: string | null;
  created_at: string;
  processed_at: string | null;
}

export interface AdminDemo {
  jobId: string;
  uploadId: string;
  fileName: string;
  queuedAt: string;
  status: string;
  stage: string;
  map: string | null;
  result: string | null;
  rounds: number | null;
  matchId: string | null;
}

export interface AdminMatch {
  id: string;
  map: string | null;
  match_date: string | null;
  platform: string | null;
  result: string | null;
  score_player: number | null;
  score_opponent: number | null;
  rounds: number | null;
  external_match_id: string | null;
}

export interface AdminMatchMetrics {
  id: string;
  match_id: string;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  adr: number | null;
  kast: number | null;
  hs_percent: number | null;
  first_kills: number | null;
  first_deaths: number | null;
  opening_success: number | null;
  clutches: number | null;
  multi_kills: number | null;
  utility_damage: number | null;
  flash_assists: number | null;
  grenade_damage: number | null;
  ct_rating: number | null;
  t_rating: number | null;
  rating: number | null;
}

export interface AdminAnalysis {
  id: string;
  analysis_version: string;
  status: string;
  confidence: number | null;
  summary: string | null;
  created_at: string;
  source_upload_id: string | null;
}

export interface AdminFinding {
  id: string;
  analysis_id: string;
  skill_id: string | null;
  skill_slug?: string | null;
  type: string;
  priority: string | null;
  impact: string | null;
  confidence: number | null;
  title: string;
  description: string | null;
  evidence: JsonValue | null;
}

export interface AdminDna {
  id: string;
  aim: number | null;
  dueling: number | null;
  survivability: number | null;
  positioning: number | null;
  utility: number | null;
  decision_making: number | null;
  teamplay: number | null;
  economy: number | null;
  clutch: number | null;
  consistency: number | null;
  created_at: string;
}

export interface AdminScore {
  id: string;
  score: number;
  percentile: number | null;
  tier: string | null;
  created_at: string;
}

export interface AdminTrainingItem {
  id: string;
  training_plan_id: string;
  skill_id: string | null;
  skill_slug?: string | null;
  lesson_id: string | null;
  title: string;
  description: string | null;
  target_metric: string | null;
  target_value: string | null;
  sort_order: number;
  status: string;
}

export interface AdminTrainingPlan {
  id: string;
  horizon: number;
  status: string;
  title: string | null;
  objective: string | null;
  start_date: string | null;
  end_date: string | null;
  created_at: string;
  items: AdminTrainingItem[];
}

export interface AdminConversation {
  id: string;
  title: string | null;
  created_at: string;
  updated_at: string;
  messageCount: number;
}

export interface AuditLogRow {
  id: string;
  action: string;
  admin_user_id: string;
  target_user_id: string | null;
  metadata: Record<string, JsonValue> | null;
  created_at: string;
}

export type Ctx = { supabase: SupabaseClient<Database>; userId: string };

/** Generic, non-revealing error codes surfaced to the client. */
const FORBIDDEN = "ADMIN_FORBIDDEN";
const FAILED = "ADMIN_OPERATION_FAILED";
/** The authorisation state could not be determined (backend/infra problem). */
const UNAVAILABLE = "ADMIN_UNAVAILABLE";

export async function resolveAdmin(context: Ctx): Promise<AdminSession> {
  const { supabase, userId } = context;

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, status")
    .eq("id", userId)
    .maybeSingle();

  // The profile could not be read at all: this is an infrastructure failure,
  // not a denial. It is reported separately so the UI can show an error state
  // instead of silently pretending the user is not an administrator.
  if (error) throw new Error(UNAVAILABLE);

  // Fail-closed: no profile / not active => no access.
  if (!profile || profile.status !== "active") throw new Error(FORBIDDEN);

  // Authoritative role check against `user_roles` (security-definer function).
  const { data: master, error: masterError } = await supabase.rpc("is_admin_master", {
    _user_id: userId,
  });

  if (masterError) throw new Error(UNAVAILABLE);
  if (master !== true) throw new Error(FORBIDDEN);

  return { userId, role: "admin_master", isMaster: true };
}

/**
 * Appends an audit entry. Auditing is mandatory: when the entry cannot be
 * written the caller MUST treat the whole operation as failed, so this throws
 * instead of silently swallowing the error.
 */
export async function writeAuditLog(
  context: Ctx,
  action: string,
  targetUserId: string | null,
  metadata: Record<string, JsonValue>,
) {
  const { error } = await context.supabase.from("admin_audit_logs").insert({
    admin_user_id: context.userId,
    action,
    target_user_id: targetUserId,
    metadata,
  });
  if (error) throw new Error(FAILED);
}

/** Returns the caller's administrative session, or throws when unauthorised. */
export const getAdminSession = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }) => resolveAdmin(context as Ctx));

/**
 * UI-only probe with the SAME server-side authorisation as `getAdminSession`.
 *
 * Denial is an EXPECTED outcome here (most signed-in users are players), so it
 * is reported as `null` instead of an error: an ordinary player loading the app
 * shell must not produce a failed request. Infrastructure failures still throw,
 * and no administrative operation ever relies on this result — every one of
 * them re-runs `resolveAdmin` server-side.
 */
export const getAdminSessionProbe = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<AdminSession | null> => {
    try {
      return await resolveAdmin(context as Ctx);
    } catch (error) {
      if (error instanceof Error && error.message === FORBIDDEN) return null;
      throw error;
    }
  });

export const getAdminOverview = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }) => {
    await resolveAdmin(context as Ctx);
    const supabase = (context as Ctx).supabase;

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    // Filters must be chained AFTER select() on the PostgREST builder.
    const count = () => supabase.from("profiles").select("id", { count: "exact", head: true });

    const [total, active, inactive, admins, recent, logins] = await Promise.all([
      count(),
      count().eq("status", "active").eq("role", "player"),
      count().eq("status", "inactive"),
      count().eq("role", "admin_master"),
      count().gte("created_at", sevenDaysAgo),
      supabase
        .from("profiles")
        .select("id, display_name, nickname, email, last_login_at")
        .not("last_login_at", "is", null)
        .order("last_login_at", { ascending: false })
        .limit(5),
    ]);

    return {
      totalUsers: total.count ?? 0,
      activePlayers: active.count ?? 0,
      inactiveUsers: inactive.count ?? 0,
      admins: admins.count ?? 0,
      newUsers: recent.count ?? 0,
      lastLogins: (logins.data ?? []) as Array<{
        id: string;
        display_name: string | null;
        nickname: string | null;
        email: string | null;
        last_login_at: string | null;
      }>,
    };
  });

export const ADMIN_USER_SORTS = ["created_at", "last_login_at", "display_name", "email"] as const;

/*
 * Security Hardening 1.0 — every administrative input is validated at RUNTIME with a strict allowlist.
 * The previous validators only typed the input, so extra fields (role, status, user_id, avatar_url…)
 * reached `.update()` / `.insert()` unchanged ("Protected fields can be changed when saving a record").
 */
const uuid = z.string().uuid();
const text = (max: number) => z.string().trim().max(max);
const nullableText = (max: number) => text(max).nullable();
const statusSchema = z.enum(["active", "inactive"]);

/** Characters that change PostgREST's `.or()` filter (`,` `(` `)` `"` `\` `:` …) are removed. */
export function adminSearchTerm(raw: string | undefined): string {
  return (raw ?? "")
    .normalize("NFC")
    .replace(/[^\p{L}\p{N} @._+-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
}

/** Drops keys whose value is `undefined` (zod output) so updates only touch fields that were sent. */
function definedOnly<T extends Record<string, unknown>>(
  value: T | undefined,
): { [K in keyof T]?: Exclude<T[K], undefined> } | undefined {
  if (!value) return undefined;
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}

export const listAdminUsersInput = z
  .object({
    search: z.string().max(2000).optional(),
    role: z.enum(["admin_master", "player", "all"]).optional(),
    status: z.enum(["active", "inactive", "all"]).optional(),
    page: z.number().int().min(1).max(100_000).optional(),
    pageSize: z.number().int().min(1).max(200).optional(),
    sort: z.enum(ADMIN_USER_SORTS).optional(),
    dir: z.enum(["asc", "desc"]).optional(),
    createdSinceDays: z.number().int().min(1).max(3650).optional(),
  })
  .strict();

export const updateAdminUserInput = z
  .object({
    userId: uuid,
    profile: z
      .object({
        display_name: nullableText(120).optional(),
        nickname: nullableText(64).optional(),
        country: nullableText(8).optional(),
        locale: z.enum(["pt-BR", "pt-PT", "en", "es", "fr"]).optional(),
      })
      .strict()
      .optional(),
    player: z
      .object({
        nickname: nullableText(64).optional(),
        country: nullableText(8).optional(),
        main_platform: nullableText(40).optional(),
        current_level: nullableText(40).optional(),
        role: nullableText(40).optional(),
        experience: nullableText(40).optional(),
        team: nullableText(80).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const createPlayerUserInput = z
  .object({
    email: z.string().trim().email().max(320),
    password: z.string().min(1).max(200),
    display_name: text(120).optional(),
    nickname: text(64).optional(),
    country: text(8).optional(),
    locale: z.enum(["pt-BR", "pt-PT", "en", "es", "fr"]).optional(),
  })
  .strict();
export type AdminUserSort = (typeof ADMIN_USER_SORTS)[number];

export const listAdminUsers = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => listAdminUsersInput.parse(input))
  .middleware([requireActiveAccount])
  .handler(async ({ data, context }) => {
    await resolveAdmin(context as Ctx);
    const supabase = (context as Ctx).supabase;

    const page = Math.max(1, data.page ?? 1);
    const pageSize = Math.min(50, Math.max(5, data.pageSize ?? 20));
    const from = (page - 1) * pageSize;
    const sort: AdminUserSort = ADMIN_USER_SORTS.includes(data.sort as AdminUserSort)
      ? (data.sort as AdminUserSort)
      : "created_at";
    const ascending = data.dir === "asc";

    let query = supabase
      .from("profiles")
      .select(
        "id, display_name, nickname, email, role, status, country, locale, created_at, last_login_at, avatar_url",
        { count: "exact" },
      )
      .order(sort, { ascending, nullsFirst: false })
      .range(from, from + pageSize - 1);
    // Stable tie-break so pagination never repeats or skips a row.
    if (sort !== "created_at") query = query.order("created_at", { ascending: false });

    const days = Number(data.createdSinceDays);
    if (Number.isFinite(days) && days > 0 && days <= 3650) {
      query = query.gte("created_at", new Date(Date.now() - days * 86_400_000).toISOString());
    }

    const escaped = adminSearchTerm(data.search);
    if (escaped) {
      query = query.or(
        `display_name.ilike.%${escaped}%,nickname.ilike.%${escaped}%,email.ilike.%${escaped}%`,
      );
    }
    if (data.role && data.role !== "all") query = query.eq("role", data.role);
    if (data.status && data.status !== "all") query = query.eq("status", data.status);

    const { data: rows, count, error } = await query;
    if (error) throw new Error(FAILED);

    return {
      rows: (rows ?? []) as AdminUserRow[],
      total: count ?? 0,
      page,
      pageSize,
    };
  });

/**
 * Full administrative view of one player's journey.
 *
 * All sections are fetched with a bounded number of queries (no N+1): the
 * player row is resolved first, then every dependent collection is fetched in
 * parallel and joined in memory. Everything is read through the admin's own
 * RLS context (`is_staff` policies), never with the service role.
 */
export const getAdminUserDetail = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => z.object({ userId: uuid }).strict().parse(input))
  .middleware([requireActiveAccount])
  .handler(async ({ data, context }) => {
    await resolveAdmin(context as Ctx);
    const supabase = (context as Ctx).supabase;

    const { data: profile, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", data.userId)
      .maybeSingle();
    if (error || !profile) throw new Error(FAILED);

    const [{ data: player }, { data: auditRows }, { data: uploadRows }, { data: demoJobRows }] =
      await Promise.all([
        supabase.from("player_profiles").select("*").eq("user_id", data.userId).maybeSingle(),
        supabase
          .from("admin_audit_logs")
          .select("id, action, admin_user_id, target_user_id, metadata, created_at")
          .eq("target_user_id", data.userId)
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("uploads")
          .select(
            "id, file_name, type, source, file_size, mime_type, status, error_message, created_at, processed_at",
          )
          .eq("user_id", data.userId)
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("demo_jobs")
          .select(
            "id, upload_id, status, stage, queued_at, rounds_valid, match_id, uploads!demo_jobs_upload_id_fkey(file_name)",
          )
          .eq("user_id", data.userId)
          .order("queued_at", { ascending: false })
          .limit(50),
      ]);

    const demoMatchIds = [
      ...new Set((demoJobRows ?? []).flatMap((job) => (job.match_id ? [job.match_id] : []))),
    ];
    const { data: demoMatches } = demoMatchIds.length
      ? await supabase.from("matches").select("id, map, result, rounds").in("id", demoMatchIds)
      : { data: [] };
    const demoMatchById = new Map((demoMatches ?? []).map((match) => [match.id, match]));
    const demos: AdminDemo[] = (demoJobRows ?? []).map((job) => {
      const upload = job.uploads as { file_name: string } | null;
      const match = job.match_id ? demoMatchById.get(job.match_id) : null;
      return {
        jobId: job.id,
        uploadId: job.upload_id,
        fileName: upload?.file_name ?? "",
        queuedAt: job.queued_at,
        status: job.status,
        stage: job.stage,
        map: match?.map ?? null,
        result: match?.result ?? null,
        rounds: job.rounds_valid ?? match?.rounds ?? null,
        matchId: job.match_id,
      };
    });

    const empty = {
      identities: [] as AdminIdentity[],
      matches: [] as AdminMatch[],
      metrics: [] as AdminMatchMetrics[],
      analyses: [] as AdminAnalysis[],
      findings: [] as AdminFinding[],
      dna: null as AdminDna | null,
      score: null as AdminScore | null,
      plans: [] as AdminTrainingPlan[],
      conversations: [] as AdminConversation[],
    };

    if (!player) {
      return {
        profile: profile as AdminProfileDetail,
        player: null,
        goals: [] as Array<{ code: string; isPrimary: boolean }>,
        uploads: (uploadRows ?? []) as AdminUpload[],
        demos,
        audit: (auditRows ?? []) as AuditLogRow[],
        ...empty,
      };
    }

    const playerId = player.id;

    const [
      identitiesRes,
      matchesRes,
      metricsRes,
      analysesRes,
      dnaRes,
      scoreRes,
      plansRes,
      conversationsRes,
    ] = await Promise.all([
      supabase
        .from("player_identities")
        .select(
          "id, platform, username, external_id, is_verified, profile_url, created_at, identity_status, confidence_score, verification_method, verified_at",
        )
        .eq("player_id", playerId),
      supabase
        .from("matches")
        .select(
          "id, map, match_date, platform, result, score_player, score_opponent, rounds, external_match_id",
        )
        .eq("player_id", playerId)
        .order("match_date", { ascending: false })
        .limit(50),
      supabase.from("match_metrics").select("*").eq("player_id", playerId).limit(50),
      supabase
        .from("analyses")
        .select("id, analysis_version, status, confidence, summary, created_at, source_upload_id")
        .eq("player_id", playerId)
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("player_dna_snapshots")
        .select("*")
        .eq("player_id", playerId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("player_score_snapshots")
        .select("id, score, percentile, tier, created_at")
        .eq("player_id", playerId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("training_plans")
        .select("id, horizon, status, title, objective, start_date, end_date, created_at")
        .eq("player_id", playerId)
        .order("horizon", { ascending: true }),
      supabase
        .from("coach_conversations")
        .select("id, title, created_at, updated_at")
        .eq("player_id", playerId)
        .order("updated_at", { ascending: false })
        .limit(20),
    ]);

    const analyses = (analysesRes.data ?? []) as AdminAnalysis[];
    const plans = (plansRes.data ?? []) as Array<Omit<AdminTrainingPlan, "items">>;
    const conversations = (conversationsRes.data ?? []) as Array<
      Omit<AdminConversation, "messageCount">
    >;

    // Two batched follow-up queries (IN filters) keep this free of N+1 loops.
    const [findingsRes, itemsRes, messagesRes, skillsRes] = await Promise.all([
      analyses.length
        ? supabase
            .from("analysis_findings")
            .select(
              "id, analysis_id, skill_id, type, priority, impact, confidence, title, description, evidence",
            )
            .in(
              "analysis_id",
              analyses.map((a) => a.id),
            )
        : Promise.resolve({ data: [] }),
      plans.length
        ? supabase
            .from("training_plan_items")
            .select(
              "id, training_plan_id, skill_id, lesson_id, title, description, target_metric, target_value, sort_order, status",
            )
            .in(
              "training_plan_id",
              plans.map((p) => p.id),
            )
            .order("sort_order", { ascending: true })
        : Promise.resolve({ data: [] }),
      conversations.length
        ? supabase
            .from("coach_messages")
            .select("id, conversation_id")
            .in(
              "conversation_id",
              conversations.map((c) => c.id),
            )
        : Promise.resolve({ data: [] }),
      supabase.from("skills").select("id, slug"),
    ]);

    // Goals: single source of truth (never player_profiles.competitive_goal).
    const { data: goalRows } = await supabase
      .from("player_profile_goals")
      .select("goal_code, is_primary")
      .eq("player_id", playerId)
      .order("goal_code");

    const skillSlug = new Map<string, string>(
      ((skillsRes.data ?? []) as Array<{ id: string; slug: string }>).map((s) => [s.id, s.slug]),
    );

    const findings = ((findingsRes.data ?? []) as AdminFinding[]).map((f) => ({
      ...f,
      skill_slug: f.skill_id ? (skillSlug.get(f.skill_id) ?? null) : null,
    }));

    const items = (itemsRes.data ?? []) as AdminTrainingItem[];
    const messageCounts = new Map<string, number>();
    for (const message of (messagesRes.data ?? []) as Array<{ conversation_id: string }>) {
      messageCounts.set(
        message.conversation_id,
        (messageCounts.get(message.conversation_id) ?? 0) + 1,
      );
    }

    return {
      profile: profile as AdminProfileDetail,
      player: player as AdminPlayerDetail,
      goals: ((goalRows ?? []) as Array<{ goal_code: string; is_primary: boolean }>).map((row) => ({
        code: row.goal_code,
        isPrimary: row.is_primary,
      })),
      identities: (identitiesRes.data ?? []) as AdminIdentity[],
      uploads: (uploadRows ?? []) as AdminUpload[],
      demos,
      matches: (matchesRes.data ?? []) as AdminMatch[],
      metrics: (metricsRes.data ?? []) as AdminMatchMetrics[],
      analyses,
      findings,
      dna: (dnaRes.data ?? null) as AdminDna | null,
      score: (scoreRes.data ?? null) as AdminScore | null,
      plans: plans.map((plan) => ({
        ...plan,
        items: items
          .filter((i) => i.training_plan_id === plan.id)
          .map((i) => ({
            ...i,
            skill_slug: i.skill_id ? (skillSlug.get(i.skill_id) ?? null) : null,
          })),
      })),
      conversations: conversations.map((c) => ({
        ...c,
        messageCount: messageCounts.get(c.id) ?? 0,
      })),
      audit: (auditRows ?? []) as AuditLogRow[],
    };
  });

/**
 * Starts a secure password reset for a player through Supabase Auth.
 * No password is ever stored or generated by the product: the user completes
 * the flow through the normal `/reset-password` route.
 */
export const resetAdminUserPassword = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z
      .object({ userId: uuid, redirectTo: z.string().max(2048) })
      .strict()
      .parse(input),
  )
  .middleware([requireActiveAccount])
  .handler(async ({ data, context }) => {
    await resolveAdmin(context as Ctx);
    const supabase = (context as Ctx).supabase;

    const { data: target } = await supabase
      .from("profiles")
      .select("id, email, role")
      .eq("id", data.userId)
      .maybeSingle();
    if (!target?.email) throw new Error(FAILED);

    // Explicit allowlist of application origins; the client-supplied path is
    // discarded and always normalised to `/reset-password`.
    let redirectTo: string;
    try {
      const { safeResetPasswordUrl } = await import("@/lib/safe-redirect");
      redirectTo = safeResetPasswordUrl(data.redirectTo);
    } catch {
      throw new Error(FAILED);
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.auth.resetPasswordForEmail(target.email, { redirectTo });
    if (error) throw new Error(FAILED);

    await writeAuditLog(context as Ctx, "PASSWORD_RESET_REQUESTED", data.userId, {
      email: target.email,
    });

    return { ok: true };
  });

export const updateAdminUser = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => updateAdminUserInput.parse(input))
  .middleware([requireActiveAccount])
  .handler(async ({ data, context }) => {
    await resolveAdmin(context as Ctx);
    const supabase = (context as Ctx).supabase;
    const profile = definedOnly(data.profile);
    const player = definedOnly(data.player);

    if (profile && Object.keys(profile).length > 0) {
      const { error } = await supabase.from("profiles").update(profile).eq("id", data.userId);
      if (error) throw new Error(FAILED);
    }

    if (player && Object.keys(player).length > 0) {
      const { data: existing } = await supabase
        .from("player_profiles")
        .select("id")
        .eq("user_id", data.userId)
        .maybeSingle();
      if (existing) {
        const { error } = await supabase
          .from("player_profiles")
          .update(player)
          .eq("id", existing.id);
        if (error) throw new Error(FAILED);
      } else {
        const { error } = await supabase
          .from("player_profiles")
          .insert({ user_id: data.userId, ...player });
        if (error) throw new Error(FAILED);
      }
    }

    await writeAuditLog(context as Ctx, "PROFILE_UPDATED", data.userId, {
      profile_fields: Object.keys(data.profile ?? {}),
      player_fields: Object.keys(data.player ?? {}),
    });

    return { ok: true };
  });

export const setAdminUserStatus = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z.object({ userId: uuid, status: statusSchema }).strict().parse(input),
  )
  .middleware([requireActiveAccount])
  .handler(async ({ data, context }) => {
    const session = await resolveAdmin(context as Ctx);
    if (data.userId === session.userId) throw new Error(FORBIDDEN);
    const supabase = (context as Ctx).supabase;

    const { data: target } = await supabase
      .from("profiles")
      .select("id, role, status")
      .eq("id", data.userId)
      .maybeSingle();
    if (!target) throw new Error(FAILED);
    // Administrator accounts are never deactivated through user management.
    if (target.role !== "player") throw new Error(FORBIDDEN);

    const previousStatus = target.status as AccountStatus;

    const { error } = await supabase
      .from("profiles")
      .update({ status: data.status })
      .eq("id", data.userId);
    if (error) throw new Error(FAILED);

    try {
      await writeAuditLog(
        context as Ctx,
        data.status === "active" ? "USER_ACTIVATED" : "USER_DEACTIVATED",
        data.userId,
        { status: data.status, previous_status: previousStatus },
      );
    } catch (auditError) {
      // Auditing is mandatory: revert the change so no unaudited status
      // transition can persist.
      await supabase.from("profiles").update({ status: previousStatus }).eq("id", data.userId);
      throw auditError;
    }

    // 2026-12-10: the person is told what happened (their language). Never blocks the action.
    if (previousStatus !== data.status) {
      const { sendAccountNoticeSafely } = await import("@/lib/account/accountNotices.server");
      await sendAccountNoticeSafely(
        data.userId,
        data.status === "active" ? "reactivated_admin" : "deactivated_admin",
        new Date().toISOString(),
      );
    }

    return { ok: true };
  });

export type LifecycleSettings = {
  remindersEnabled: boolean;
  deactivationEnabled: boolean;
  updatedAt: string;
};

export const adminGetLifecycleSettings = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }) => {
    await resolveAdmin(context as Ctx);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await ((context as Ctx).supabase as any).rpc(
      "admin_get_lifecycle_settings",
    );
    if (error || !data) throw new Error(FAILED);
    return data as LifecycleSettings;
  });

/** Each switch is saved on its own (the other one is left unchanged). */
export const adminSetLifecycleSettings = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z
      .object({
        remindersEnabled: z.boolean().optional(),
        deactivationEnabled: z.boolean().optional(),
      })
      .strict()
      .refine((v) => v.remindersEnabled !== undefined || v.deactivationEnabled !== undefined)
      .parse(input),
  )
  .middleware([requireActiveAccount])
  .handler(async ({ data, context }) => {
    await resolveAdmin(context as Ctx);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: saved, error } = await ((context as Ctx).supabase as any).rpc(
      "admin_set_lifecycle_settings",
      {
        _reminders_enabled: data.remindersEnabled ?? null,
        _deactivation_enabled: data.deactivationEnabled ?? null,
      },
    );
    if (error || !saved) throw new Error(FAILED);
    await writeAuditLog(context as Ctx, "LIFECYCLE_SETTINGS_UPDATED", null, {
      ...(data.remindersEnabled !== undefined ? { reminders_enabled: data.remindersEnabled } : {}),
      ...(data.deactivationEnabled !== undefined
        ? { deactivation_enabled: data.deactivationEnabled }
        : {}),
    });
    return saved as LifecycleSettings;
  });

export const createPlayerUser = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => createPlayerUserInput.parse(input))
  .middleware([requireActiveAccount])
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    // Authorisation runs first, inside createPlayerAccount, before any Auth call.
    const { createPlayerAccount } = await import("@/lib/adminCreateUser.server");
    return createPlayerAccount(
      { ...definedOnly(data), email: data.email, password: data.password },
      {
        authorize: () => resolveAdmin(ctx),
        // The service-role key never leaves the server runtime.
        createUser: async (attributes) => {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          return supabaseAdmin.auth.admin.createUser(attributes);
        },
        deleteUser: async (userId) => {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          return supabaseAdmin.auth.admin.deleteUser(userId);
        },
        audit: (targetUserId, metadata) =>
          writeAuditLog(ctx, "USER_CREATED", targetUserId, metadata),
      },
    );
  });

export const listAuditLogs = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) =>
    z
      .object({
        page: z.number().int().min(1).max(100_000).optional(),
        pageSize: z.number().int().min(1).max(200).optional(),
      })
      .strict()
      .parse(input),
  )
  .middleware([requireActiveAccount])
  .handler(async ({ data, context }) => {
    await resolveAdmin(context as Ctx);
    const supabase = (context as Ctx).supabase;

    const page = Math.max(1, data.page ?? 1);
    const pageSize = Math.min(50, Math.max(5, data.pageSize ?? 20));
    const from = (page - 1) * pageSize;

    const {
      data: logs,
      count,
      error,
    } = await supabase
      .from("admin_audit_logs")
      .select("id, action, admin_user_id, target_user_id, metadata, created_at", {
        count: "exact",
      })
      .order("created_at", { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(FAILED);

    const ids = Array.from(
      new Set(
        ((logs ?? []) as AuditLogRow[])
          .flatMap((l) => [l.admin_user_id, l.target_user_id])
          .filter(Boolean),
      ),
    ) as string[];

    const names: Record<string, string> = {};
    if (ids.length) {
      const { data: people } = await supabase
        .from("profiles")
        .select("id, display_name, nickname, email")
        .in("id", ids);
      for (const p of people ?? []) {
        names[p.id] = p.display_name || p.nickname || p.email || p.id;
      }
    }

    return { rows: (logs ?? []) as AuditLogRow[], names, total: count ?? 0, page, pageSize };
  });

/**
 * FASE 2.5.1 — BULK STATUS CHANGE.
 *
 * Authorisation is server-side and re-evaluated per user, never trusted from the
 * client: the caller must be the administrator, the target must be a player, and
 * the administrator can never act on their own account. Each user is reported
 * individually (applied / skipped / failed) so the UI can be honest instead of
 * claiming a blanket success. Auditing is mandatory per user and a failed audit
 * reverts that user's change.
 */
export type BulkOutcome =
  "applied" | "skipped_self" | "skipped_not_player" | "skipped_unchanged" | "failed";

export interface BulkStatusResult {
  userId: string;
  outcome: BulkOutcome;
}

/** Hard ceiling: a bulk action is a convenience, not a mass-mutation tool. */
export const BULK_STATUS_MAX_USERS = 50;

export const bulkSetAdminUserStatus = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    // the 50-user ceiling stays a clear BULK_LIMIT_EXCEEDED below; this only bounds the payload
    z
      .object({ userIds: z.array(uuid).max(1000), status: statusSchema })
      .strict()
      .parse(input),
  )
  .middleware([requireActiveAccount])
  .handler(async ({ data, context }) => {
    const session = await resolveAdmin(context as Ctx);
    const supabase = (context as Ctx).supabase;

    // FASE 2.5.2 — the ceiling is a HARD limit, never a silent truncation: over
    // the limit nothing at all is applied and the caller is told why.
    const unique = Array.from(new Set(data.userIds));
    if (unique.length === 0) throw new Error(FAILED);
    if (unique.length > BULK_STATUS_MAX_USERS) throw new Error("BULK_LIMIT_EXCEEDED");
    if (data.status !== "active" && data.status !== "inactive") throw new Error(FAILED);

    const results: BulkStatusResult[] = [];

    for (const userId of unique) {
      if (userId === session.userId) {
        results.push({ userId, outcome: "skipped_self" });
        continue;
      }

      const { data: target } = await supabase
        .from("profiles")
        .select("id, role, status")
        .eq("id", userId)
        .maybeSingle();

      if (!target) {
        results.push({ userId, outcome: "failed" });
        continue;
      }
      if (target.role !== "player") {
        results.push({ userId, outcome: "skipped_not_player" });
        continue;
      }
      const previousStatus = target.status as AccountStatus;
      if (previousStatus === data.status) {
        results.push({ userId, outcome: "skipped_unchanged" });
        continue;
      }

      const { error } = await supabase
        .from("profiles")
        .update({ status: data.status })
        .eq("id", userId);
      if (error) {
        results.push({ userId, outcome: "failed" });
        continue;
      }

      try {
        await writeAuditLog(
          context as Ctx,
          data.status === "active" ? "USER_ACTIVATED" : "USER_DEACTIVATED",
          userId,
          { status: data.status, previous_status: previousStatus, bulk: true },
        );
        results.push({ userId, outcome: "applied" });
        const { sendAccountNoticeSafely } = await import("@/lib/account/accountNotices.server");
        await sendAccountNoticeSafely(
          userId,
          data.status === "active" ? "reactivated_admin" : "deactivated_admin",
          new Date().toISOString(),
        );
      } catch {
        // No unaudited transition may persist.
        await supabase.from("profiles").update({ status: previousStatus }).eq("id", userId);
        results.push({ userId, outcome: "failed" });
      }
    }

    const applied = results.filter((row) => row.outcome === "applied").length;
    const failed = results.filter((row) => row.outcome === "failed").length;
    return {
      results,
      applied,
      failed,
      skipped: results.length - applied - failed,
    };
  });
