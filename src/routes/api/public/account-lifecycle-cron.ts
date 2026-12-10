/**
 * Missão 3 (F2) — hourly account lifecycle (native scheduler, same bearer secret as the
 * pipeline cron; see migration 20261209110000_account_lifecycle).
 *   1. inactivity warning (23 days without access, one week before) — e-mail, then marked;
 *   2. deactivation at 30 days (only after a warning ≥ 6 days old) — audited, e-mail;
 *   3. pending permanent-deletion jobs are run/retried.
 * Steps 1–2 run only while INACTIVITY_LIFECYCLE_ENABLED is true (off since 2026-12-10).
 * Exclusions (administrators, accounts younger than 30 days) are in the SQL. E-mails are in the
 * account's own language and idempotent (one per user per stage and period). Only counts are
 * returned.
 */
import { createFileRoute } from "@tanstack/react-router";

import { authenticatePipelineCronRequest } from "@/integrations/supabase/pipeline-cron-auth.server";
import { INACTIVITY_LIFECYCLE_ENABLED } from "@/lib/account/inactivityPolicy";

const APP = "https://gamepro.network";

export const Route = createFileRoute("/api/public/account-lifecycle-cron")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authenticatePipelineCronRequest(request);
        if (unauthorized) return unauthorized;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const db = supabaseAdmin as any;
        const [{ resolveRecipient }, { sendTransactionalEmail }, { renderLifecycleEmail }] =
          await Promise.all([
            import("@/lib/email/email.events.server"),
            import("@/lib/email/email.dispatch.server"),
            import("@/lib/email/accountLifecycle.templates"),
          ]);
        const mail = async (
          userId: string,
          event: "inactivity_warning" | "inactivity_deactivated",
          key: string,
        ) => {
          const r = await resolveRecipient(userId);
          if (!r) return "skipped";
          const m = renderLifecycleEmail({
            event,
            locale: r.locale,
            name: r.name,
            link: `${APP}/login`,
          });
          const out = await sendTransactionalEmail({
            to: r.email,
            subject: m.subject,
            html: m.html,
            text: m.text,
            idempotencyKey: key,
            kind: "account_lifecycle",
            userId,
            locale: r.locale,
          });
          return out.status;
        };
        const month = new Date().toISOString().slice(0, 7);
        let warned = 0;
        let deactivated = 0;
        // Inactivity warning/deactivation is switched off for now (see inactivityPolicy.ts).
        if (INACTIVITY_LIFECYCLE_ENABLED) {
          const { data: warn } = await db.rpc("account_inactivity_candidates", {
            _stage: "warn",
            _limit: 100,
          });
          for (const { user_id } of (warn ?? []) as Array<{ user_id: string }>) {
            const s = await mail(
              user_id,
              "inactivity_warning",
              `lifecycle:warn:${user_id}:${month}`,
            );
            if (s !== "failed") {
              await db.rpc("account_mark_warned", { _user_id: user_id });
              warned += 1;
            }
          }
          const { data: off } = await db.rpc("account_inactivity_candidates", {
            _stage: "deactivate",
            _limit: 100,
          });
          for (const { user_id } of (off ?? []) as Array<{ user_id: string }>) {
            const { data: ok } = await db.rpc("account_deactivate_inactive", { _user_id: user_id });
            if (ok === true) {
              deactivated += 1;
              await mail(user_id, "inactivity_deactivated", `lifecycle:off:${user_id}:${month}`);
            }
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
          inactivity: INACTIVITY_LIFECYCLE_ENABLED ? "on" : "off",
          warned,
          deactivated,
          deletionJobs: results.length,
        });
      },
    },
  },
});
