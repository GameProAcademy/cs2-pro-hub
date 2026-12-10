/**
 * MATCH IMPORTER — Gamers Club server functions.
 *
 * Access: server env GC_IMPORT_ENABLED === "true" opens it to every player; otherwise (default) only
 * master admins can use it (production validation before release).
 *
 * Identity (fail closed): the Gamers Club browser session reports its own SteamID64 (GC accounts are
 * bound to a Steam account). It must equal the caller's OpenID-verified SteamID64
 * (`readVerifiedSteamId64`). A missing verified Steam, a GC account without Steam, or a different
 * Steam account are all refused — the declared GC profile link is never used as proof.
 *
 * Pipeline: demos are NOT handled here. The browser obtains the demo through the extension and submits
 * it through the EXISTING upload flow; this module tracks the GC match and links the resulting
 * demo job, tagging the upload's origin `gamers_club` (only from the default `manual`).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import { readVerifiedSteamId64 } from "@/lib/identity/verifiedSteam";
import { ownPlayerIds } from "@/lib/playerData.functions";
import {
  canAcquire,
  countStates,
  steamMatchState as importState,
  type DemoJobStatus,
  type SteamMatchCounts,
  type SteamMatchState,
} from "@/lib/steam/autoimport/state";

type Ctx = { supabase: Parameters<typeof ownPlayerIds>[0]; userId: string };

export type GcImportBlock =
  | "DISABLED"
  | "INVALID_INPUT"
  | "NO_VERIFIED_STEAM"
  | "GC_STEAM_NOT_LINKED"
  | "GC_ACCOUNT_MISMATCH"
  | "JOB_NOT_OWNED"
  | "NOT_FOUND"
  | "NOT_CONFIGURED";

type Fail = { ok: false; reason: GcImportBlock };

export interface GcImportView {
  gcMatchId: string;
  discoveredAt: string;
  playedAt: string | null;
  mapName: string | null;
  demoAvailability: "unknown" | "available" | "unavailable";
  state: SteamMatchState;
  acquisitionError: string | null;
  acquisitionAttempts: number;
  matchId: string | null;
  result: string | null;
}

export interface GcImportStatus {
  enabled: boolean;
  adminPreview: boolean;
  steamVerified: boolean;
  /** Server-only tracking table present (migration 20261202100000 applied). */
  storageReady: boolean;
  lastGcPlayerId: string | null;
  lastScanAt: string | null;
  counts: SteamMatchCounts;
}

interface UntypedQuery {
  select: (c: string) => UntypedQuery;
  insert: (r: unknown) => UntypedQuery;
  update: (r: unknown) => UntypedQuery;
  eq: (c: string, v: unknown) => UntypedQuery;
  order: (c: string, o?: { ascending?: boolean }) => UntypedQuery;
  limit: (n: number) => UntypedQuery;
  maybeSingle: () => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
  then: PromiseLike<{ data: unknown; error: { code?: string } | null }>["then"];
}

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return {
    db: supabaseAdmin as unknown as { from: (t: string) => UntypedQuery },
    supabaseAdmin,
  };
}

export function gcImportFlag(
  env: (n: string) => string | undefined = (n) => process.env[n],
): boolean {
  return (env("GC_IMPORT_ENABLED") ?? "").trim().toLowerCase() === "true";
}

async function access(ctx: Ctx): Promise<{ enabled: boolean; adminPreview: boolean }> {
  if (gcImportFlag()) return { enabled: true, adminPreview: false };
  const { data } = await ctx.supabase.rpc("is_admin_master", { _user_id: ctx.userId });
  return data ? { enabled: true, adminPreview: true } : { enabled: false, adminPreview: false };
}

/** The tracking table exists (migration applied); checked before any import starts. */
async function storageReady(): Promise<boolean> {
  const { db } = await admin();
  const { error } = await db.from("gc_match_imports").select("gc_match_id").limit(1);
  return !error;
}

async function verifiedSteam(ctx: Ctx): Promise<string | null> {
  for (const id of await ownPlayerIds(ctx.supabase, ctx.userId, "GC_IMPORT")) {
    const steamId = await readVerifiedSteamId64(ctx.supabase, id);
    if (steamId) return steamId;
  }
  return null;
}

/** Pure: the identity rule, kept separate so it is tested exhaustively. */
export function gcIdentityDecision(
  verifiedSteamId64: string | null,
  gcSessionSteamId64: string | null,
): "OK" | "NO_VERIFIED_STEAM" | "GC_STEAM_NOT_LINKED" | "GC_ACCOUNT_MISMATCH" {
  if (!verifiedSteamId64) return "NO_VERIFIED_STEAM";
  if (!gcSessionSteamId64) return "GC_STEAM_NOT_LINKED";
  return verifiedSteamId64 === gcSessionSteamId64 ? "OK" : "GC_ACCOUNT_MISMATCH";
}

