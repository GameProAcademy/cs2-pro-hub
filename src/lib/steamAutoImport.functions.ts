/**
 * STEAM AUTO-IMPORT 2.0 — server functions (Phases 3–5).
 *
 * Access: the feature flag STEAM_AUTOIMPORT_ENABLED (server env, default OFF). While it is OFF only
 * master admins can use the feature (production validation); everybody else gets `disabled`.
 *
 * Identity: the ONLY SteamID64 ever used is the caller's OpenID-proven one
 * (`readVerifiedSteamId64`); no SteamID is accepted from the browser as authority.
 *
 * Secrets: the Game Authentication Code arrives over HTTPS in a POST body, is validated, checked
 * against Valve, encrypted (AES-256-GCM, key version) and never returned, logged or echoed. Valve
 * Match Sharing Codes are only returned masked.
 *
 * Pipeline: demos are NOT handled here. The browser acquires the demo and submits it through the
 * existing upload flow (`createDemoUpload` → private bucket → `enqueueDemoJob`); this module only
 * links the resulting demo job to the discovered match and tags the upload's origin as `steam`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import { readVerifiedSteamId64 } from "@/lib/identity/verifiedSteam";
import { ownPlayerIds } from "@/lib/playerData.functions";
import { AUTH_CODE_RE } from "@/lib/steam/autoimport/historyApi.server";
import { decodeShareCode, isShareCode, maskShareCode } from "@/lib/steam/autoimport/shareCode";
import {
  canAcquire,
  countStates,
  steamMatchState,
  type DemoJobStatus,
  type SteamMatchCounts,
  type SteamMatchState,
} from "@/lib/steam/autoimport/state";

type Ctx = { supabase: Parameters<typeof ownPlayerIds>[0]; userId: string };

export type SteamImportBlock =
  | "DISABLED"
  | "NO_VERIFIED_STEAM"
  | "NOT_CONFIGURED"
  | "INVALID_INPUT"
  | "AUTH_CODE_REJECTED"
  | "KNOWN_CODE_REJECTED"
  | "STEAM_RATE_LIMITED"
  | "STEAM_UNAVAILABLE"
  | "NOT_CONNECTED"
  | "TOO_SOON"
  | "STEAM_ACCOUNT_MISMATCH"
  | "JOB_NOT_OWNED";

export interface SteamImportStatus {
  enabled: boolean;
  /** True while the flag is OFF and the caller can use it only as master admin. */
  adminPreview: boolean;
  steamVerified: boolean;
  steamIdSuffix: string | null;
  configReady: boolean;
  /** Which server prerequisite is missing — booleans/enums only, never a value. */
  config: {
    webApiKey: boolean;
    encryptionKey: "missing" | "malformed" | "ok";
    storage: boolean;
  } | null;
  authorization: null | {
    status: "active" | "paused" | "invalid" | "cursor_expired" | "revoked";
    codeHint: string | null;
    cursorMasked: string | null;
    autoSync: boolean;
    lastAttemptAt: string | null;
    lastSuccessAt: string | null;
    lastStopReason: string | null;
    lastNewMatches: number | null;
    nextSyncAt: string | null;
  };
  counts: SteamMatchCounts;
}

export interface SteamMatchView {
  valveMatchId: string;
  shareCodeMasked: string | null;
  discoveredVia: "history_api" | "gcpd";
  discoveredAt: string;
  mapName: string | null;
  matchStartedAt: string | null;
  gcpdTab: string | null;
  demoAvailability: "unknown" | "available" | "unavailable";
  state: SteamMatchState;
  acquisitionError: string | null;
  acquisitionAttempts: number;
  demoJobId: string | null;
  /** Canonical match id (Match Room) — only when the pipeline produced it. */
  matchId: string | null;
  /** From the canonical match produced by the parser (never from Steam). */
  result: string | null;
}

type Fail = { ok: false; reason: SteamImportBlock };

/* --------------------------------------------------------------- shared guards */

async function untypedAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { serviceSteamStore } = await import("@/lib/steam/autoimport/sync.server");
  const db = supabaseAdmin as unknown as import("@/lib/steam/autoimport/sync.server").UntypedDb;
  return { db, store: serviceSteamStore(db), supabaseAdmin };
}

