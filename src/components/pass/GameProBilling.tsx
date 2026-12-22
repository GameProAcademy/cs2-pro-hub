import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ChevronDown, CreditCard, Crown } from "lucide-react";

import { useI18n, useT } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { GAMEPRO_ID_CLIENT_ID, GAMEPRO_ID_ISSUER } from "@/lib/gameproId/config";

/**
 * Missão 3.0 — CS2 INSIGHTS side of the GamePro billing. Everything here is read from the snapshot the
 * GamePro Core sends (`entitlements.update` → `my_gamepro_access()`): no second source of truth, and the
 * platform never interprets the Stripe subscription itself.
 */
export type BillingNoticeKind = "payment_declined" | "grace" | "past_due" | "dispute";
const NOTICE_KINDS: BillingNoticeKind[] = ["payment_declined", "grace", "past_due", "dispute"];

export interface PassSubscription {
  plan: string;
  status: "active" | "grace" | "suspended";
  amount: number | null;
  currency: string | null;
  interval: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  invoices: { date: string; amount: number; currency: string; status: string }[];
}

export interface GameProAccess {
  apps: string[];
  insights: "active" | "grace" | "none";
  billing: BillingNoticeKind | null;
  subscription: PassSubscription | null;
}

const str = (v: unknown) => (typeof v === "string" ? v : null);

interface RawInvoice {
  date?: unknown;
  amount?: unknown;
  currency?: unknown;
  status?: unknown;
}
interface RawSubscription {
  plan?: unknown;
  status?: unknown;
  amount?: unknown;
  currency?: unknown;
  interval?: unknown;
  current_period_end?: unknown;
  cancel_at_period_end?: unknown;
  invoices?: unknown;
}

export function accessFromSnapshot(raw: unknown): GameProAccess {
  const r = (raw ?? {}) as {
    entitlements?: unknown;
    billing?: { kind?: unknown } | null;
    subscription?: RawSubscription | null;
  };
  const ents = Array.isArray(r.entitlements)
    ? (r.entitlements as { app?: unknown; entitlement?: unknown; status?: unknown }[])
    : [];
  const mine = ents.find((e) => e.app === "cs2pro" && e.entitlement === "all_access");
  const s = r.subscription && typeof r.subscription === "object" ? r.subscription : null;
  const status = str(s?.status);
  return {
    apps: [...new Set(ents.map((e) => String(e.app ?? "")).filter(Boolean))],
    insights: mine?.status === "active" ? "active" : mine?.status === "grace" ? "grace" : "none",
    billing: NOTICE_KINDS.find((k) => k === r.billing?.kind) ?? null,
    subscription:
      s && (status === "active" || status === "grace" || status === "suspended")
        ? {
            plan: str(s.plan) ?? "Passe GamePro",
            status,
            amount: typeof s.amount === "number" ? s.amount : null,
            currency: str(s.currency),
            interval: str(s.interval),
            currentPeriodEnd: str(s.current_period_end),
            cancelAtPeriodEnd: s.cancel_at_period_end === true,
            invoices: Array.isArray(s.invoices)
              ? (s.invoices as RawInvoice[])
                  .filter((i) => typeof i.amount === "number" && typeof i.date === "string")
                  .slice(0, 6)
                  .map((i) => ({
                    date: String(i.date),
                    amount: Number(i.amount),
                    currency: String(i.currency ?? ""),
                    status: String(i.status ?? ""),
                  }))
              : [],
          }
        : null,
  };
}

export const GAMEPRO_ACCESS_QUERY_KEY = ["gamepro-access"] as const;

export function useGameProAccess() {
  return useQuery({
    queryKey: GAMEPRO_ACCESS_QUERY_KEY,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_gamepro_access" as never);
      if (error) throw error;
      return accessFromSnapshot(data);
    },
    staleTime: 60_000,
  });
}

export function resolvePaymentUrl(locale: string): string {
  const url = new URL("/account/billing/resolve", GAMEPRO_ID_ISSUER);
  url.searchParams.set("client", GAMEPRO_ID_CLIENT_ID);
  url.searchParams.set("lang", locale);
  return url.toString();
}

export function manageSubscriptionUrl(locale: string): string {
  return `${GAMEPRO_ID_ISSUER}/account/subscription?lang=${encodeURIComponent(locale)}`;
}

/** The popup closes on its own after 5 minutes and comes back on every navigation, reload or session. */
export const NOTICE_AUTO_CLOSE_MS = 5 * 60 * 1000;

/** Global payment popup: mounted once in the authenticated layout, keyed by the current path. */
export function PaymentNotice({ pathname }: { pathname: string }) {
  const access = useGameProAccess();
  const kind = access.data?.billing ?? null;
  return kind ? <PaymentNoticeDialog key={pathname} kind={kind} /> : null;
}

