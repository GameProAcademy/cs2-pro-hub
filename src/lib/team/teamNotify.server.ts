/**
 * CS2 PRO TIMES — in-app notification + transactional e-mail for a team event (SERVER ONLY).
 *
 * Called only AFTER the database decision committed (RPC returned). Each recipient gets the
 * notice in HIS language (`resolveRecipient`). Failures never propagate: the feature stays
 * successful and the delivery log / notification ingest record what happened.
 *
 * In-app notices reuse the existing `notification_ingest` (category `operational`, type
 * `team_<event>`), so no notification table or function had to change.
 */
import { resolveRecipient } from "@/lib/email/email.events.server";
import { sendTransactionalEmail } from "@/lib/email/email.dispatch.server";
import { renderTeamEmail, type TeamEmailEvent } from "@/lib/email/team.templates";

export const TEAM_APP_ORIGIN = "https://gamepro.network";

export interface TeamEventNotice {
  event: TeamEmailEvent;
  /** Recipients (auth user ids). Deduplicated here. */
  userIds: string[];
  teamName: string;
  reason: string | null;
  /** App path, e.g. `/team` or `/team/activate`. */
  path: string;
  /** Unique per occurrence (request id + decision time, admin event id…). */
  eventKey: string;
}

export interface TeamNoticeResult {
  recipients: number;
  emails: Record<string, string>;
  inApp: number;
}

export async function notifyTeamEvent(notice: TeamEventNotice): Promise<TeamNoticeResult> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as {
    rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: unknown }>;
  };
  const users = [...new Set(notice.userIds)];
  const result: TeamNoticeResult = { recipients: users.length, emails: {}, inApp: 0 };
  const link = `${TEAM_APP_ORIGIN}${notice.path}`;
  const occurredAt = new Date().toISOString();

  await Promise.all(
    users.map(async (userId) => {
      // in-app (idempotent by key)
      try {
        const { error } = await db.rpc("notification_ingest", {
          p_user_id: userId,
          p_events: [
            {
              type: `team_${notice.event}`,
              version: 1,
              category: "operational",
              occurred_at: occurredAt,
              source: "team",
              source_ref: notice.eventKey.slice(0, 80),
              payload: {},
              idempotency_key: `team:${notice.event}:${notice.eventKey}:${userId}`,
              link: notice.path,
              params: { team: notice.teamName, reason: notice.reason ?? "" },
            },
          ],
        });
        if (!error) result.inApp += 1;
      } catch {
        /* best effort */
      }
      // e-mail in the recipient's own language
      try {
        const recipient = await resolveRecipient(userId);
        if (!recipient) {
          result.emails[userId] = "skipped:no_recipient";
          return;
        }
        const rendered = renderTeamEmail({
          event: notice.event,
          locale: recipient.locale,
          name: recipient.name,
          teamName: notice.teamName,
          reason: notice.reason,
          link,
        });
        const outcome = await sendTransactionalEmail({
          to: recipient.email,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          kind: "team_notice",
          locale: recipient.locale,
          userId,
          idempotencyKey: `team_notice:${notice.event}:${notice.eventKey}:${userId}`,
        });
        result.emails[userId] = outcome.status;
      } catch {
        result.emails[userId] = "failed";
      }
    }),
  );
  return result;
}