async function access(ctx: Ctx): Promise<{ enabled: boolean; adminPreview: boolean }> {
  const { steamAutoImportFlag } = await import("@/lib/steam/autoimport/sync.server");
  if (steamAutoImportFlag()) return { enabled: true, adminPreview: false };
  const { data: isMaster } = await ctx.supabase.rpc("is_admin_master", { _user_id: ctx.userId });
  return isMaster ? { enabled: true, adminPreview: true } : { enabled: false, adminPreview: false };
}

async function verifiedSteam(ctx: Ctx): Promise<string | null> {
  const ids = await ownPlayerIds(ctx.supabase, ctx.userId, "STEAM_IMPORT");
  for (const id of ids) {
    const steamId = await readVerifiedSteamId64(ctx.supabase, id);
    if (steamId) return steamId;
  }
  return null;
}

function apiKey(): string {
  return (process.env["STEAM_WEB_API_KEY"] ?? "").trim();
}

async function configReady(): Promise<boolean> {
  const { encryptionKeyReady } = await import("@/lib/steam/autoimport/crypto.server");
  return Boolean(apiKey()) && encryptionKeyReady();
}

/** The server-only tables exist (migration applied). Checked before any call to Valve. */
async function storageReady(): Promise<boolean> {
  const { db } = await untypedAdmin();
  const { error } = await db.from("steam_history_authorizations").select("user_id").limit(1);
  return !error;
}

async function guard(ctx: Ctx): Promise<Fail | { ok: true; steamId64: string }> {
  const a = await access(ctx);
  if (!a.enabled) return { ok: false, reason: "DISABLED" };
  const steamId64 = await verifiedSteam(ctx);
  if (!steamId64) return { ok: false, reason: "NO_VERIFIED_STEAM" };
  if (!(await configReady()) || !(await storageReady())) {
    return { ok: false, reason: "NOT_CONFIGURED" };
  }
  return { ok: true, steamId64 };
}

/* --------------------------------------------------------------- matches projection */

interface DiscoveredRow {
  valve_match_id: string;
  share_code: string | null;
  discovered_via: "history_api" | "gcpd";
  discovered_at: string;
  map_name: string | null;
  match_started_at: string | null;
  gcpd_tab: string | null;
  demo_availability: "unknown" | "available" | "unavailable";
  acquisition_state: "none" | "failed" | "submitted";
  acquisition_error: string | null;
  acquisition_attempts: number;
  demo_job_id: string | null;
}