export function PaymentNoticeDialog({ kind }: { kind: BillingNoticeKind }) {
  const t = useT();
  const { locale } = useI18n();
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setOpen(false), NOTICE_AUTO_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-background/70 p-4 backdrop-blur-md"
      data-payment-notice={kind}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="payment-notice-title"
        aria-describedby="payment-notice-body"
        className="relative w-full max-w-md overflow-hidden rounded-2xl border border-primary/30 bg-card/60 p-6 text-center shadow-[0_0_40px_hsl(var(--primary)/0.2)] backdrop-blur-xl sm:p-8"
      >
        <CreditCard className="mx-auto h-10 w-10 text-primary" aria-hidden="true" />
        <h2 id="payment-notice-title" className="mt-4 font-display text-2xl font-bold">
          {t(`billingNotice.${kind}.title`)}
        </h2>
        <p id="payment-notice-body" className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {t(`billingNotice.${kind}.body`)}
        </p>
        <a
          href={resolvePaymentUrl(locale)}
          data-payment-resolve
          autoFocus
          className="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-5 font-semibold text-primary-foreground hover:brightness-110"
        >
          {t("billingNotice.resolve")}
        </a>
      </div>
    </div>
  );
}

const APP_NAME: Record<string, string> = {
  cs2pro: "CS2 INSIGHTS",
  academy: "GamePro Academy",
  community: "GamePro Community",
};

function money(cents: number | null, currency: string | null, locale: string): string {
  if (cents === null || !currency) return "—";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: currency.toUpperCase(),
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

function day(iso: string | null, locale: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString(locale, { dateStyle: "medium" });
}

/**
 * "Seu Passe" card (profile). Data from the GamePro Core snapshot only. `compact` keeps the plan,
 * its status, the next date and the action in view; amounts, rights and invoices open on demand.
 */
export function SeuPasseCard({ compact = false }: { compact?: boolean } = {}) {
  const t = useT();
  const { locale } = useI18n();
  const access = useGameProAccess();
  const a = access.data;
  const s = a?.subscription ?? null;
  const statusKey = !s
    ? "none"
    : s.status === "active" && s.cancelAtPeriodEnd
      ? "canceling"
      : s.status;
  const row = (label: string, value: string, key: string) => (
    <div className="flex justify-between gap-4 py-1.5 text-sm" data-pass-row={key}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
  const statusRow = row(t("seuPasse.status"), t(`seuPasse.status.${statusKey}`), "status");
  const amountRows = s ? (
    <>
      {row(t("seuPasse.amount"), money(s.amount, s.currency, locale), "amount")}
      {row(
        t("seuPasse.cycle"),
        s.interval === "year"
          ? t("seuPasse.cycle.year")
          : s.interval === "month"
            ? t("seuPasse.cycle.month")
            : "—",
        "cycle",
      )}
    </>
  ) : null;
  const dateRow = !s
    ? null
    : s.cancelAtPeriodEnd
      ? row(t("seuPasse.endsOn"), day(s.currentPeriodEnd, locale), "ends")
      : row(t("seuPasse.nextRenewal"), day(s.currentPeriodEnd, locale), "renewal");
  const paymentRow = row(
    t("seuPasse.payment"),
    a?.billing ? t(`billingNotice.${a.billing}.title`) : s ? t("seuPasse.paymentOk") : "—",
    "payment",
  );
  const rightsRow = row(
    t("seuPasse.rights"),
    a && a.apps.length ? a.apps.map((x) => APP_NAME[x] ?? x).join(", ") : "—",
    "rights",
  );
  const invoices =
    s && s.invoices.length ? (
      <div className="mt-4">
        <p className="text-xs uppercase tracking-wider text-muted-foreground">
          {t("seuPasse.history")}
        </p>
        <ul className="mt-2 space-y-1 text-sm" data-pass-invoices>
          {s.invoices.map((i) => (
            <li key={`${i.date}-${i.amount}`} className="flex flex-wrap justify-between gap-x-3">
              <span>{day(i.date, locale)}</span>
              <span>{money(i.amount, i.currency, locale)}</span>
              <span className="text-muted-foreground">
                {t(`seuPasse.invoice.${i.status === "paid" ? "paid" : "open"}`)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    ) : null;
  return (
    <section
      data-seu-passe
      className="rounded-2xl border border-border bg-card/80 p-5"
      aria-labelledby="seu-passe-title"
    >
      <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-primary">
        <Crown className="h-4 w-4" aria-hidden="true" />
        <span id="seu-passe-title">{t("seuPasse.title")}</span>
      </div>
      {access.isLoading ? (
        <p className="mt-3 text-sm text-muted-foreground">{t("seuPasse.loading")}</p>
      ) : (
        <>
          <p className="mt-3 font-display text-xl font-bold" data-pass-status={statusKey}>
            {s ? s.plan : t("seuPasse.noPlan")}
          </p>
          <dl className="mt-3 divide-y divide-border/60">
            {statusRow}
            {compact ? null : amountRows}
            {dateRow}
            {/* A payment problem is never hidden behind the details. */}
            {compact && !a?.billing ? null : paymentRow}
            {compact && s ? null : rightsRow}
          </dl>
          {compact && s ? (
            <details className="group mt-2" data-pass-details>
              <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                <ChevronDown
                  className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                  aria-hidden="true"
                />
                {t("pf2.pass.details")}
              </summary>
              <dl className="divide-y divide-border/60">
                {amountRows}
                {a?.billing ? null : paymentRow}
                {rightsRow}
              </dl>
              {invoices}
            </details>
          ) : (
            invoices
          )}
          <a
            href={manageSubscriptionUrl(locale)}
            data-pass-manage
            className="mt-5 inline-flex min-h-10 items-center rounded-md border border-border px-4 text-sm font-semibold hover:border-primary hover:text-primary"
          >
            {s ? t("seuPasse.manage") : t("pass.subscribe")}
          </a>
        </>
      )}
    </section>
  );
}
