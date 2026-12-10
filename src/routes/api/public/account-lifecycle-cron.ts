/**
 * Hourly account lifecycle (native scheduler, same bearer secret as the pipeline cron).
 *
 * 2026-12-10 (owner request) — TWO switches in Admin → Gestão de usuários
 * (`account_lifecycle_settings.reminders_enabled` / `deactivation_enabled`, default ON):
 *   1. reminders at 7 / 14 / 21 / 28 days without access (real activity: sign-in or session
 *      refresh), in the account's language, with a one-click sign-in button and an opt-out link;
 *      any new activity restarts the sequence;
 *   2. deactivation at 30 days, only after a 28-day e-mail that ANNOUNCED it went out ≥ 2 days
 *      earlier (sent even with reminders off, as a plain service notice), followed
 *      by the deactivation notice (sign-in button → reactivation flow).
 * Always (switch on or off): pending permanent-deletion jobs are run/retried.
 * Administrators are never included (SQL). Only counts are returned.
 */
import { createFileRoute } from "@tanstack/react-router";
import { authenticatePipelineCronRequest } from "@/integrations/supabase/pipeline-cron-auth.server";

export const Route = createFileRoute("/api/public/account-lifecycle-cron")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authenticatePipelineCronRequest(request);
        if (unauthorized) return unauthorized;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const db = supabaseAdmin as any;
        const { sendReminder, sendAccountNoticeSafely, announcesDeactivation } =
          await import("@/lib/account/accountNotices.server");
        const [{ data: remindersOn }, { data: deactivationOn }] = await Promise.all([
          db.rpc("account_reminders_enabled"),
          db.rpc("account_lifecycle_enabled"),
        ]);
        let reminded = 0;
        let deactivated = 0;
        // The SQL picks what each account may receive under the two switches (see migration
        // 20261210150000): reminders only while reminders are on; the notice that announces the
        // deactivation whenever the deactivation is on.
        if (remindersOn === true || deactivationOn === true) {
          const { data: due } = await db.rpc("account_reengagement_due", { _limit: 100 });
          for (const row of (due ?? []) as Array<{
            user_id: string;
            stage: 1 | 2 | 3 | 4;
            cycle_anchor: string;
            variant: "reminder" | "reminder_no_deactivation" | "final_notice";
          }>) {
            const status = await sendReminder({
              userId: row.user_id,
              stage: row.stage,
              cycleAnchor: row.cycle_anchor,
              variant: row.variant,
            }).catch(() => "failed");
            if (status === "failed") continue;
            await db.rpc("account_reengagement_mark", {
              _user_id: row.user_id,
              _cycle_anchor: row.cycle_anchor,
              _stage: row.stage,
              _announces_deactivation: announcesDeactivation(row.stage, row.variant),
            });
            reminded += 1;
          }
        }
        if (deactivationOn === true) {
          const { data: off } = await db.rpc("account_inactivity_deactivation_due", {
            _limit: 100,
          });
          for (const { user_id } of (off ?? []) as Array<{ user_id: string }>) {
            const { data: ok } = await db.rpc("account_deactivate_inactive", { _user_id: user_id });
            if (ok !== true) continue;
            deactivated += 1;
            await sendAccountNoticeSafely(
              user_id,
              "deactivated_inactivity",
              new Date().toISOString(),
            );
          }
        }
        const { data: jobs } = await db
          .from("account_deletion_jobs")
          .select("id")
          .in("state", ["pending", "running"])
          .order("created_at")
          .limit(5);
        const { runAccountDeletionJob } = await import("@/lib/account/accountDeletion.server");
        const results: string[] = [];
        for (const j of (jobs ?? []) as Array<{ id: string }>)
          results.push(await runAccountDeletionJob(j.id));
        return Response.json({
          ok: true,
          reminders: remindersOn === true ? "on" : "off",
          deactivation: deactivationOn === true ? "on" : "off",
          reminded,
          deactivated,
          deletionJobs: results.length,
        });
      },
    },
  },
});