async function loadMatches(userId: string, limit = 60): Promise<SteamMatchView[]> {
  const { db, supabaseAdmin } = await untypedAdmin();
  const { data, error } = await db
    .from("steam_discovered_matches")
    .select(
      "valve_match_id, share_code, discovered_via, discovered_at, map_name, match_started_at, gcpd_tab, demo_availability, acquisition_state, acquisition_error, acquisition_attempts, demo_job_id",
    )
    .eq("user_id", userId)
    .order("discovered_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error("STEAM_MATCHES_READ_FAILED");
  const rows = (data as DiscoveredRow[] | null) ?? [];

  const jobIds = rows.map((r) => r.demo_job_id).filter((v): v is string => Boolean(v));
  const jobs = new Map<string, { status: DemoJobStatus; match_id: string | null }>();
  if (jobIds.length) {
    const { data: jobRows } = await supabaseAdmin
      .from("demo_jobs")
      .select("id, status, match_id")
      .eq("user_id", userId)
      .in("id", jobIds);
    for (const j of jobRows ?? []) {
      jobs.set(j.id, { status: j.status as DemoJobStatus, match_id: j.match_id ?? null });
    }
  }
  const matchIds = [...jobs.values()].map((j) => j.match_id).filter((v): v is string => Boolean(v));
  const results = new Map<string, { result: string | null; map: string | null }>();
  if (matchIds.length) {
    const { data: m } = await supabaseAdmin
      .from("matches")
      .select("id, map, result")
      .in("id", matchIds);
    for (const row of (m ?? []) as Array<{
      id: string;
      map: string | null;
      result: string | null;
    }>) {
      results.set(row.id, { result: row.result ?? null, map: row.map ?? null });
    }
  }

  return rows.map((r) => {
    const job = r.demo_job_id ? jobs.get(r.demo_job_id) : undefined;
    const state = steamMatchState({
      demoAvailability: r.demo_availability,
      acquisitionState: r.acquisition_state,
      jobStatus: job?.status ?? null,
      jobMatchId: job?.match_id ?? null,
    });
    const canonical =
      state === "processed" && job?.match_id ? results.get(job.match_id) : undefined;
    return {
      valveMatchId: r.valve_match_id,
      shareCodeMasked: r.share_code ? maskShareCode(r.share_code) : null,
      discoveredVia: r.discovered_via,
      discoveredAt: r.discovered_at,
      mapName: canonical?.map ?? r.map_name,
      matchStartedAt: r.match_started_at,
      gcpdTab: r.gcpd_tab,
      demoAvailability: r.demo_availability,
      state,
      acquisitionError: r.acquisition_error,
      acquisitionAttempts: r.acquisition_attempts,
      demoJobId: r.demo_job_id,
      matchId: state === "processed" ? (job?.match_id ?? null) : null,
      result: canonical?.result ?? null,
    };
  });
}

/* --------------------------------------------------------------- status */

export const getSteamAutoImportStatus = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<SteamImportStatus> => {
    const a = await access(context);
    const empty = countStates([]);
    if (!a.enabled) {
      return {
        enabled: false,
        adminPreview: false,
        steamVerified: false,
        steamIdSuffix: null,
        configReady: false,
        config: null,
        authorization: null,
        counts: empty,
      };
    }
    const steamId64 = await verifiedSteam(context);
    const { db } = await untypedAdmin();
    const { data, error: authReadError } = await db
      .from("steam_history_authorizations")
      .select(
        "steam_id64, status, auth_code_hint, cursor_share_code, auto_sync, last_attempt_at, last_success_at, last_stop_reason, last_new_matches, next_sync_at",
      )
      .eq("user_id", context.userId)
      .maybeSingle();
    // Storage not available (migration pending) counts as "not configured": nothing can be saved.
    const ready = (await configReady()) && !authReadError;
    const { encryptionKeyStatus } = await import("@/lib/steam/autoimport/crypto.server");
    const config = {
      webApiKey: Boolean(apiKey()),
      encryptionKey: encryptionKeyStatus(),
      storage: !authReadError,
    };
    const row = data as Record<string, unknown> | null;
    // Status must render even if the matches read fails (e.g. migration not applied yet).
    const matches = await loadMatches(context.userId, 200).catch(() => [] as SteamMatchView[]);
    return {
      enabled: true,
      adminPreview: a.adminPreview,
      steamVerified: Boolean(steamId64),
      steamIdSuffix: steamId64 ? steamId64.slice(-4) : null,
      configReady: ready,
      config,
      authorization: row
        ? {
            status: row["status"] as NonNullable<SteamImportStatus["authorization"]>["status"],
            codeHint: (row["auth_code_hint"] as string | null) ?? null,
            cursorMasked: row["cursor_share_code"]
              ? maskShareCode(row["cursor_share_code"] as string)
              : null,
            autoSync: row["auto_sync"] === true,
            lastAttemptAt: (row["last_attempt_at"] as string | null) ?? null,
            lastSuccessAt: (row["last_success_at"] as string | null) ?? null,
            lastStopReason: (row["last_stop_reason"] as string | null) ?? null,
            lastNewMatches: (row["last_new_matches"] as number | null) ?? null,
            nextSyncAt: (row["next_sync_at"] as string | null) ?? null,
          }
        : null,
      counts: countStates(matches.map((m) => m.state)),
    };
  });

export const listSteamDiscoveredMatches = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<SteamMatchView[]> => {
    const a = await access(context);
    if (!a.enabled) return [];
    return loadMatches(context.userId);
  });

/* --------------------------------------------------------------- connect / revoke / sync */

const connectSchema = z.object({
  authCode: z.string().trim().regex(AUTH_CODE_RE),
  knownCode: z
    .string()
    .trim()
    .refine((v) => isShareCode(v)),
});

