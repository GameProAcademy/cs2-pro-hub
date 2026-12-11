/**
 * PX 2.0: the ONE rule for the player's displayed nickname (Dashboard greeting, sidebar account
 * footer). In-game nickname from the player profile first, then the account's nickname. Never the
 * e-mail, the SteamID64 or an internal / public id. Null when there is none: callers show a
 * friendly fallback. The nick is a name — it is never translated.
 */
export function canonicalNick(
  player: { nickname?: string | null } | null | undefined,
  account: { nickname?: string | null } | null | undefined,
): string | null {
  return player?.nickname?.trim() || account?.nickname?.trim() || null;
}
