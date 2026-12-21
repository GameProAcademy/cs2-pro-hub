/**
 * Missão 3.0 — payment popup and "Seu Passe": every reason and value comes from the GamePro Core snapshot.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "@/i18n";
import type { Locale } from "@/i18n/config";

import {
  NOTICE_AUTO_CLOSE_MS,
  PaymentNoticeDialog,
  accessFromSnapshot,
  resolvePaymentUrl,
  type BillingNoticeKind,
} from "../GameProBilling";

const LOCALES: Locale[] = ["pt-BR", "pt-PT", "en", "es", "fr"];
const KINDS: BillingNoticeKind[] = ["payment_declined", "grace", "past_due", "dispute"];

describe("GamePro billing snapshot", () => {
  it("reads entitlements, billing notice and subscription summary; ignores unknown notices", () => {
    const a = accessFromSnapshot({
      entitlements: [
        { app: "cs2pro", entitlement: "all_access", status: "grace" },
        { app: "academy", entitlement: "all_access", status: "grace" },
      ],
      billing: { kind: "payment_declined" },
      subscription: {
        plan: "Passe GamePro",
        status: "grace",
        amount: 1990,
        currency: "brl",
        interval: "month",
        current_period_end: "2027-01-21T12:47:16.000Z",
        cancel_at_period_end: false,
        invoices: [
          { date: "2026-12-21T12:47:00.000Z", amount: 1990, currency: "brl", status: "paid" },
        ],
      },
    });
    expect(a.insights).toBe("grace");
    expect(a.billing).toBe("payment_declined");
    expect(a.apps).toEqual(["cs2pro", "academy"]);
    expect(a.subscription?.amount).toBe(1990);
    expect(a.subscription?.invoices).toHaveLength(1);
    expect(accessFromSnapshot({ entitlements: [], billing: { kind: "hack" } }).billing).toBeNull();
    expect(accessFromSnapshot(null)).toEqual({
      apps: [],
      insights: "none",
      billing: null,
      subscription: null,
    });
  });

  it.each(KINDS)(
    "%s popup: real reason in 5 languages, one resolve link, no close button",
    (kind) => {
      for (const locale of LOCALES) {
        const html = renderToStaticMarkup(
          <I18nProvider initialLocale={locale}>
            <PaymentNoticeDialog kind={kind} />
          </I18nProvider>,
        );
        expect(html).toContain('role="alertdialog"');
        expect(html).not.toContain("<button");
        expect(html).not.toContain(`billingNotice.${kind}`);
        expect(html.match(/<a /g)).toHaveLength(1);
        expect(html).toContain(resolvePaymentUrl(locale).replace(/&/g, "&amp;"));
      }
    },
  );

  it("resolve goes to the GamePro ID with this client; popup closes by itself after 5 minutes", () => {
    expect(resolvePaymentUrl("en")).toBe(
      "https://id.gamepro.gg/account/billing/resolve?client=cs2pro&lang=en",
    );
    expect(NOTICE_AUTO_CLOSE_MS).toBe(300_000);
  });
});