export const connectSteamMatchHistory = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => input)
  .handler(
    async ({
      context,
      data,
    }): Promise<Fail | { ok: true; newMatches: number; stopReason: string }> => {
      const parsed = connectSchema.safeParse(data);
      if (!parsed.success) return { ok: false, reason: "INVALID_INPUT" };
      const g = await guard(context);
      if (!g.ok) return g;
      const { authCode, knownCode } = parsed.data;
      const decoded = decodeShareCode(knownCode);
      if (!decoded) return { ok: false, reason: "INVALID_INPUT" };

      // 1. Prove both codes with Valve BEFORE anything is stored.
      const { fetchNextShareCode, walkHistory } =
        await import("@/lib/steam/autoimport/historyApi.server");
      const step = await fetchNextShareCode({
        apiKey: apiKey(),
        steamId64: g.steamId64,
        authCode,
        knownCode,
      });
      if (step.kind === "error") {
        const map: Record<string, SteamImportBlock> = {
          authorization_invalid: "AUTH_CODE_REJECTED",
          invalid_cursor: "KNOWN_CODE_REJECTED",
          rate_limited: "STEAM_RATE_LIMITED",
          config_error: "NOT_CONFIGURED",
          provider_error: "STEAM_UNAVAILABLE",
        };
        return { ok: false, reason: map[step.reason] ?? "STEAM_UNAVAILABLE" };
      }

      // 2. Encrypt and store (replaces any previous authorization of this player).
      const { encryptAuthCode, authCodeHint } =
        await import("@/lib/steam/autoimport/crypto.server");
      const sealed = await encryptAuthCode(authCode, {
        userId: context.userId,
        steamId64: g.steamId64,
      });
      const { db, store } = await untypedAdmin();
      const now = new Date().toISOString();
      const row = {
        user_id: context.userId,
        steam_id64: g.steamId64,
        auth_code_ciphertext: sealed.ciphertext,
        auth_code_iv: sealed.iv,
        auth_code_key_version: sealed.keyVersion,
        auth_code_hint: authCodeHint(authCode),
        status: "active",
        cursor_share_code: knownCode,
        consecutive_failures: 0,
        next_sync_at: null,
        revoked_at: null,
        updated_at: now,
      };
      const existing = await store.getAuthorization(context.userId);
      const write = existing
        ? await db.from("steam_history_authorizations").update(row).eq("user_id", context.userId)
        : await db.from("steam_history_authorizations").insert(row);
      if ((write as { error: unknown }).error) return { ok: false, reason: "STEAM_UNAVAILABLE" };

      // 3. The known code is itself one of the player's matches.
      await store.upsertDiscovered({
        user_id: context.userId,
        steam_id64: g.steamId64,
        valve_match_id: decoded.matchId,
        share_code: knownCode,
        discovered_via: "history_api",
      });

      // 4. First discovery run, bounded.
      const { runHistorySync } = await import("@/lib/steam/autoimport/sync.server");
      const outcome = await runHistorySync(
        { store, apiKey: apiKey(), walk: walkHistory },
        { userId: context.userId, trigger: "connect", maxPages: 5, timeBudgetMs: 15_000 },
      );
      return outcome.ok
        ? { ok: true, newMatches: outcome.newMatches + 1, stopReason: outcome.stopReason }
        : { ok: true, newMatches: 1, stopReason: outcome.reason };
    },
  );

export const syncSteamMatchHistoryNow = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .handler(
    async ({
      context,
    }): Promise<Fail | { ok: true; newMatches: number; stopReason: string; partial: boolean }> => {
      const g = await guard(context);
      if (!g.ok) return g;
      const { db, store } = await untypedAdmin();
      const { data } = await db
        .from("steam_history_authorizations")
        .select("status, last_attempt_at")
        .eq("user_id", context.userId)
        .maybeSingle();
      const row = data as { status: string; last_attempt_at: string | null } | null;
      if (!row || row.status !== "active") return { ok: false, reason: "NOT_CONNECTED" };
      const { MANUAL_SYNC_MIN_INTERVAL_MS, runHistorySync } =
        await import("@/lib/steam/autoimport/sync.server");
      if (
        row.last_attempt_at &&
        Date.now() - Date.parse(row.last_attempt_at) < MANUAL_SYNC_MIN_INTERVAL_MS
      ) {
        return { ok: false, reason: "TOO_SOON" };
      }
      const { walkHistory } = await import("@/lib/steam/autoimport/historyApi.server");
      const outcome = await runHistorySync(
        { store, apiKey: apiKey(), walk: walkHistory },
        { userId: context.userId, trigger: "manual", maxPages: 10, timeBudgetMs: 20_000 },
      );
      if (!outcome.ok) return { ok: false, reason: "NOT_CONNECTED" };
      return {
        ok: true,
        newMatches: outcome.newMatches,
        stopReason: outcome.stopReason,
        partial: outcome.partial,
      };
    },
  );

