/**
 * STEAM AUTO-IMPORT — incremental discovery (Phase 4).
 *
 * One run = load the player's authorization → decrypt the Game Authentication Code in memory →
 * walk `GetNextMatchSharingCode` from the persisted cursor → for every code: upsert the discovered
 * match, THEN advance the cursor (never the other way around) → record the outcome.
 *
 * Idempotent: a match is unique per (user_id, valve_match_id); re-reading a code is harmless.
 * Revocation/pause is checked before every Valve call. No code, key or URL is ever logged.
 */
import { decodeShareCode } from "./shareCode";
import type { StopReason, WalkOptions, WalkResult } from "./historyApi.server";
import { decryptAuthCode, SteamHistoryCryptoError, type EncryptedSecret } from "./crypto.server";

export type AuthorizationStatus = "active" | "paused" | "invalid" | "cursor_expired" | "revoked";
export type SyncTrigger = "connect" | "manual" | "scheduled";

export interface AuthorizationRow {
  user_id: string;
  steam_id64: string;
  auth_code_ciphertext: string | null;
  auth_code_iv: string | null;
  auth_code_key_version: number | null;
  status: AuthorizationStatus;
  cursor_share_code: string | null;
  auto_sync: boolean;
  consecutive_failures: number;
}

export interface DiscoveredInsert {
  user_id: string;
  steam_id64: string;
  valve_match_id: string;
  share_code: string;
  discovered_via: "history_api";
}

/** Narrow persistence seam (service-role implementation below; in-memory fake in tests). */
export interface SteamStore {
  getAuthorization(userId: string): Promise<AuthorizationRow | null>;
  updateAuthorization(userId: string, patch: Record<string, unknown>): Promise<void>;
  /** Inserts if new; fills a missing share code otherwise. Resolves true when a NEW row exists. */
  upsertDiscovered(row: DiscoveredInsert): Promise<boolean>;
  startRun(userId: string, trigger: SyncTrigger): Promise<string>;
  finishRun(runId: string, patch: Record<string, unknown>): Promise<void>;
  listDueUserIds(nowIso: string, limit: number): Promise<string[]>;
}

export const AUTO_SYNC_INTERVAL_MS = 2 * 60 * 60 * 1000;
export const MANUAL_SYNC_MIN_INTERVAL_MS = 60 * 1000;
export const SYNC_MAX_PAGES = 10;

export type SyncOutcome =
  | { ok: true; stopReason: StopReason; newMatches: number; pages: number; partial: boolean }
  | {
      ok: false;
      reason:
        "NO_AUTHORIZATION" | "NOT_ACTIVE" | "KEY_UNAVAILABLE" | "DECRYPT_FAILED" | "NO_API_KEY";
    };

/** Pure: the authorization changes implied by how a walk ended. */
export function nextAuthorizationState(
  stop: StopReason,
  consecutiveFailures: number,
  now: number,
): {
  status?: AuthorizationStatus;
  eraseSecret?: boolean;
  success: boolean;
  nextSyncAt: number | null;
  consecutiveFailures: number;
} {
  switch (stop) {
    case "end_of_chain":
      return { success: true, nextSyncAt: now + AUTO_SYNC_INTERVAL_MS, consecutiveFailures: 0 };
    case "page_limit":
    case "time_budget":
      // More history is waiting: continue soon, from the persisted cursor.
      return { success: true, nextSyncAt: now + 5 * 60 * 1000, consecutiveFailures: 0 };
    case "authorization_invalid":
      // Valve refused the code (revoked by the player on Steam or never valid): it is useless,
      // so it is erased; the player must authorize again.
      return {
        status: "invalid",
        eraseSecret: true,
        success: false,
        nextSyncAt: null,
        consecutiveFailures: consecutiveFailures + 1,
      };
    case "invalid_cursor":
    case "expired_initial_code":
      // The resume point is no longer accepted (e.g. older than Valve keeps): a new recent Match
      // Sharing Code is needed. The authorization code itself is kept.
      return {
        status: "cursor_expired",
        success: false,
        nextSyncAt: null,
        consecutiveFailures: consecutiveFailures + 1,
      };
    case "rate_limited":
      return {
        success: false,
        nextSyncAt: now + 30 * 60 * 1000,
        consecutiveFailures: consecutiveFailures + 1,
      };
    case "revoked":
      return { success: false, nextSyncAt: null, consecutiveFailures };
    case "config_error":
    case "provider_error":
    default: {
      const failures = consecutiveFailures + 1;
      const backoff = Math.min(24 * 60, 15 * 2 ** Math.min(failures - 1, 6)) * 60 * 1000;
      return { success: false, nextSyncAt: now + backoff, consecutiveFailures: failures };
    }
  }
}

