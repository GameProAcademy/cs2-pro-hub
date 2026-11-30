/**
 * Coach Identity — "Meu Treinador" (coach-identity-v1): read, save and reset the caller's coach
 * character and temperament.
 *
 * Same pattern as coachSession.functions: the caller's own Supabase session
 * (`requireSupabaseAuth`), the player resolved server-side from the caller's RLS-scoped
 * `player_profiles` row, ids validated against the whitelists (and again by the table CHECKs),
 * RLS `coach_identity_own` (owns_player). The service role is never used.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import {
  COACH_IDENTITY_ENABLED,
  COACH_IDENTITY_VERSION,
  identityFrom,
  identityFromRow,
  type CoachIdentity,
} from "@/lib/coach/identity/coachIdentity";
import { ownPlayerIds } from "@/lib/playerData.functions";

type Db = SupabaseClient<Database>;
// coach_identity is added by a manual migration and is not in the generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = SupabaseClient<any>;

export interface CoachIdentityState {
  /** False when the feature is off or the table is not migrated (the UI hides "Meu Treinador"). */
  available: boolean;
  /** The saved identity, or null = the default CS2 PRO Coach. */
  identity: CoachIdentity | null;
}

const UNAVAILABLE: CoachIdentityState = { available: false, identity: null };
const missingTable = (code: string | undefined) => code === "42P01" || code === "PGRST205";

async function onePlayer(db: Db, userId: string): Promise<string | null> {
  const ids = await ownPlayerIds(db, userId, "COACH");
  return ids.length === 1 ? ids[0]! : null;
}

/** The caller's identity (RLS: own row only). Unknown ids in a row are ignored (null). */
export async function loadCoachIdentity(db: Db, playerId: string): Promise<CoachIdentityState> {
  if (!COACH_IDENTITY_ENABLED) return UNAVAILABLE;
  const { data, error } = await (db as unknown as AnyDb)
    .from("coach_identity")
    .select("persona, temperament, version")
    .eq("player_id", playerId)
    .maybeSingle();
  if (error && missingTable(error.code)) return UNAVAILABLE;
  if (error) throw new Error(`COACH_IDENTITY_READ_FAILED:${error.code ?? "unknown"}`);
  return { available: true, identity: identityFromRow(data) };
}

export const getCoachIdentity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CoachIdentityState> => {
    const playerId = await onePlayer(context.supabase, context.userId);
    if (!playerId) return UNAVAILABLE;
    return loadCoachIdentity(context.supabase, playerId);
  });

export const saveCoachIdentity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => identityFrom(input))
  .handler(
    async ({
      context,
      data,
    }): Promise<{
      ok: boolean;
      error?: "INVALID" | "NO_PLAYER" | "UNAVAILABLE";
      state: CoachIdentityState;
    }> => {
      if (!data.ok) return { ok: false, error: "INVALID", state: UNAVAILABLE };
      if (!COACH_IDENTITY_ENABLED) return { ok: false, error: "UNAVAILABLE", state: UNAVAILABLE };
      const db = context.supabase;
      const playerId = await onePlayer(db, context.userId);
      if (!playerId) return { ok: false, error: "NO_PLAYER", state: UNAVAILABLE };
      const { error } = await (db as unknown as AnyDb).from("coach_identity").upsert(
        {
          player_id: playerId,
          persona: data.persona,
          temperament: data.temperament,
          version: COACH_IDENTITY_VERSION,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "player_id" },
      );
      if (error && missingTable(error.code))
        return { ok: false, error: "UNAVAILABLE", state: UNAVAILABLE };
      if (error) throw new Error(`COACH_IDENTITY_WRITE_FAILED:${error.code ?? "unknown"}`);
      return { ok: true, state: await loadCoachIdentity(db, playerId) };
    },
  );

/** Back to the default CS2 PRO Coach (conversations and history are untouched). */
export const resetCoachIdentity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ ok: boolean }> => {
    const playerId = await onePlayer(context.supabase, context.userId);
    if (!playerId) return { ok: false };
    const { error } = await (context.supabase as unknown as AnyDb)
      .from("coach_identity")
      .delete()
      .eq("player_id", playerId);
    if (error && !missingTable(error.code))
      throw new Error(`COACH_IDENTITY_DELETE_FAILED:${error.code ?? "unknown"}`);
    return { ok: true };
  });