export const setSteamAutoSync = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ enabled: z.boolean() }).parse(input))
  .handler(async ({ context, data }): Promise<Fail | { ok: true }> => {
    const a = await access(context);
    if (!a.enabled) return { ok: false, reason: "DISABLED" };
    const { db } = await untypedAdmin();
    const { error } = await db
      .from("steam_history_authorizations")
      .update({
        auto_sync: data.enabled,
        next_sync_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", context.userId);
    return error ? { ok: false, reason: "NOT_CONNECTED" } : { ok: true };
  });

/** Erases the encrypted code immediately. Discovered matches and processed demos are kept. */
export const revokeSteamMatchHistory = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<Fail | { ok: true }> => {
    const a = await access(context);
    if (!a.enabled) return { ok: false, reason: "DISABLED" };
    const { db } = await untypedAdmin();
    const now = new Date().toISOString();
    const { error } = await db
      .from("steam_history_authorizations")
      .update({
        status: "revoked",
        auth_code_ciphertext: null,
        auth_code_iv: null,
        auth_code_key_version: null,
        auth_code_hint: null,
        next_sync_at: null,
        revoked_at: now,
        updated_at: now,
      })
      .eq("user_id", context.userId);
    return error ? { ok: false, reason: "NOT_CONNECTED" } : { ok: true };
  });

/* --------------------------------------------------------------- acquisition (browser companion) */

const MAP_RE = /^[A-Za-z0-9_ ]{1,40}$/;
const gcpdSchema = z.object({
  steamId64: z.string().regex(/^7656119\d{10}$/),
  matches: z
    .array(
      z.object({
        valveMatchId: z.string().regex(/^\d{1,20}$/),
        demoAvailable: z.boolean(),
        mapName: z.string().regex(MAP_RE).nullable(),
        matchStartedAt: z.string().datetime().nullable(),
        tab: z.enum(["matchhistorypremier", "matchhistorycompetitive", "matchhistorywingman"]),
      }),
    )
    .max(300),
  /** Every scanned tab reached matches listed without a replay (past Valve's replay window). */
  scanComplete: z.boolean(),
});

/**
 * The player's own Steam match pages (read in HIS browser by the companion extension) report which
 * matches still have a replay. The server only accepts it for the caller's verified SteamID; a
 * mismatch is refused (another Steam account is logged in that browser). Returns the matches whose
 * demo the browser may acquire now.
 */
export const reportSteamGcpdMatches = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => input)
  .handler(async ({ context, data }): Promise<Fail | { ok: true; acquire: string[] }> => {
    const parsed = gcpdSchema.safeParse(data);
    if (!parsed.success) return { ok: false, reason: "INVALID_INPUT" };
    const a = await access(context);
    if (!a.enabled) return { ok: false, reason: "DISABLED" };
    const steamId64 = await verifiedSteam(context);
    if (!steamId64) return { ok: false, reason: "NO_VERIFIED_STEAM" };
    if (parsed.data.steamId64 !== steamId64) return { ok: false, reason: "STEAM_ACCOUNT_MISMATCH" };

    const { db } = await untypedAdmin();
    const now = new Date().toISOString();
    for (const m of parsed.data.matches) {
      const facts = {
        demo_availability: m.demoAvailable ? "available" : "unavailable",
        availability_checked_at: now,
        map_name: m.mapName,
        match_started_at: m.matchStartedAt,
        gcpd_tab: m.tab,
        updated_at: now,
      };
      const { data: existing } = await db
        .from("steam_discovered_matches")
        .select("id")
        .eq("user_id", context.userId)
        .eq("valve_match_id", m.valveMatchId)
        .maybeSingle();
      if (existing) {
        await db
          .from("steam_discovered_matches")
          .update(facts)
          .eq("id", (existing as { id: string }).id);
      } else {
        await db.from("steam_discovered_matches").insert({
          user_id: context.userId,
          steam_id64: steamId64,
          valve_match_id: m.valveMatchId,
          discovered_via: "gcpd",
          ...facts,
        });
      }
    }
    // A complete scan lists, with a replay link, EVERY match whose demo Valve still keeps. A match
    // known only through the History API (discovered more than an hour ago, so Valve had time to
    // publish its replay) that is absent from that list therefore has no downloadable demo.
    if (parsed.data.scanComplete) {
      const seen = parsed.data.matches.filter((m) => m.demoAvailable).map((m) => m.valveMatchId);
      let q = db
        .from("steam_discovered_matches")
        .update({ demo_availability: "unavailable", availability_checked_at: now, updated_at: now })
        .eq("user_id", context.userId)
        .eq("demo_availability", "unknown")
        .eq("acquisition_state", "none")
        .lt("discovered_at", new Date(Date.now() - 60 * 60 * 1000).toISOString());
      if (seen.length) q = q.not("valve_match_id", "in", `(${seen.join(",")})`);
      await q;
    }

    const views = await loadMatches(context.userId, 200);
    const acquire = views
      .filter((v) => canAcquire(v.state) && v.acquisitionAttempts < 3)
      .map((v) => v.valveMatchId);
    return { ok: true, acquire };
  });

