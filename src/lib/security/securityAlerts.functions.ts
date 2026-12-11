/**
 * Security Program Phase 5 — account-takeover alerts through the EXISTING e-mail dispatcher
 * (`security_notice`, idempotent claim in the database).
 *
 * Called by the account's own page right after a security change. The recipient is always the
 * account's own address (never an input), the content is the server's own reading of the current
 * state (`my_security_overview`), and the idempotency key allows at most one alert per event and
 * account every 10 minutes, so a caller cannot turn this into a mail cannon.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { SECURITY_ALERT_EVENTS } from "@/lib/email/securityAlerts.templates";
import { requireActiveAccount } from "@/lib/security/requireActiveAccount";

export const notifySecurityChange = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({ event: z.enum(SECURITY_ALERT_EVENTS) })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<{ status: string }> => {
    const { data: overview, error } = await (
      context.supabase as unknown as {
        rpc(fn: "my_security_overview"): PromiseLike<{ data: unknown; error: unknown }>;
      }
    ).rpc("my_security_overview");
    if (error || !overview || typeof overview !== "object") return { status: "skipped" };
    const o = overview as {
      mfaDevices?: number;
      emailSecondFactor?: boolean;
      activeSessions?: number;
    };
    const { resolveRecipient } = await import("@/lib/email/email.events.server");
    const r = await resolveRecipient(context.userId);
    if (!r) return { status: "skipped" };
    const { renderSecurityAlert } = await import("@/lib/email/securityAlerts.templates");
    const now = new Date();
    const m = renderSecurityAlert({
      event: data.event,
      locale: r.locale,
      name: r.name,
      at: now,
      secondFactorOn: o.emailSecondFactor === true || Number(o.mfaDevices ?? 0) > 0,
      activeSessions: Number(o.activeSessions ?? 0),
    });
    const bucket = Math.floor(now.getTime() / 600_000);
    const { sendTransactionalEmail } = await import("@/lib/email/email.dispatch.server");
    const out = await sendTransactionalEmail({
      to: r.email,
      subject: m.subject,
      html: m.html,
      text: m.text,
      idempotencyKey: `secalert:${context.userId}:${data.event}:${bucket}`,
      kind: "security_notice",
      userId: context.userId,
      locale: r.locale,
    });
    return { status: out.status };
  });
