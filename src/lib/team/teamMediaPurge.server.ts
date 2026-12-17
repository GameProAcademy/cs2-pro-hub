/**
 * W7 — media of purged teams in R2 (SERVER ONLY).
 *
 * `team_retention_run` finds a team's extra media in `storage.objects`, which is empty once media
 * lives in R2; only the current logo/banner reach the purge queue, so replaced images whose removal
 * failed would stay under `team-media/<teamId>/` forever. This removes the whole prefix of every
 * team purged in the last `windowDays` (idempotent: an empty prefix costs one list call).
 * Not on R2 (Lovable Storage) → `removePrefix` returns null and nothing happens.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PurgedTeamsSource {
  purgedTeamIds(sinceIso: string, limit: number): Promise<string[]>;
}

export async function purgeTeamMediaPrefixes(
  source: PurgedTeamsSource,
  removePrefix: (bucket: string, prefix: string) => Promise<number | null>,
  now: Date = new Date(),
  windowDays = 7,
  limit = 50,
): Promise<{ teams: number; removed: number; failed: number; skipped: boolean }> {
  const since = new Date(now.getTime() - windowDays * 86_400_000).toISOString();
  const ids = (await source.purgedTeamIds(since, limit)).filter((id) => UUID.test(id));
  let removed = 0;
  let failed = 0;
  for (const id of ids) {
    try {
      const n = await removePrefix("team-media", id);
      if (n === null) return { teams: ids.length, removed, failed, skipped: true };
      removed += n;
    } catch {
      failed += 1;
    }
  }
  return { teams: ids.length, removed, failed, skipped: false };
}