/** After the EXISTING upload flow returned a demo job for an acquired Steam demo. */
export const linkSteamDemoUpload = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({ valveMatchId: z.string().regex(/^\d{1,20}$/), jobId: z.string().uuid() })
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<Fail | { ok: true }> => {
    const a = await access(context);
    if (!a.enabled) return { ok: false, reason: "DISABLED" };
    const { db, supabaseAdmin } = await untypedAdmin();
    const { data: job } = await supabaseAdmin
      .from("demo_jobs")
      .select("id, user_id, upload_id")
      .eq("id", data.jobId)
      .maybeSingle();
    if (!job || job.user_id !== context.userId) return { ok: false, reason: "JOB_NOT_OWNED" };
    const now = new Date().toISOString();
    const { data: updated, error } = await db
      .from("steam_discovered_matches")
      .update({
        acquisition_state: "submitted",
        acquisition_error: null,
        demo_job_id: job.id,
        submitted_at: now,
        updated_at: now,
      })
      .eq("user_id", context.userId)
      .eq("valve_match_id", data.valveMatchId)
      .select("id")
      .maybeSingle();
    if (error || !updated) return { ok: false, reason: "NOT_CONNECTED" };
    // Provenance: the upload row keeps its whole lifecycle; only its origin label is set, and only
    // from the default 'manual' (any other origin label is never overwritten).
    if (job.upload_id) {
      await supabaseAdmin
        .from("uploads")
        .update({ source: "steam" })
        .eq("id", job.upload_id)
        .eq("user_id", context.userId)
        .eq("source", "manual");
    }
    return { ok: true };
  });

const ACQ_ERROR_RE = /^[A-Z0-9_]{2,64}$/;
export const markSteamAcquisitionFailed = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        valveMatchId: z.string().regex(/^\d{1,20}$/),
        code: z.string().regex(ACQ_ERROR_RE),
      })
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<Fail | { ok: true }> => {
    const a = await access(context);
    if (!a.enabled) return { ok: false, reason: "DISABLED" };
    const { db } = await untypedAdmin();
    const { data: row } = await db
      .from("steam_discovered_matches")
      .select("id, acquisition_attempts, acquisition_state")
      .eq("user_id", context.userId)
      .eq("valve_match_id", data.valveMatchId)
      .maybeSingle();
    const current = row as {
      id: string;
      acquisition_attempts: number;
      acquisition_state: string;
    } | null;
    if (!current || current.acquisition_state === "submitted") return { ok: true };
    await db
      .from("steam_discovered_matches")
      .update({
        acquisition_state: "failed",
        acquisition_error: data.code,
        acquisition_attempts: current.acquisition_attempts + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("id", current.id);
    return { ok: true };
  });
