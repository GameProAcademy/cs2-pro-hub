/**
 * UX 1.1 — the identity a team sees on its player cards (scout, tryouts, applications): the
 * canonical nick (`canonicalNick`: in-game nick, then the account nick) and the profile photo.
 *
 * Product rule (owner, 2026-12-11): inside the platform, a team that is recruiting always sees the
 * nick and the photo of the players on its cards, whether or not their public page is on. Only
 * those two fields leave the server — never the e-mail, SteamID, account id or storage path.
 * The photo follows the existing avatar rule: only the player's own uploaded file
 * (`<user id>/avatar.webp`) is signed, for 10 minutes; anything else is ignored.
 */
import { canonicalNick } from "@/lib/playerNick";
import { ownAvatarPath } from "@/lib/security/avatarPath";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface PlayerIdentity {
  /** Canonical nick; empty when the player has none (the card shows a friendly fallback). */
  nickname: string;
  avatarUrl: string | null;
}

export async function loadPlayerIdentities(
  admin: Db,
  userIds: string[],
): Promise<Map<string, PlayerIdentity>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  const out = new Map<string, PlayerIdentity>();
  if (!ids.length) return out;
  const [{ data: players }, { data: accounts }] = await Promise.all([
    admin.from("player_profiles").select("user_id, nickname").in("user_id", ids),
    admin.from("profiles").select("id, nickname, avatar_url").in("id", ids),
  ]);
  const playerNick = new Map(
    ((players ?? []) as Array<{ user_id: string; nickname: string | null }>).map((p) => [
      p.user_id,
      p.nickname,
    ]),
  );
  const account = new Map(
    (
      (accounts ?? []) as Array<{ id: string; nickname: string | null; avatar_url: string | null }>
    ).map((a) => [a.id, a]),
  );
  await Promise.all(
    ids.map(async (id) => {
      const a = account.get(id);
      let avatarUrl: string | null = null;
      if (a?.avatar_url && a.avatar_url === ownAvatarPath(id)) {
        const { compatSignedUrl } = await import("@/lib/storage/storageCompat.server");
        const signed = await compatSignedUrl(admin, "avatars", a.avatar_url, 600).catch(() => null);
        avatarUrl = signed?.data?.signedUrl ?? null;
      }
      out.set(id, {
        nickname: canonicalNick({ nickname: playerNick.get(id) ?? null }, a ?? null) ?? "",
        avatarUrl,
      });
    }),
  );
  return out;
}
