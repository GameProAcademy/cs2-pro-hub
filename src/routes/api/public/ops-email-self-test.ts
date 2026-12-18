/**
 * W7 — e-mail self-test (operator, through the scheduler secret). POST {"to": "<allowlisted test
 * inbox>"} sends every app template once through the real transport and returns per-template
 * provider outcomes only (no bodies, no tokens).
 */
import { createFileRoute } from "@tanstack/react-router";

import { authenticatePipelineCronRequest } from "@/integrations/supabase/pipeline-cron-auth.server";

export const Route = createFileRoute("/api/public/ops-email-self-test")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authenticatePipelineCronRequest(request);
        if (unauthorized) return unauthorized;
        let to = "";
        let only: string[] | undefined;
        try {
          const body = (await request.json()) as { to?: unknown; only?: unknown };
          to = typeof body.to === "string" ? body.to.trim().toLowerCase() : "";
          if (Array.isArray(body.only))
            only = body.only.filter((v): v is string => typeof v === "string").slice(0, 40);
        } catch {
          return Response.json({ error: "INVALID_JSON" }, { status: 400 });
        }
        const { EMAIL_SELF_TEST_RECIPIENTS, runEmailSelfTest } =
          await import("@/lib/email/emailSelfTest.server");
        if (!(EMAIL_SELF_TEST_RECIPIENTS as readonly string[]).includes(to))
          return Response.json({ error: "RECIPIENT_NOT_ALLOWED" }, { status: 400 });
        const { resolveEmailProvider } = await import("@/lib/email/email.transport.server");
        const { provider } = resolveEmailProvider();
        if (!provider) return Response.json({ error: "EMAIL_NOT_CONFIGURED" }, { status: 503 });
        const runId = new Date().toISOString();
        const results = await runEmailSelfTest(provider, to, runId, only ? { only } : {});
        return Response.json(
          { runId, to, sent: results.length, results },
          { headers: { "cache-control": "no-store" } },
        );
      },
    },
  },
});
