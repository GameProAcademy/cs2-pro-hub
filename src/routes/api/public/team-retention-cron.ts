/**
 * CS2 PRO TIMES — retention (T7): deletes media of teams purged 30 days after dissolution.
 *
 * The database purge itself runs hourly in pg_cron (`team_retention_run`). This endpoint is
 * called by the native scheduler with the same bearer secret as the pipeline cron (auth helper
 * reused; the demo pipeline is NOT involved). It runs the purge again (idempotent) and removes
 * the queued Storage objects of `team-media`. No PII is returned: only counts.
 */
import { createFileRoute } from "@tanstack/react-router";

import { authenticatePipelineCronRequest } from "@/integrations/supabase/pipeline-cron-auth.server";

const BATCH = 100;

export const Route = createFileRoute("/api/public/team-retention-cron")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authenticatePipelineCronRequest(request);
        if (unauthorized) return unauthorized;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const db = supabaseAdmin as any;
        const purge = await db.rpc("team_retention_run", { _limit: 50 });
        const { data: queued } = await db
          .from("team_media_purge_queue")
          .select("path, attempts")
          .lt("attempts", 10)
          .order("queued_at")
          .limit(BATCH);
        const paths = ((queued ?? []) as Array<{ path: string; attempts: number }>).map(
          (q) => q.path,
        );
        let removed = 0;
        let failed = 0;
        if (paths.length) {
          const { compatRemove } = await import("@/lib/storage/storageCompat.server");
          const { error } = await compatRemove(db, "team-media", paths);
          if (error) {
            failed = paths.length;
            for (const q of (queued ?? []) as Array<{ path: string; attempts: number }>)
              await db
                .from("team_media_purge_queue")
                .update({ attempts: q.attempts + 1 })
                .eq("path", q.path);
          } else {
            removed = paths.length;
            await db.from("team_media_purge_queue").delete().in("path", paths);
          }
        }
        // W7: on R2, also remove the whole `team-media/<teamId>/` prefix of recently purged teams
        // (replaced images are not in storage.objects there, so the SQL queue cannot find them).
        const { purgeTeamMediaPrefixes } = await import("@/lib/team/teamMediaPurge.server");
        const { compatRemovePrefixR2 } = await import("@/lib/storage/storageCompat.server");
        const prefixes = await purgeTeamMediaPrefixes(
          {
            purgedTeamIds: async (since, limit) => {
              const { data } = await db
                .from("teams")
                .select("id")
                .eq("status", "purged")
                .gte("purged_at", since)
                .order("purged_at")
                .limit(limit);
              return ((data ?? []) as Array<{ id: string }>).map((t) => t.id);
            },
          },
          compatRemovePrefixR2,
        ).catch(() => ({ teams: 0, removed: 0, failed: 1, skipped: false }));
        return Response.json({
          ok: !purge.error,
          purged: (purge.data as { purged?: number } | null)?.purged ?? 0,
          mediaRemoved: removed,
          mediaFailed: failed,
          mediaPrefixRemoved: prefixes.removed,
          mediaPrefixFailed: prefixes.failed,
        });
      },
    },
  },
});
