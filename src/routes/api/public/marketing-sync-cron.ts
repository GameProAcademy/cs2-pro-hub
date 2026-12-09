/**
 * Missão 3 (F4) — every 10 minutes: drains the marketing outbox into Sender. Without
 * SENDER_API_TOKEN it answers `not_configured` and does nothing (no simulated sync).
 */
import { createFileRoute } from "@tanstack/react-router";

import { authenticatePipelineCronRequest } from "@/integrations/supabase/pipeline-cron-auth.server";

export const Route = createFileRoute("/api/public/marketing-sync-cron")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authenticatePipelineCronRequest(request);
        if (unauthorized) return unauthorized;
        const [{ supabaseAdmin }, { getMarketingProvider }, { runMarketingSync }] =
          await Promise.all([
            import("@/integrations/supabase/client.server"),
            import("@/lib/marketing/sender.server"),
            import("@/lib/marketing/marketingSync.server"),
          ]);
        const result = await runMarketingSync(supabaseAdmin, getMarketingProvider(), 50);
        return Response.json({ ok: true, ...result });
      },
    },
  },
});
