/**
 * W6 — credential fingerprint audit (external caller: operator, through the scheduler secret).
 *
 * Returns, per external credential, whether it is set, its length and a non-reversible
 * fingerprint (see credentialAudit.server.ts). `?probe=1` adds one read-only GET per provider
 * reporting only the HTTP status. Never returns a value, a body from a provider or any PII.
 */
import { createFileRoute } from "@tanstack/react-router";

import { authenticatePipelineCronRequest } from "@/integrations/supabase/pipeline-cron-auth.server";

export const Route = createFileRoute("/api/public/ops-credential-audit")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const unauthorized = await authenticatePipelineCronRequest(request);
        if (unauthorized) return unauthorized;
        const { auditCredentials, duplicateFingerprints, probeCredentials } =
          await import("@/lib/security/credentialAudit.server");
        const env = process.env as Record<string, string | undefined>;
        const credentials = await auditCredentials(env);
        const wantProbe = new URL(request.url).searchParams.get("probe") === "1";
        return Response.json(
          {
            version: "gamepro-fp-v1",
            environment: (env["STAGING_GATE"] ?? "").trim() ? "staging" : "production",
            credentials,
            duplicates: duplicateFingerprints(credentials),
            probes: wantProbe ? await probeCredentials(env) : null,
          },
          { headers: { "cache-control": "no-store" } },
        );
      },
    },
  },
});
