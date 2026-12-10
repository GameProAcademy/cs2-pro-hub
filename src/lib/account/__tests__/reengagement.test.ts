/**
 * Reengagement reminders, account-status e-mails, one-click sign-in and opt-out (2026-12-10).
 * The SQL rules (stages, cycle reset, deactivation only after notice, link validity) are covered
 * by scripts/security/sql-harness/30_account_reengagement.test.sql.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { m3En } from "@/i18n/locales/m3/en";
import { m3Es } from "@/i18n/locales/m3/es";
import { m3Fr } from "@/i18n/locales/m3/fr";
import { m3PtBR } from "@/i18n/locales/m3/pt-BR";
import { m3PtPT } from "@/i18n/locales/m3/pt-PT";
import { EMAIL_LOCALES } from "@/lib/email/email.locale";
import {
  NOTICE_COPY,
  REMINDER_COPY,
  renderAccountNotice,
  renderReminderEmail,
  safeName,
} from "@/lib/email/accountNotices.templates";

vi.mock("@/lib/email/email.events.server", () => ({ resolveRecipient: vi.fn() }));
const { hashEmailToken, isEmailToken } = await import("@/lib/account/accountNotices.server");
const { tokenFromHash } = await import("@/lib/account/emailLinks.functions");

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const SIGN_IN = "https://gamepro.network/auth/link#t=" + "A".repeat(43);
const UNSUB = "https://gamepro.network/unsubscribe#t=" + "B".repeat(43);

describe("copy: 4 reminders + 5 notices in the 5 languages", () => {
  it("every stage and notice has complete copy in every language", () => {
    for (const stage of [1, 2, 3, 4] as const)
      for (const l of EMAIL_LOCALES) {
        const c = REMINDER_COPY[stage][l];
        expect(c.subject && c.title && c.cta && c.preheader).toBeTruthy();
        expect(c.paragraphs.length).toBeGreaterThanOrEqual(2);
      }
    for (const event of Object.keys(NOTICE_COPY) as Array<keyof typeof NOTICE_COPY>)
      for (const l of EMAIL_LOCALES)
        expect(NOTICE_COPY[event][l].paragraphs.length).toBeGreaterThan(0);
  });

  it("the four reminders are different messages", () => {
    const subjects = [1, 2, 3, 4].map((s) => REMINDER_COPY[s as 1][`pt-BR`].subject);
    expect(new Set(subjects).size).toBe(4);
  });

  it("the 28-day reminder announces the deactivation in 2 days", () => {
    for (const l of EMAIL_LOCALES) expect(REMINDER_COPY[4][l].subject).toMatch(/2/);
  });

  it("while the deactivation is off, the 28-day reminder never mentions a deactivation", () => {
    for (const l of EMAIL_LOCALES) {
      const m = renderReminderEmail({
        stage: 4,
        locale: l,
        name: "X",
        signInUrl: SIGN_IN,
        unsubscribeUrl: UNSUB,
        withoutDeactivation: true,
      });
      expect(m.text).not.toMatch(/desativ|deactivat|desactiv|désactiv/i);
      expect(m.html).toContain(UNSUB);
    }
  });
});

describe("rendering", () => {
  it("a reminder carries the one-click sign-in button, the single-use note and a clickable opt-out", () => {
    const m = renderReminderEmail({
      stage: 2,
      locale: "es",
      name: "Ana",
      signInUrl: SIGN_IN,
      unsubscribeUrl: UNSUB,
    });
    expect(m.html).toContain(`href="${SIGN_IN}"`);
    expect(m.html).toContain(`href="${UNSUB}"`);
    expect(m.text).toContain(SIGN_IN);
    expect(m.text).toContain("7 días");
    expect(m.html).toContain('lang="es"');
  });

  it("the administrator deactivation notice points to support, not to a sign-in link", () => {
    const m = renderAccountNotice({
      event: "deactivated_admin",
      locale: "pt-BR",
      name: "Ana",
      ctaUrl: "https://gamepro.network/account-support",
    });
    expect(m.html).toContain("https://gamepro.network/account-support");
    expect(m.html).toContain("Falar com o suporte");
    expect(m.text).not.toContain("uma única vez");
  });

  it("the inactivity deactivation notice explains what, why and how, with the sign-in button", () => {
    const m = renderAccountNotice({
      event: "deactivated_inactivity",
      locale: "en",
      name: null,
      ctaUrl: SIGN_IN,
    });
    expect(m.text).toMatch(/What happened/);
    expect(m.text).toMatch(/Why:/);
    expect(m.text).toMatch(/How to reactivate/);
    expect(m.html).toContain(SIGN_IN);
  });

  it("names are escaped and cannot break the subject line", () => {
    const m = renderReminderEmail({
      stage: 1,
      locale: "pt-BR",
      name: "<b>x</b>\r\nBcc: a@b.c",
      signInUrl: SIGN_IN,
      unsubscribeUrl: UNSUB,
    });
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(m.html).not.toContain("<b>x</b>");
    expect(safeName("", "fr")).toBe("joueur");
    expect(safeName("x".repeat(80), "en")).toHaveLength(40);
  });
});

describe("links", () => {
  it("tokens travel in the URL fragment, never in the query string", () => {
    const src = read("src/lib/account/accountNotices.server.ts");
    expect(src).toContain("/auth/link#t=${token}");
    expect(src).toContain("/unsubscribe#t=${token}");
    expect(src).toContain('randomBytes(32).toString("base64url")');
    expect(tokenFromHash("#t=" + "A".repeat(43))).toBe("A".repeat(43));
    expect(tokenFromHash("#t=short")).toBeNull();
    expect(isEmailToken("A".repeat(43))).toBe(true);
    expect(hashEmailToken("x")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("the sign-in page removes the token from the address bar and runs the normal sign-in check", () => {
    const page = read("src/routes/auth/link.tsx");
    expect(page).toContain('window.history.replaceState(null, "", window.location.pathname)');
    expect(page).toContain("checkSignIn()");
    expect(page).toContain('navigate({ to: "/reactivate", replace: true })');
  });

  it("opting out needs a click (a link scanner opening the page changes nothing)", () => {
    const page = read("src/routes/unsubscribe.tsx");
    expect(page).toMatch(/onClick=\{async \(\) => \{[\s\S]*unsubscribeReminders/);
    expect(page).not.toMatch(/useEffect\([^)]*unsubscribeReminders/);
  });
});

describe("wiring", () => {
  const cron = read("src/routes/api/public/account-lifecycle-cron.ts");
  it("the hourly job obeys the two admin switches and keeps running deletions", () => {
    expect(cron).toContain('db.rpc("account_reminders_enabled")');
    expect(cron).toContain('db.rpc("account_lifecycle_enabled")');
    const sendGate = cron.indexOf("if (remindersOn === true || deactivationOn === true) {");
    const deactGate = cron.indexOf("if (deactivationOn === true) {");
    expect(sendGate).toBeGreaterThan(-1);
    expect(cron.indexOf('"account_reengagement_due"')).toBeGreaterThan(sendGate);
    expect(cron.indexOf('"account_deactivate_inactive"')).toBeGreaterThan(deactGate);
    expect(cron).toContain(
      "_announces_deactivation: announcesDeactivation(row.stage, row.variant)",
    );
    const deletion = cron.indexOf('.from("account_deletion_jobs")');
    expect(cron.indexOf('"account_deactivate_inactive"')).toBeLessThan(deletion);
    expect(cron).toContain('"deactivated_inactivity"');
  });

  it("administrator status changes and demo reactivation e-mail the person", () => {
    const admin = read("src/lib/admin.functions.ts");
    expect(admin).toContain("if (previousStatus !== data.status) {");
    expect(admin.match(/"reactivated_admin" : "deactivated_admin"/g)).toHaveLength(2);
    expect(admin).toContain('"LIFECYCLE_SETTINGS_UPDATED"');
    expect(admin).toContain("_reminders_enabled: data.remindersEnabled ?? null");
    expect(admin).toContain("_deactivation_enabled: data.deactivationEnabled ?? null");
    expect(read("src/lib/account/accountLifecycle.functions.ts")).toContain('"reactivated_demo"');
  });

  it("the support button of the admin-deactivation e-mail opens the public support form", () => {
    expect(read("src/lib/account/accountNotices.server.ts")).toContain(
      "`${APP_URL}/account-support`",
    );
    expect(read("src/routes/account-support.tsx")).toContain("sendAccountSupportMessage");
  });

  it("the switch is on the users page", () => {
    expect(read("src/routes/_authenticated/admin/users.tsx")).toContain(
      "<InactivitySettingsPanel />",
    );
  });

  it("new interface texts exist in the 5 languages", () => {
    const keys = Object.keys(m3PtBR).filter((k) =>
      /^m3\.(admin\.settings|emailLink|unsubscribe|accountSupport)\./.test(k),
    );
    expect(keys.length).toBeGreaterThanOrEqual(17);
    for (const dict of [m3PtPT, m3En, m3Es, m3Fr] as Array<Record<string, string>>)
      for (const k of keys) expect(dict[k], k).toBeTruthy();
  });
});