interface Row {
  gc_match_id: string;
  gc_player_id: string;
  discovered_at: string;
  played_at: string | null;
  map_name: string | null;
  demo_availability: "unknown" | "available" | "unavailable";
  acquisition_state: "none" | "failed" | "submitted";
  acquisition_error: string | null;
  acquisition_attempts: number;
  demo_job_id: string | null;
}

async function loadImports(
  userId: string,
  limit = 60,
): Promise<{ views: GcImportView[]; rows: Row[] }> {
  const { db, supabaseAdmin } = await admin();
  const { data, error } = await db
    .from("gc_match_imports")
    .select(
      "gc_match_id, gc_player_id, discovered_at, played_at, map_name, demo_availability, acquisition_state, acquisition_error, acquisition_attempts, demo_job_id",
    )
    .eq("user_id", userId)
    .order("discovered_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error("GC_IMPORTS_READ_FAILED");
  const rows = (data as Row[] | null) ?? [];
  const jobIds = rows.map((r) => r.demo_job_id).filter((v): v is string => Boolean(v));
  const jobs = new Map<string, { status: DemoJobStatus; match_id: string | null }>();
  if (jobIds.length) {
    const { data: j } = await supabaseAdmin
      .from("demo_jobs")
      .select("id, status, match_id")
      .eq("user_id", userId)
      .in("id", jobIds);
    for (const x of j ?? [])
      jobs.set(x.id, { status: x.status as DemoJobStatus, match_id: x.match_id ?? null });
  }
  const matchIds = [...jobs.values()].map((x) => x.match_id).filter((v): v is string => Boolean(v));
  const results = new Map<string, string | null>();
  if (matchIds.length) {
    const { data: m } = await supabaseAdmin.from("matches").select("id, result").in("id", matchIds);
    for (const r of (m ?? []) as Array<{ id: string; result: string | null }>)
      results.set(r.id, r.result);
  }
  const views = rows.map((r) => {
    const job = r.demo_job_id ? jobs.get(r.demo_job_id) : undefined;
    const state = importState({
      demoAvailability: r.demo_availability,
      acquisitionState: r.acquisition_state,
      jobStatus: job?.status ?? null,
      jobMatchId: job?.match_id ?? null,
    });
    const matchId = state === "processed" ? (job?.match_id ?? null) : null;
    return {
      gcMatchId: r.gc_match_id,
      discoveredAt: r.discovered_at,
      playedAt: r.played_at,
      mapName: r.map_name,
      demoAvailability: r.demo_availability,
      state,
      acquisitionError: r.acquisition_error,
      acquisitionAttempts: r.acquisition_attempts,
      matchId,
      result: matchId ? (results.get(matchId) ?? null) : null,
    };
  });
  return { views, rows };
}

export const getGcImportStatus = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<GcImportStatus> => {
    const a = await access(context);
    const empty = countStates([]);
    if (!a.enabled) {
      return {
        enabled: false,
        adminPreview: false,
        steamVerified: false,
        storageReady: false,
        lastGcPlayerId: null,
        lastScanAt: null,
        counts: empty,
      };
    }
    const steam = await verifiedSteam(context);
    const ready = await storageReady();
    const { views, rows } = ready
      ? await loadImports(context.userId, 200).catch(() => ({
          views: [] as GcImportView[],
          rows: [] as Row[],
        }))
      : { views: [] as GcImportView[], rows: [] as Row[] };
    return {
      enabled: true,
      adminPreview: a.adminPreview,
      steamVerified: Boolean(steam),
      storageReady: ready,
      lastGcPlayerId: rows[0]?.gc_player_id ?? null,
      lastScanAt: rows[0]?.discovered_at ?? null,
      counts: countStates(views.map((v) => v.state)),
    };
  });

export const listGcImports = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<GcImportView[]> => {
    const a = await access(context);
    if (!a.enabled || !(await storageReady())) return [];
    return (await loadImports(context.userId)).views;
  });

const reportSchema = z.object({
  gcPlayerId: z.string().regex(/^\d{1,12}$/),
  gcSteamId64: z
    .string()
    .regex(/^7656119\d{10}$/)
    .nullable(),
  matches: z
    .array(
      z.object({
        gcMatchId: z.string().regex(/^\d{1,12}$/),
        demoAvailable: z.boolean(),
        mapName: z
          .string()
          .regex(/^[A-Za-z0-9_ ]{1,40}$/)
          .nullable(),
        playedAt: z.string().datetime().nullable(),
      }),
    )
    .max(50),
});

