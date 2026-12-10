/**
 * Account reengagement and status e-mails (2026-12-10): one-click sign-in links, opt-out links,
 * reminders at 7/14/21/28 days and the status notices. Server only.
 *
 * Links carry a random 256-bit token in the URL FRAGMENT (never sent to a server or written to
 * access logs); only its SHA-256 is stored. Sign-in links: single use, 7 days, void after a
 * newer sign-in (see migration 20261210140000).
 */
import { createHash, randomBytes } from "node:crypto";

import { resolveRecipient } from "@/lib/email/email.events.server";
import {
  renderAccountNotice,
  renderReminderEmail,
  type AccountNoticeEvent,
  type ReminderStage,
} from "@/lib/email/accountNotices.templates";

export const APP_URL = "https://gamepro.network";
export const SUPPORT_EMAIL = "support@gamepro.academy";

export type EmailLinkPurpose = "autologin" | "unsubscribe";

export function hashEmailToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function isEmailToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return supabaseAdmin as any;
}

/** Issues a link and returns its URL (token in the fragment). */
export async function issueEmailLink(userId: string, purpose: EmailLinkPurpose): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const db = await admin();
  const { error } = await db.rpc("account_email_link_issue", {
    _user_id: userId,
    _purpose: purpose,
    _token_hash: hashEmailToken(token),
  });
  if (error) throw new Error("EMAIL_LINK_ISSUE_FAILED");
  return purpose === "autologin"
    ? `${APP_URL}/auth/link#t=${token}`
    : `${APP_URL}/unsubscribe#t=${token}`;
}

/** Public page (no sign-in needed) with how to reach support about a deactivated account. */
function supportUrl(): string {
  return `${APP_URL}/account-support`;
}

async function deliver(
  userId: string,
  kind: "account_reengagement" | "account_status",
  idempotencyKey: string,
  build: (r: NonNullable<Awaited<ReturnType<typeof resolveRecipient>>>) => Promise<{
    subject: string;
    html: string;
    text: string;
  }>,
): Promise<string> {
  const r = await resolveRecipient(userId);
  if (!r) return "skipped";
  const m = await build(r);
  const { sendTransactionalEmail } = await import("@/lib/email/email.dispatch.server");
  const out = await sendTransactionalEmail({
    to: r.email,
    subject: m.subject,
    html: m.html,
    text: m.text,
    idempotencyKey,
    kind,
    userId,
    locale: r.locale,
  });
  return out.status;
}

export type ReminderVariant = "reminder" | "reminder_no_deactivation" | "final_notice";

/**
 * One reminder (stage 1–4). `final_notice` is the plain service notice that announces the 30-day
 * deactivation (reminders switched off, or the person opted out); `reminder_no_deactivation` is
 * the 28-day reminder while the deactivation is switched off.
 */
export async function sendReminder(input: {
  userId: string;
  stage: ReminderStage;
  cycleAnchor: string;
  variant: ReminderVariant;
}): Promise<string> {
  const key = `reengage:${input.userId}:${input.cycleAnchor}:${input.stage}:${input.variant}`;
  return deliver(input.userId, "account_reengagement", key, async (r) => {
    const signInUrl = await issueEmailLink(input.userId, "autologin");
    if (input.variant === "final_notice")
      return renderAccountNotice({
        event: "final_notice",
        locale: r.locale,
        name: r.name,
        ctaUrl: signInUrl,
      });
    return renderReminderEmail({
      stage: input.stage,
      locale: r.locale,
      name: r.name,
      signInUrl,
      unsubscribeUrl: await issueEmailLink(input.userId, "unsubscribe"),
      withoutDeactivation: input.variant === "reminder_no_deactivation",
    });
  });
}

/** Whether a sent e-mail announced the 30-day deactivation (only those allow it). */
export function announcesDeactivation(stage: ReminderStage, variant: ReminderVariant): boolean {
  return stage === 4 && (variant === "reminder" || variant === "final_notice");
}

/** Status notice. `occurrence` makes the idempotency key unique per event (e.g. a timestamp). */
export async function sendAccountNotice(
  userId: string,
  event: Exclude<AccountNoticeEvent, "final_notice">,
  occurrence: string,
): Promise<string> {
  return deliver(userId, "account_status", `status:${event}:${userId}:${occurrence}`, async (r) =>
    renderAccountNotice({
      event,
      locale: r.locale,
      name: r.name,
      ctaUrl:
        event === "deactivated_admin" ? supportUrl() : await issueEmailLink(userId, "autologin"),
    }),
  );
}

/** Never lets an e-mail problem undo or block the action that triggered it. */
export async function sendAccountNoticeSafely(
  userId: string,
  event: Exclude<AccountNoticeEvent, "final_notice">,
  occurrence: string,
): Promise<string> {
  try {
    return await sendAccountNotice(userId, event, occurrence);
  } catch {
    return "failed";
  }
}
