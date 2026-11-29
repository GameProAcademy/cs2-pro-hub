/**
 * VGL 6.0 — loads the caller's Arsenal for the AI Coach. Server only.
 *
 * Reads through the CALLER's client (RLS: `owns_canonical_match`) with the same transport as
 * /arsenal (`loadArsenalPayload` → arsenal_kill_rows / arsenal_usage_rows), then keeps only the
 * compact coach-arsenal-v1 summary. The summary (never the event rows) is cached per user id for
 * a few minutes so consecutive Coach messages do not re-read the events; the key is the
 * authenticated user id, so one player's summary can never answer another player's message.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { decodeKills, decodeUsage, loadArsenalPayload } from "@/lib/arsenal/transport";
import { buildCoachArsenal, type CoachArsenal } from "@/lib/coach/coachArsenal";

export const COACH_ARSENAL_CACHE_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 500;
const cache = new Map<string, { at: number; value: CoachArsenal | null }>();

/** Test hook. */
export function clearCoachArsenalCache() {
  cache.clear();
}

export async function loadCoachArsenal(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: SupabaseClient<any>,
  userId: string,
  now: number = Date.now(),
): Promise<CoachArsenal | null> {
  const hit = cache.get(userId);
  if (hit && now - hit.at < COACH_ARSENAL_CACHE_MS) return hit.value;
  const payload = await loadArsenalPayload(db, userId);
  const value = payload
    ? buildCoachArsenal({
        metas: payload.metas,
        kills: decodeKills(payload.k),
        usage: decodeUsage(payload.u),
        matchesWithoutDemo: payload.importedMatches,
        capped: payload.capped > 0,
      })
    : null;
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
  cache.set(userId, { at: now, value });
  return value;
}
