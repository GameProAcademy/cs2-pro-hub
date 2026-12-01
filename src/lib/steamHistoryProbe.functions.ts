/**
 * STEAM AUTO-IMPORT — Phase 1 proof harness (master admin only, persists NOTHING).
 *
 * Lets the owner prove `GetNextMatchSharingCode` with HIS OWN verified Steam account before any
 * schema, secret or worker exists: he types his Game Authentication Code and a recent Match
 * Sharing Code into an admin form; the server walks at most a few links of the chain and returns a
 * redacted report (HTTP statuses, stop reason, masked codes, decoded match ids).
 *
 * Guarantees:
 *  - fail-closed `is_admin_master`, then the caller's OWN `readVerifiedSteamId64` (OpenID-proven);
 *    no SteamID is accepted from the browser, so a code can only be tested against its owner;
 *  - the Game Authentication Code lives only in this request's memory: not stored, not logged,
 *    not echoed (the report never contains it), not put into errors;
 *  - the Steam Web API key is the server env STEAM_WEB_API_KEY (never asked from anyone);
 *  - nothing is written to the database or storage; no demo is requested or downloaded.
 */
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readVerifiedSteamId64 } from "@/lib/identity/verifiedSteam";
import { ownPlayerIds } from "@/lib/playerData.functions";
import { AUTH_CODE_RE } from "@/lib/steam/autoimport/historyApi.server";
import { decodeShareCode, isShareCode, maskShareCode } from "@/lib/steam/autoimport/shareCode";

export const PROBE_MAX_PAGES = 5;

export interface SteamHistoryProbeInput {
  authCode: string;
  knownCode: string;
  maxPages: number;
}

export interface SteamHistoryProbeReport {
  ok: boolean;
  /** Why the probe could not run (no call to Valve was made). */
  blocked?: "NOT_ADMIN" | "NO_VERIFIED_STEAM" | "NO_API_KEY" | "INVALID_INPUT";
  /** Last 4 digits only. */
  steamIdSuffix?: string;
  start?: { masked: string; matchId: string | null };
  discovered?: Array<{ masked: string; matchId: string; reservationId: string; tvPort: number }>;
  stopReason?: string;
  partial?: boolean;
  httpStatuses?: Array<number | null>;
  durationMs?: number;
}

export function validateProbeInput(
  input: unknown,
): { ok: true; value: SteamHistoryProbeInput } | { ok: false } {
  const v = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const authCode = typeof v["authCode"] === "string" ? v["authCode"].trim() : "";
  const knownCode = typeof v["knownCode"] === "string" ? v["knownCode"].trim() : "";
  const maxPages = typeof v["maxPages"] === "number" ? Math.floor(v["maxPages"]) : 1;
  if (!AUTH_CODE_RE.test(authCode) || !isShareCode(knownCode)) return { ok: false };
  return {
    ok: true,
    value: { authCode, knownCode, maxPages: Math.min(PROBE_MAX_PAGES, Math.max(1, maxPages)) },
  };
}

export const probeSteamMatchHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => input)
  .handler(async ({ context, data }): Promise<SteamHistoryProbeReport> => {
    const { data: isMaster } = await context.supabase.rpc("is_admin_master", {
      _user_id: context.userId,
    });
    if (!isMaster) return { ok: false, blocked: "NOT_ADMIN" };
    const parsed = validateProbeInput(data);
    if (!parsed.ok) return { ok: false, blocked: "INVALID_INPUT" };

    const playerIds = await ownPlayerIds(context.supabase, context.userId, "STEAM_PROBE");
    let steamId64: string | null = null;
    for (const id of playerIds) {
      steamId64 = await readVerifiedSteamId64(context.supabase, id);
      if (steamId64) break;
    }
    if (!steamId64) return { ok: false, blocked: "NO_VERIFIED_STEAM" };

    const apiKey = (process.env["STEAM_WEB_API_KEY"] ?? "").trim();
    if (!apiKey) return { ok: false, blocked: "NO_API_KEY" };

    const { walkHistory } = await import("@/lib/steam/autoimport/historyApi.server");
    const started = Date.now();
    const result = await walkHistory({
      apiKey,
      steamId64,
      authCode: parsed.value.authCode,
      startCode: parsed.value.knownCode,
      startIsInitialCode: true,
      maxPages: parsed.value.maxPages,
      timeBudgetMs: 25_000,
      delayMs: 1_100,
      onDiscovered: async () => {}, // probe: nothing is persisted
    });
    return {
      ok: true,
      steamIdSuffix: steamId64.slice(-4),
      start: {
        masked: maskShareCode(parsed.value.knownCode),
        matchId: decodeShareCode(parsed.value.knownCode)?.matchId ?? null,
      },
      discovered: result.discovered.map((c) => ({
        masked: maskShareCode(c),
        ...decodeShareCode(c)!,
      })),
      stopReason: result.stopReason,
      partial: result.partial,
      httpStatuses: result.httpStatuses,
      durationMs: Date.now() - started,
    };
  });
