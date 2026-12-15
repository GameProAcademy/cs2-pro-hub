/**
 * Infra migration (2026-12-15) — copy of non-demo Storage objects to Cloudflare R2 and hand-off of
 * the database export to the migration runner. Called by the native scheduler (pg_net) with the
 * same bearer secret as the pipeline cron; responses carry counts only (no URLs, keys or tokens).
 *
 *   POST {"action":"copy-evidence"}                       -> one claimed batch of the R2 queue
 *   POST {"action":"handoff-export","bucket":..,"name":..} -> signed-URL hand-off document in R2
 *
 * Logic and invariants: src/lib/r2Transfer.server.ts. Demo files are refused (route, queue
 * constraint and gateway); nothing deletes Storage objects.
 */
import { createFileRoute } from "@tanstack/react-router";

import { authenticatePipelineCronRequest } from "@/integrations/supabase/pipeline-cron-auth.server";

export const Route = createFileRoute("/api/public/storage-transfer-r2")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authenticatePipelineCronRequest(request);
        if (unauthorized) return unauthorized;
        const body = (await request.json().catch(() => null)) as {
          action?: unknown;
          bucket?: unknown;
          name?: unknown;
        } | null;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { copyEvidenceBatch, handoffExport } = await import("@/lib/r2Transfer.server");
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const db = supabaseAdmin as any;
        try {
          if (body?.action === "copy-evidence") {
            return Response.json({ ok: true, ...(await copyEvidenceBatch(db, fetch)) });
          }
          if (
            body?.action === "handoff-export" &&
            typeof body.bucket === "string" &&
            typeof body.name === "string"
          ) {
            const result = await handoffExport(db, fetch, body.bucket, body.name);
            return Response.json({ ok: true, sourceBytes: result.sourceBytes });
          }
          return Response.json({ ok: false, error: "BAD_ACTION" }, { status: 400 });
        } catch (e) {
          const code = e instanceof Error ? e.message.slice(0, 60) : "ERROR";
          console.error(`[r2-transfer] error code=${code}`);
          return Response.json({ ok: false, error: code }, { status: 500 });
        }
      },
    },
  },
});