export const reportGcMatches = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => input)
  .handler(async ({ context, data }): Promise<Fail | { ok: true; acquire: string[] }> => {
    const parsed = reportSchema.safeParse(data);
    if (!parsed.success) return { ok: false, reason: "INVALID_INPUT" };
    const a = await access(context);
    if (!a.enabled) return { ok: false, reason: "DISABLED" };
    const decision = gcIdentityDecision(await verifiedSteam(context), parsed.data.gcSteamId64);
    if (decision !== "OK") return { ok: false, reason: decision };
    if (!(await storageReady())) return { ok: false, reason: "NOT_CONFIGURED" };

    const { db } = await admin();
    const now = new Date().toISOString();
    for (const m of parsed.data.matches) {
      const facts = {
        gc_player_id: parsed.data.gcPlayerId,
        demo_availability: m.demoAvailable ? "available" : "unavailable",
        availability_checked_at: now,
        map_name: m.mapName,
        played_at: m.playedAt,
        updated_at: now,
      };
      const { data: existing } = await db
        .from("gc_match_imports")
        .select("gc_match_id")
        .eq("user_id", context.userId)
        .eq("gc_match_id", m.gcMatchId)
        .maybeSingle();
      if (existing) {
        await db
          .from("gc_match_imports")
          .update(facts)
          .eq("user_id", context.userId)
          .eq("gc_match_id", m.gcMatchId);
      } else {
        await db
          .from("gc_match_imports")
          .insert({ user_id: context.userId, gc_match_id: m.gcMatchId, ...facts });
      }
    }
    const { views } = await loadImports(context.userId, 200);
    const reported = new Set(parsed.data.matches.map((m) => m.gcMatchId));
    const acquire = views
      .filter((v) => reported.has(v.gcMatchId) && canAcquire(v.state) && v.acquisitionAttempts < 3)
      .map((v) => v.gcMatchId);
    return { ok: true, acquire };
  });

export const linkGcDemoUpload = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z.object({ gcMatchId: z.string().regex(/^\d{1,12}$/), jobId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ context, data }): Promise<Fail | { ok: true }> => {
    const a = await access(context);
    if (!a.enabled) return { ok: false, reason: "DISABLED" };
    const { db, supabaseAdmin } = await admin();
    const { data: job } = await supabaseAdmin
      .from("demo_jobs")
      .select("id, user_id, upload_id")
      .eq("id", data.jobId)
      .maybeSingle();
    if (!job || job.user_id !== context.userId) return { ok: false, reason: "JOB_NOT_OWNED" };
    const now = new Date().toISOString();
    const { data: updated, error } = await db
      .from("gc_match_imports")
      .update({
        acquisition_state: "submitted",
        acquisition_error: null,
        demo_job_id: job.id,
        submitted_at: now,
        updated_at: now,
      })
      .eq("user_id", context.userId)
      .eq("gc_match_id", data.gcMatchId)
      .select("gc_match_id")
      .maybeSingle();
    if (error || !updated) return { ok: false, reason: "NOT_FOUND" };
    // Provenance only, and only from the default label (never overwrites another origin).
    if (job.upload_id) {
      await supabaseAdmin
        .from("uploads")
        .update({ source: "gamers_club" })
        .eq("id", job.upload_id)
        .eq("user_id", context.userId)
        .eq("source", "manual");
    }
    return { ok: true };
  });

export const markGcAcquisitionFailed = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        gcMatchId: z.string().regex(/^\d{1,12}$/),
        code: z.string().regex(/^[A-Z0-9_]{2,64}$/),
      })
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<Fail | { ok: true }> => {
    const a = await access(context);
    if (!a.enabled) return { ok: false, reason: "DISABLED" };
    const { db } = await admin();
    const { data: row } = await db
      .from("gc_match_imports")
      .select("acquisition_attempts, acquisition_state")
      .eq("user_id", context.userId)
      .eq("gc_match_id", data.gcMatchId)
      .maybeSingle();
    const cur = row as { acquisition_attempts: number; acquisition_state: string } | null;
    if (!cur || cur.acquisition_state === "submitted") return { ok: true };
    await db
      .from("gc_match_imports")
      .update({
        acquisition_state: "failed",
        acquisition_error: data.code,
        acquisition_attempts: cur.acquisition_attempts + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", context.userId)
      .eq("gc_match_id", data.gcMatchId);
    return { ok: true };
  });
