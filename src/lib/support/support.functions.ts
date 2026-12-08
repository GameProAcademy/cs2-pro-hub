/**
 * Mission 2 — "Relatar um bug" (Tutorial e Suporte) on the EXISTING reports system:
 * `demo_problem_reports` (kind = 'platform'), the same GP-XXXXXX protocol, the same shared hourly
 * limit, the same support inbox and e-mail dispatcher as "Reportar problema" of a demo.
 * The report is always tied to the authenticated user on the server; the browser never chooses
 * the user, the recipient or the protocol.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveAdmin, type Ctx } from "@/lib/admin.functions";
import { PLATFORM_AREAS } from "@/lib/support/problemReport";

export interface PlatformReportResult {
  protocol: string;
  email: "sent" | "not_sent";
}

export const reportPlatformProblem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        area: z.enum(PLATFORM_AREAS),
        title: z.string().min(3).max(320),
        description: z.string().min(10).max(4000),
        steps: z.string().max(4000).optional(),
        expected: z.string().max(2000).optional(),
        actual: z.string().max(2000).optional(),
        locale: z.enum(["pt-BR", "en", "es", "fr", "pt-PT"]).default("pt-BR"),
        page: z.string().max(500).optional(),
        appVersion: z.string().max(64).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<PlatformReportResult> => {
    const {
      MAX_REPORTS_PER_HOUR,
      SUPPORT_REPORT_RECIPIENT,
      buildPlatformReportEmail,
      composePlatformDetails,
      sanitizePage,
    } = await import("@/lib/support/problemReport");
    const details = composePlatformDetails(data);
    if (!details) throw new Error("REPORT_INVALID");
    const page = sanitizePage(data.page);
    const appVersion = data.appVersion ? data.appVersion.replace(/[^A-Za-z0-9._+-]/g, "") : null;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: claimed, error } = await supabaseAdmin.rpc(
      "claim_platform_problem_report" as never,
      {
        _user_id: context.userId,
        _category: data.area,
        _details: details,
        _locale: data.locale,
        _page: page,
        _app_version: appVersion,
        _max_per_hour: MAX_REPORTS_PER_HOUR,
      } as never,
    );
    if (error) {
      console.error("[support] event=platform_report_claim_failed");
      throw new Error("REPORT_UNAVAILABLE");
    }
    const claim = claimed as { state: string; protocol?: string; report_id?: string };
    if (claim.state === "rate_limited") throw new Error("REPORT_RATE_LIMITED");
    if (claim.state !== "created" || !claim.protocol || !claim.report_id)
      throw new Error("REPORT_INVALID");

    const email = buildPlatformReportEmail({
      protocol: claim.protocol,
      createdAt: new Date().toISOString(),
      userId: context.userId,
      area: data.area,
      locale: data.locale,
      page,
      appVersion,
      details,
    });
    const { sendTransactionalEmail } = await import("@/lib/email/email.dispatch.server");
    const outcome = await sendTransactionalEmail({
      to: SUPPORT_REPORT_RECIPIENT,
      subject: email.subject,
      html: email.html,
      text: email.text,
      idempotencyKey: `support_report:${claim.report_id}`,
      kind: "support_report",
      userId: context.userId,
      locale: "pt-BR",
    });
    const accepted =
      outcome.status === "accepted" ||
      (outcome.status === "skipped" && outcome.reason === "duplicate");
    await supabaseAdmin
      .from("demo_problem_reports" as never)
      .update({
        email_status: accepted ? "accepted" : outcome.status === "skipped" ? "skipped" : "failed",
        email_reason: outcome.status === "accepted" ? null : (outcome.reason ?? null),
      } as never)
      .eq("id" as never, claim.report_id as never);
    console.info(
      `[support] event=platform_report_created protocol=${claim.protocol} area=${data.area} email=${accepted ? "sent" : "not_sent"}`,
    );
    return { protocol: claim.protocol, email: accepted ? "sent" : "not_sent" };
  });

export interface SupportReportRow {
  protocol: string;
  kind: "demo" | "platform";
  category: string;
  createdAt: string;
  emailStatus: string;
  locale: string;
  page: string | null;
  userId: string;
  details: string | null;
}

/** Admin: the latest reports of both kinds (read with the service role after the admin check). */
export const listSupportReports = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<SupportReportRow[]> => {
    await resolveAdmin(context as Ctx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("demo_problem_reports" as never)
      .select("protocol, kind, category, created_at, email_status, locale, page, user_id, details")
      .order("created_at" as never, { ascending: false })
      .limit(50);
    if (error) throw new Error("REPORTS_READ_FAILED");
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      protocol: String(r["protocol"]),
      kind: r["kind"] === "platform" ? "platform" : "demo",
      category: String(r["category"]),
      createdAt: String(r["created_at"]),
      emailStatus: String(r["email_status"]),
      locale: String(r["locale"]),
      page: (r["page"] as string | null) ?? null,
      userId: String(r["user_id"]),
      details: typeof r["details"] === "string" ? (r["details"] as string).slice(0, 600) : null,
    }));
  });
