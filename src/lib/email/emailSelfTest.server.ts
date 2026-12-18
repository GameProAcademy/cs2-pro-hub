/**
 * W7 — e-mail self-test: renders EVERY transactional template of the app with fictitious data and
 * sends it through the real production transport, to a fixed allowlist of the owner's test inboxes.
 * Subjects are prefixed with "[TESTE]". Never sends to a real user; never writes user data.
 */
import { renderLifecycleEmail } from "./accountLifecycle.templates";
import { renderAccountNotice, renderReminderEmail } from "./accountNotices.templates";
import type { EmailLocale } from "./email.locale";
import type { EmailTransport, TransactionalEmailKind } from "./email.provider";
import { renderSteamLinkedEmail, renderSteamUnlinkedEmail } from "./email.templates";
import { renderSecondFactorCode } from "./secondFactorCode.templates";
import { SECURITY_ALERT_EVENTS, renderSecurityAlert } from "./securityAlerts.templates";
import { renderTeamEmail, renderTeamInviteEmail, type TeamEmailEvent } from "./team.templates";

/** Product test inboxes only (R-25: no personal addresses in the repository). */
export const EMAIL_SELF_TEST_RECIPIENTS = ["teste@gamepro.academy"] as const;

export interface SelfTestCase {
  id: string;
  kind: TransactionalEmailKind;
  subject: string;
  html: string;
  text: string;
}

const APP = "https://gamepro.network";
const TEAM_EVENTS: TeamEmailEvent[] = [
  "request_received",
  "request_approved",
  "request_rejected",
  "request_changes",
  "team_suspended",
  "team_reactivated",
  "team_dissolved",
];

export function buildSelfTestCases(locale: EmailLocale = "pt-BR"): SelfTestCase[] {
  const cases: SelfTestCase[] = [];
  const add = (
    id: string,
    kind: TransactionalEmailKind,
    r: { subject: string; html: string; text: string },
  ) => cases.push({ id, kind, subject: `[TESTE] ${r.subject}`, html: r.html, text: r.text });
  const name = "Jogador de Teste";
  const steam = {
    name,
    steamIdMasked: "7656••••••••4321",
    personaName: "teste",
    occurredAt: new Date().toISOString(),
    locale,
  };
  add("steam_linked", "steam_linked", renderSteamLinkedEmail(steam));
  add("steam_unlinked", "steam_unlinked", renderSteamUnlinkedEmail(steam));
  add(
    "second_factor_code",
    "security_notice",
    renderSecondFactorCode({ code: "123456", purpose: "sign_in", locale, minutes: 10 }),
  );
  for (const event of SECURITY_ALERT_EVENTS)
    add(
      `security_${event}`,
      "security_notice",
      renderSecurityAlert({
        event,
        locale,
        name,
        at: new Date(),
        secondFactorOn: true,
        activeSessions: 1,
      }),
    );
  for (const event of TEAM_EVENTS)
    add(
      `team_${event}`,
      "team_notice",
      renderTeamEmail({
        event,
        locale,
        name,
        teamName: "Time de Teste",
        reason:
          event.includes("reject") || event.includes("changes") || event.includes("suspended")
            ? "Motivo de teste."
            : null,
        link: `${APP}/teams`,
      }),
    );
  add(
    "team_invite",
    "team_notice",
    renderTeamInviteEmail({
      locale,
      teamName: "Time de Teste",
      inviterName: name,
      role: "player",
      link: `${APP}/teams`,
    }),
  );
  for (const stage of [1, 2, 3, 4] as const)
    add(
      `reminder_${stage}`,
      "account_reengagement",
      renderReminderEmail({
        stage,
        locale,
        name,
        signInUrl: `${APP}/login`,
        unsubscribeUrl: `${APP}/settings`,
      }),
    );
  for (const event of [
    "final_notice",
    "deactivated_inactivity",
    "deactivated_admin",
    "reactivated_admin",
    "reactivated_demo",
  ] as const)
    add(
      `notice_${event}`,
      "account_status",
      renderAccountNotice({ event, locale, name, ctaUrl: `${APP}/login` }),
    );
  for (const event of ["inactivity_warning", "inactivity_deactivated"] as const)
    add(
      `lifecycle_${event}`,
      "account_lifecycle",
      renderLifecycleEmail({ event, locale, name, link: `${APP}/login` }),
    );
  return cases;
}

/** Hostinger rate-limits bursts (429 ERR_RATE_LIMITED); the self-test paces its sends. */
export const SELF_TEST_SPACING_MS = 4000;

export async function runEmailSelfTest(
  transport: EmailTransport,
  to: string,
  runId: string,
  options: {
    only?: readonly string[];
    spacingMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<Array<{ id: string; status: string; reason?: string }>> {
  if (!(EMAIL_SELF_TEST_RECIPIENTS as readonly string[]).includes(to))
    throw new Error("RECIPIENT_NOT_ALLOWED");
  const results: Array<{ id: string; status: string; reason?: string }> = [];
  const spacing = options.spacingMs ?? SELF_TEST_SPACING_MS;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const cases = buildSelfTestCases().filter((c) => !options.only || options.only.includes(c.id));
  for (const [i, c] of cases.entries()) {
    if (i > 0 && spacing > 0) await sleep(spacing);
    const outcome = await transport.sendTransactionalEmail({
      to,
      subject: c.subject,
      html: c.html,
      text: c.text,
      kind: c.kind,
      idempotencyKey: `selftest:${runId}:${c.id}`,
      locale: "pt-BR",
    });
    results.push(
      outcome.status === "failed"
        ? { id: c.id, status: "failed", reason: outcome.reason }
        : outcome.status === "skipped"
          ? { id: c.id, status: "skipped", reason: outcome.reason }
          : { id: c.id, status: "accepted" },
    );
  }
  return results;
}
