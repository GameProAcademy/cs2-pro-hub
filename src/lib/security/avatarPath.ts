/**
 * The only avatar object a profile may point to: `<user id>/avatar.webp` (see `avatarPathFor` in
 * src/lib/avatar.ts). Server code signs avatars with the service role, so it must never sign a
 * path taken from user-editable data without checking it belongs to that user.
 */
export function ownAvatarPath(userId: string): string {
  return `${userId}/avatar.webp`;
}
