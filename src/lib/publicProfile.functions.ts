/**
 * VGL 5.0 — public player profile endpoints.
 *
 * getPublicProfile (no session needed): resolves a public id with the service role ONLY when the
 * owner made the profile public, then builds the whitelisted view (`buildPublicProfile`) from the
 * same loaders and pure functions the owner's own pages use. A private profile and an id that
 * does not exist get the SAME answer ("NOT_FOUND"), so the endpoint cannot be used to learn
 * which ids exist or who is private. Ids are random (6 chars, ~30 bits; Mission 2).
 *
 * getMyPublicProfileSettings / setMyPublicProfile: the signed-in owner reads their own id and
 * toggles visibility under their own session (RLS: player_profiles_rw). The id itself can never
 * be changed from the browser (database trigger).
 */
import { ownAvatarPath } from "@/lib/security/avatarPath";
import { createServerFn } from "@tanstack/react-start";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";

import {
  buildPublicProfile,
  normalizePublicId,
  publicWeaponIdentity,
  type PublicProfile,
  type PublicWeaponIdentity,
} from "./publicProfile/publicProfile";
import {
  publicConnectedAccounts,
  type ConnectionRow,
  type IdentityRow,
} from "./publicProfile/connectedAccounts";

export type PublicProfileResult =
  { state: "OK"; profile: PublicProfile } | { state: "NOT_FOUND" | "INVALID_ID" };

export const getPublicProfile = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => ({
    publicId: normalizePublicId((input as { publicId?: unknown } | null)?.publicId),
  }))
  .handler(async ({ data }): Promise<PublicProfileResult> => {
    if (!data.publicId) return { state: "INVALID_ID" };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;
    // The id is the GamePro ID (exact, case-sensitive). Older ids (aliases, upper case) and the
    // XXXXX-XXXXX format resolve to the same profile; the profile then carries the CURRENT id and
    // the page moves the address to it.
    const { data: ownerId } = await db.rpc("resolve_player_public_id", { _input: data.publicId });
    const { data: player, error } =
      typeof ownerId === "string"
        ? await db
            .from("player_profiles")
            .select(
              "id, user_id, nickname, country, main_platform, role, team, public_id, public_profile",
            )
            .eq("user_id", ownerId)
            .eq("public_profile", true)
            .maybeSingle()
        : { data: null, error: null };
    if (error || !player) return { state: "NOT_FOUND" };

    const [{ loadPlayerOverview, loadPlayerDna }, { buildProScore }, { asRealPlayerDna }] =
      await Promise.all([
        import("@/lib/playerData.functions"),
        import("@/lib/proScore"),
        import("@/lib/playerDnaV3"),
      ]);
    // The same loaders as the owner's own pages, scoped explicitly to that player's user id.
    const [overview, dna, account, membership, connections, identities, gcLink] = await Promise.all(
      [
        loadPlayerOverview(db, player.user_id),
        loadPlayerDna(db, player.user_id),
        db.from("profiles").select("avatar_url, nickname").eq("id", player.user_id).maybeSingle(),
        // CS2 PRO TIMES: the official association replaces the free-text team. Shown only when the
        // member allows it and the team is active; a member who hides it shows no team at all.
        db
          .from("team_members")
          .select("show_publicly, team:teams(name, status)")
          .eq("user_id", player.user_id)
          .is("left_at", null)
          .maybeSingle(),
        // UX 1.1: which accounts are connected — booleans only, never an id, name or link.
        db
          .from("player_connections")
          .select("source, connection_type, status")
          .eq("player_id", player.id),
        db
          .from("player_identities")
          .select("platform, identity_status, is_verified")
          .eq("player_id", player.id),
        // Gamers Club: only whether a link was declared; the link itself never leaves the server.
        db
          .from("player_profiles")
          .select("gamersclub_profile_url")
          .eq("id", player.id)
          .maybeSingle(),
      ],
    );
    const official = membership?.data as
      { show_publicly: boolean; team: { name: string; status: string } | null } | null | undefined;
    const publicTeam: string | null = official
      ? official.show_publicly && official.team?.status === "active"
        ? official.team.name
        : null
      : (player.team ?? null);
    // VGL 6.0: weapon identity from the owner's own demo matches (whitelisted). A failure here
    // never hides the rest of the public profile.
    let weapons: PublicWeaponIdentity | null = null;
    try {
      const [{ loadArsenalPayload, decodeKills, decodeUsage }, { buildArsenal }] =
        await Promise.all([import("@/lib/arsenal/transport"), import("@/lib/arsenal/arsenal")]);
      const payload = await loadArsenalPayload(db, player.user_id);
      if (payload)
        weapons = publicWeaponIdentity(
          buildArsenal(payload.metas, decodeKills(payload.k), decodeUsage(payload.u)),
        );
    } catch {
      weapons = null;
    }
    let avatarUrl: string | null = null;
    const avatar: unknown = account.data?.avatar_url;
    // Security Hardening 1.0: only the profile owner's own file is ever signed (the column is also
    // constrained in the database); any other value is ignored, never signed with the service role.
    if (typeof avatar === "string" && avatar === ownAvatarPath(player.user_id)) {
      const { compatSignedUrl } = await import("@/lib/storage/storageCompat.server");
      const signed = await compatSignedUrl(db, "avatars", avatar, 60 * 10);
      avatarUrl = signed.data?.signedUrl ?? null;
    }
    return {
      state: "OK",
      profile: buildPublicProfile({
        identity: {
          publicId: player.public_id,
          nickname: player.nickname ?? account.data?.nickname ?? null,
          country: player.country,
          platform: player.main_platform,
          role: player.role,
          team: publicTeam,
          avatarUrl,
          connected: publicConnectedAccounts(
            (connections?.data ?? []) as ConnectionRow[],
            (identities?.data ?? []) as IdentityRow[],
            (gcLink?.data?.gamersclub_profile_url as string | null | undefined) ?? null,
          ),
        },
        matches: overview.matches,
        score: buildProScore(dna.rows),
        dna: asRealPlayerDna(dna.dnaV3),
        weapons,
      }),
    };
  });

export interface PublicProfileSettings {
  hasPlayer: boolean;
  publicId: string | null;
  isPublic: boolean;
}

export const getMyPublicProfileSettings = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<PublicProfileSettings> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = context.supabase as any;
    const { data } = await db
      .from("player_profiles")
      .select("public_id, public_profile")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!data) return { hasPlayer: false, publicId: null, isPublic: false };
    return {
      hasPlayer: true,
      publicId: data.public_id ?? null,
      isPublic: data.public_profile === true,
    };
  });

export const setMyPublicProfile = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => ({
    isPublic: (input as { isPublic?: unknown } | null)?.isPublic === true,
  }))
  .handler(async ({ context, data }): Promise<PublicProfileSettings> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = context.supabase as any;
    const { data: rows, error } = await db
      .from("player_profiles")
      .update({ public_profile: data.isPublic })
      .eq("user_id", context.userId)
      .select("public_id, public_profile");
    if (error || !rows?.length) throw new Error("PUBLIC_PROFILE_UPDATE_FAILED");
    return {
      hasPlayer: true,
      publicId: rows[0].public_id,
      isPublic: rows[0].public_profile === true,
    };
  });
