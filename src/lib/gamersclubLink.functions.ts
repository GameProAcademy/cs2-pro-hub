/**
 * VGL 5.2 (12): the Gamers Club public profile link declared by the player.
 *
 * Read and written under the owner's own session (RLS player_profiles_rw). The server re-runs the
 * same pure parser as the browser and stores only its canonical URL; anything else is refused.
 * This is a declaration shown back to the player — never an identity, never used to attach
 * matches, never shown on the public profile.
 */
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { parseGamersClubProfileUrl } from "@/lib/gamersclub/gamersclub.url";

export interface GamersClubLinkView {
  hasPlayer: boolean;
  url: string | null;
  setAt: string | null;
}

export type SetGamersClubLinkResult =
  { ok: true; view: GamersClubLinkView } | { ok: false; error: string };

export const getMyGamersClubLink = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<GamersClubLinkView> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = context.supabase as any;
    const { data, error } = await db
      .from("player_profiles")
      .select("gamersclub_profile_url, gamersclub_profile_url_set_at")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (error) throw new Error("GAMERS_CLUB_LINK_READ_FAILED");
    if (!data) return { hasPlayer: false, url: null, setAt: null };
    return {
      hasPlayer: true,
      url: data.gamersclub_profile_url ?? null,
      setAt: data.gamersclub_profile_url_set_at ?? null,
    };
  });

export const setMyGamersClubLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => {
    const raw = (input as { url?: unknown } | null)?.url;
    return { url: typeof raw === "string" ? raw.slice(0, 2048) : null };
  })
  .handler(async ({ context, data }): Promise<SetGamersClubLinkResult> => {
    let canonical: string | null = null;
    if (data.url !== null && data.url.trim() !== "") {
      const parsed = parseGamersClubProfileUrl(data.url);
      if (!parsed.ok) return { ok: false, error: parsed.error };
      canonical = parsed.profile.canonicalProfileUrl;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = context.supabase as any;
    const { data: rows, error } = await db
      .from("player_profiles")
      .update({
        gamersclub_profile_url: canonical,
        gamersclub_profile_url_set_at: canonical ? new Date().toISOString() : null,
      })
      .eq("user_id", context.userId)
      .select("gamersclub_profile_url, gamersclub_profile_url_set_at");
    if (error) return { ok: false, error: "GAMERS_CLUB_LINK_SAVE_FAILED" };
    if (!rows?.length) return { ok: false, error: "NO_PLAYER" };
    return {
      ok: true,
      view: {
        hasPlayer: true,
        url: rows[0].gamersclub_profile_url ?? null,
        setAt: rows[0].gamersclub_profile_url_set_at ?? null,
      },
    };
  });