export interface RunSyncDeps {
  store: SteamStore;
  apiKey: string;
  walk: (opts: WalkOptions) => Promise<WalkResult>;
  env?: (name: string) => string | undefined;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export async function runHistorySync(
  deps: RunSyncDeps,
  input: { userId: string; trigger: SyncTrigger; maxPages?: number; timeBudgetMs?: number },
): Promise<SyncOutcome> {
  const now = deps.now ?? Date.now;
  if (!deps.apiKey) return { ok: false, reason: "NO_API_KEY" };
  const auth = await deps.store.getAuthorization(input.userId);
  if (!auth || !auth.auth_code_ciphertext || !auth.cursor_share_code) {
    return { ok: false, reason: "NO_AUTHORIZATION" };
  }
  if (auth.status !== "active") return { ok: false, reason: "NOT_ACTIVE" };

  let authCode: string;
  try {
    authCode = await decryptAuthCode(
      {
        ciphertext: auth.auth_code_ciphertext,
        iv: auth.auth_code_iv ?? "",
        keyVersion: auth.auth_code_key_version ?? 0,
      } satisfies EncryptedSecret,
      { userId: auth.user_id, steamId64: auth.steam_id64 },
      deps.env,
    );
  } catch (error) {
    const code = error instanceof SteamHistoryCryptoError ? error.code : "DECRYPT_FAILED";
    return { ok: false, reason: code };
  }

  const runId = await deps.store.startRun(input.userId, input.trigger);
  await deps.store.updateAuthorization(input.userId, {
    last_attempt_at: new Date(now()).toISOString(),
  });

  let newMatches = 0;
  const result = await deps.walk({
    apiKey: deps.apiKey,
    steamId64: auth.steam_id64,
    authCode,
    startCode: auth.cursor_share_code,
    maxPages: input.maxPages ?? SYNC_MAX_PAGES,
    timeBudgetMs: input.timeBudgetMs ?? 20_000,
    delayMs: 1_100,
    ...(deps.sleep ? { sleep: deps.sleep } : {}),
    now,
    shouldContinue: async () => {
      const current = await deps.store.getAuthorization(input.userId);
      return current?.status === "active";
    },
    onDiscovered: async (code) => {
      const decoded = decodeShareCode(code);
      if (!decoded) throw new Error("UNDECODABLE_SHARE_CODE");
      const inserted = await deps.store.upsertDiscovered({
        user_id: auth.user_id,
        steam_id64: auth.steam_id64,
        valve_match_id: decoded.matchId,
        share_code: code,
        discovered_via: "history_api",
      });
      if (inserted) newMatches += 1;
      // Only after the match is durable does the resume point move.
      await deps.store.updateAuthorization(input.userId, { cursor_share_code: code });
    },
  });

  const t = now();
  const next = nextAuthorizationState(result.stopReason, auth.consecutive_failures, t);
  const patch: Record<string, unknown> = {
    last_stop_reason: result.stopReason,
    last_new_matches: newMatches,
    consecutive_failures: next.consecutiveFailures,
    next_sync_at: next.nextSyncAt === null ? null : new Date(next.nextSyncAt).toISOString(),
    updated_at: new Date(t).toISOString(),
  };
  if (next.success) patch["last_success_at"] = new Date(t).toISOString();
  if (next.status) patch["status"] = next.status;
  if (next.eraseSecret) {
    patch["auth_code_ciphertext"] = null;
    patch["auth_code_iv"] = null;
    patch["auth_code_key_version"] = null;
  }
  if (result.stopReason !== "revoked") await deps.store.updateAuthorization(input.userId, patch);
  await deps.store.finishRun(runId, {
    finished_at: new Date(t).toISOString(),
    stop_reason: result.stopReason,
    pages: result.pages,
    new_matches: newMatches,
    http_statuses: result.httpStatuses.map((s) => s ?? 0),
  });

  return {
    ok: true,
    stopReason: result.stopReason,
    newMatches,
    pages: result.pages,
    partial: result.partial,
  };
}

/* ------------------------------------------------------------------ service-role store */

interface UntypedQuery {
  select: (columns: string) => UntypedQuery;
  insert: (row: unknown) => UntypedQuery;
  update: (row: unknown) => UntypedQuery;
  eq: (column: string, value: unknown) => UntypedQuery;
  is: (column: string, value: unknown) => UntypedQuery;
  lte: (column: string, value: unknown) => UntypedQuery;
  lt: (column: string, value: unknown) => UntypedQuery;
  not: (column: string, operator: string, value: unknown) => UntypedQuery;
  or: (filter: string) => UntypedQuery;
  order: (column: string, options?: { ascending?: boolean; nullsFirst?: boolean }) => UntypedQuery;
  limit: (n: number) => UntypedQuery;
  maybeSingle: () => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
  single: () => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
  then: PromiseLike<{ data: unknown; error: { code?: string } | null }>["then"];
}
export interface UntypedDb {
  from: (table: string) => UntypedQuery;
}

export function serviceSteamStore(db: UntypedDb): SteamStore {
  return {
    async getAuthorization(userId) {
      const { data, error } = await db
        .from("steam_history_authorizations")
        .select(
          "user_id, steam_id64, auth_code_ciphertext, auth_code_iv, auth_code_key_version, status, cursor_share_code, auto_sync, consecutive_failures",
        )
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw new Error(`STEAM_AUTH_READ_FAILED:${error.code ?? "unknown"}`);
      return (data as AuthorizationRow | null) ?? null;
    },
    async updateAuthorization(userId, patch) {
      const { error } = await db
        .from("steam_history_authorizations")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("user_id", userId);
      if (error) throw new Error(`STEAM_AUTH_WRITE_FAILED:${error.code ?? "unknown"}`);
    },
    async upsertDiscovered(row) {
      const { data: existing, error: readError } = await db
        .from("steam_discovered_matches")
        .select("id, share_code")
        .eq("user_id", row.user_id)
        .eq("valve_match_id", row.valve_match_id)
        .maybeSingle();
      if (readError) throw new Error(`STEAM_MATCH_READ_FAILED:${readError.code ?? "unknown"}`);
      if (existing) {
        const current = existing as { id: string; share_code: string | null };
        if (!current.share_code) {
          const { error } = await db
            .from("steam_discovered_matches")
            .update({ share_code: row.share_code, updated_at: new Date().toISOString() })
            .eq("id", current.id);
          if (error) throw new Error(`STEAM_MATCH_WRITE_FAILED:${error.code ?? "unknown"}`);
        }
        return false;
      }
      const { error } = await db.from("steam_discovered_matches").insert(row);
      // 23505 = a concurrent run inserted it first: still durable, not new for this run.
      if (error && error.code !== "23505") {
        throw new Error(`STEAM_MATCH_WRITE_FAILED:${error.code ?? "unknown"}`);
      }
      return !error;
    },
    async startRun(userId, trigger) {
      const { data, error } = await db
        .from("steam_sync_runs")
        .insert({ user_id: userId, trigger })
        .select("id")
        .single();
      if (error || !data) throw new Error(`STEAM_RUN_WRITE_FAILED:${error?.code ?? "unknown"}`);
      return (data as { id: string }).id;
    },
    async finishRun(runId, patch) {
      await db.from("steam_sync_runs").update(patch).eq("id", runId);
    },
    async listDueUserIds(nowIso, limit) {
      const { data, error } = await db
        .from("steam_history_authorizations")
        .select("user_id")
        .eq("status", "active")
        .eq("auto_sync", true)
        .or(`next_sync_at.is.null,next_sync_at.lte.${nowIso}`)
        .order("next_sync_at", { ascending: true, nullsFirst: true })
        .limit(limit);
      // 42P01 = the Steam auto-import migration is not applied yet: nothing can be due.
      if (error?.code === "42P01") return [];
      if (error) throw new Error(`STEAM_DUE_READ_FAILED:${error.code ?? "unknown"}`);
      return ((data as Array<{ user_id: string }> | null) ?? []).map((r) => r.user_id);
    },
  };
}

/** Feature flag: server env STEAM_AUTOIMPORT_ENABLED === "true" (anything else = OFF). */
export function steamAutoImportFlag(
  env: (name: string) => string | undefined = (n) => process.env[n],
): boolean {
  return (env("STEAM_AUTOIMPORT_ENABLED") ?? "").trim().toLowerCase() === "true";
}

/**
 * Scheduler entry (cron): runs due auto-syncs within a wall-clock budget.
 * Flag ON → every due player. Flag OFF → only players `previewAllowed` accepts (master admins, for
 * production validation before release); without that predicate, nothing runs.
 */
export async function runDueSteamAutoSyncs(
  deps: Omit<RunSyncDeps, "store"> & {
    store: SteamStore;
    previewAllowed?: (userId: string) => Promise<boolean>;
  },
  budgetMs: number,
  limit = 3,
): Promise<{ ran: number; skipped: "flag_off" | null }> {
  const flag = steamAutoImportFlag(deps.env);
  if (!flag && !deps.previewAllowed) return { ran: 0, skipped: "flag_off" };
  const now = deps.now ?? Date.now;
  const started = now();
  const due = await deps.store.listDueUserIds(new Date(started).toISOString(), limit);
  let ran = 0;
  for (const userId of due) {
    if (!flag && !(await deps.previewAllowed!(userId).catch(() => false))) continue;
    const left = budgetMs - (now() - started);
    if (left < 4_000) break;
    await runHistorySync(deps, {
      userId,
      trigger: "scheduled",
      maxPages: 5,
      timeBudgetMs: left - 1_000,
    }).catch(() => undefined);
    ran += 1;
  }
  return { ran, skipped: null };
}
