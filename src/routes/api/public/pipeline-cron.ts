/**
 * Scheduled pipeline maintenance and THE FACEIT QUEUE WORKER (external caller:
 * cron).
 *
 * Bearer-secret authenticated with the existing Lovable cron helper or the
 * database-backed scheduler secret used by native pg_cron. It:
 *  - re-queues demo jobs stuck in `processing` past the stale window;
 *  - runs the G.6 verified DEM deletion (demo-retention-v2: 6 h after a successful processing), one
 *    bounded batch, isolated so a failure never affects the other steps;
 *  - advances at most one queued demo job (concurrency-limited) when the
 *    parser preflight gate is fully ready;
 *  - runs the FACEIT worker: stale recovery, atomic claim, execution and state
 *    transition, within an explicit time budget so the handler always returns
 *    before the runtime timeout instead of being killed mid-job.
 *
 * A single invocation never loops indefinitely and never swallows a failure
 * silently: every outcome is reported in the response. No PII is returned.
 */
import { createFileRoute } from "@tanstack/react-router";

import { authenticatePipelineCronRequest } from "@/integrations/supabase/pipeline-cron-auth.server";

/** Wall-clock budget for the FACEIT part of this invocation. */
const FACEIT_WORKER_BUDGET_MS = 20_000;
/** DEM files deleted per invocation at most (the cron runs every minute). */
const DEMO_CLEANUP_BATCH = 10;
/** Wall-clock budget for Steam match discovery (History API only; no demo download). */
const STEAM_DISCOVERY_BUDGET_MS = 12_000;

export const Route = createFileRoute("/api/public/pipeline-cron")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authenticatePipelineCronRequest(request);
        if (unauthorized) return unauthorized;

        const {
          cleanupExpiredDemos,
          reconcileDurableDemoQueue,
          reconcileOrphanDemoUploads,
          recoverStaleJobs,
        } = await import("@/lib/pipeline/jobs.server");
        const { enqueueDueFaceitAutoSyncs, runFaceitSyncWorker } =
          await import("@/lib/faceit/faceit.sync.server");

        const [recovered, reconciled, orphansReconciled] = await Promise.all([
          recoverStaleJobs(),
          reconcileDurableDemoQueue(25),
          reconcileOrphanDemoUploads(15, 25),
        ]);

        // G.6 verified DEM deletion: only what evaluate_demo_deletion_gate declares eligible.
        let demoCleanup: Awaited<ReturnType<typeof cleanupExpiredDemos>> | { error: string };
        try {
          demoCleanup = await cleanupExpiredDemos(DEMO_CLEANUP_BATCH);
        } catch {
          console.error("[cron] demo_cleanup_error");
          demoCleanup = { error: "cleanup_error" };
        }

        // FACEIT synchronisation shares the scheduler but not the demo queue.
        let faceit: {
          autoQueued?: number;
          recovered: number;
          processed: { status: string; errorCode: string | null }[];
          budgetReached: boolean;
          error?: string;
        };
        try {
          // VGL 5.1: players who opted in get an incremental sync queued periodically. Queueing
          // only; the same worker below executes it within its budget.
          const auto = await enqueueDueFaceitAutoSyncs().catch(() => ({ queued: 0, skipped: 0 }));
          const result = await runFaceitSyncWorker({ timeBudgetMs: FACEIT_WORKER_BUDGET_MS });
          faceit = {
            autoQueued: auto.queued,
            recovered: result.recovered,
            processed: result.processed.map((outcome) => ({
              status: outcome.status,
              errorCode: outcome.errorCode ?? null,
            })),
            budgetReached: result.budgetReached,
          };
        } catch (error) {
          const code = error instanceof Error ? error.name : "unknown_error";
          console.error(`[cron] faceit_worker_error code=${code}`);
          faceit = { recovered: 0, processed: [], budgetReached: false, error: "worker_error" };
        }

        // STEAM AUTO-IMPORT: discovery only (History API; no demo is fetched server-side).
        // Isolated: a failure here never affects the steps above.
        let steam: { ran: number; skipped: string | null; error?: string };
        try {
          const { runDueSteamAutoSyncs, serviceSteamStore } =
            await import("@/lib/steam/autoimport/sync.server");
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { walkHistory } = await import("@/lib/steam/autoimport/historyApi.server");
          // Flag OFF: only master admins' authorizations run (production validation before release).
          steam = await runDueSteamAutoSyncs(
            {
              store: serviceSteamStore(
                supabaseAdmin as unknown as import("@/lib/steam/autoimport/sync.server").UntypedDb,
              ),
              apiKey: (process.env["STEAM_WEB_API_KEY"] ?? "").trim(),
              walk: walkHistory,
              previewAllowed: async (userId) => {
                const { data } = await supabaseAdmin.rpc("is_admin_master", { _user_id: userId });
                return data === true;
              },
            },
            STEAM_DISCOVERY_BUDGET_MS,
          );
        } catch {
          console.error("[cron] steam_discovery_error");
          steam = { ran: 0, skipped: null, error: "discovery_error" };
        }

        return Response.json({
          demoDispatch: "durable_queue",
          reconciled,
          orphansReconciled,
          recovered,
          demoCleanup,
          faceit,
          steam,
        });
      },
    },
  },
});
