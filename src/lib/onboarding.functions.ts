/**
 * ONBOARDING 1.0 — the server-side activation state. The gate, the setup and the dock all read
 * THIS (React Query key `ACTIVATION_QUERY_KEY`); nothing on the client can mark an account active.
 *
 * Inputs, all read with the caller's own session (RLS):
 *  - `profiles.created_at` (players cannot change it: trigger `guard_profile_role`);
 *  - `is_admin_master` (same security-definer RPC as the admin area);
 *  - the player's overview (`loadPlayerOverview`, same matches the Matches page lists);
 *  - linked accounts (`loadCoachExternalAccounts`: Steam CONFIRMED only through OpenID).
 * Nothing is stored: the decision is recomputed on every call, so it cannot drift from the data.
 */
import { createServerFn } from "@tanstack/react-start";

import { ONBOARDING_GATE_EFFECTIVE_AT, REQUIRED_VALID_MATCHES } from "@/config/onboarding";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { loadCoachExternalAccounts } from "@/lib/coach/steamContext";
import type { ExternalLinkState } from "@/lib/identity/linkState";
import { isProvenLink } from "@/lib/identity/linkState";
import { decideActivation, type ActivationReason } from "@/lib/onboarding/activation";
import { loadPlayerOverview } from "@/lib/playerData.functions";

export const ACTIVATION_QUERY_KEY = ["onboarding", "activation"] as const;

export interface ActivationState {
  activated: boolean;
  reason: ActivationReason;
  required: number;
  validMatches: number;
  /** The counted matches (own, demo, unique) — map and date only, newest first, at most 3. */
  counted: Array<{ matchId: string; map: string | null; playedAt: string }>;
  steam: { linked: boolean; state: ExternalLinkState | "UNKNOWN" };
  faceit: { linked: boolean; state: ExternalLinkState | "UNKNOWN" };
}

export const getActivationState = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ActivationState> => {
    const { supabase, userId } = context;
    const [profile, admin, overview, player] = await Promise.all([
      supabase.from("profiles").select("created_at").eq("id", userId).maybeSingle(),
      supabase.rpc("is_admin_master", { _user_id: userId }),
      // A failed overview read must not lock out a grandfathered / admin account (decided below).
      loadPlayerOverview(supabase, userId).catch(() => null),
      supabase.from("player_profiles").select("id").eq("user_id", userId).maybeSingle(),
    ]);
    // A failed profile read is an infrastructure problem: surface it (the gate fails closed by
    // showing an error state, never by unlocking).
    if (profile.error) throw new Error("ACTIVATION_PROFILE_READ_FAILED");
    const matches = overview?.matches ?? [];
    const decision = decideActivation({
      accountCreatedAt: profile.data?.created_at ?? null,
      gateEffectiveAt: ONBOARDING_GATE_EFFECTIVE_AT,
      isAdmin: admin.error ? false : admin.data === true,
      matches,
      required: REQUIRED_VALID_MATCHES,
    });
    // Without the overview a new account cannot be judged: error state (retry), never unlock.
    if (!overview && !decision.activated) throw new Error("ACTIVATION_MATCHES_READ_FAILED");
    const accounts = player.data?.id
      ? await loadCoachExternalAccounts(supabase as never, player.data.id).catch(() => null)
      : null;
    const seen = new Set<string>();
    const counted = matches
      .filter((m) => m.source === "demo" && !seen.has(m.matchId) && seen.add(m.matchId))
      .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
      .slice(0, decision.required)
      .map((m) => ({ matchId: m.matchId, map: m.map, playedAt: m.playedAt }));
    const steamState = accounts?.steam.state ?? "UNKNOWN";
    const faceitState = accounts?.faceit.state ?? "UNKNOWN";
    return {
      ...decision,
      counted,
      steam: {
        linked: accounts?.steam.identity === "CONFIRMED",
        state: steamState,
      },
      faceit: {
        linked: faceitState !== "UNKNOWN" && isProvenLink(faceitState),
        state: faceitState,
      },
    };
  });
