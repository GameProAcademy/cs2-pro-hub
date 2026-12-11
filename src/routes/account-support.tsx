import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";

import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { useTurnstile } from "@/components/security/Turnstile";
import { sendAccountSupportMessage } from "@/lib/support/accountSupport.functions";

/**
 * Public support form linked from the "account deactivated by the GamePro team" e-mail
 * (2026-12-10). The person cannot sign in, so the in-app support page is out of reach.
 */
export const Route = createFileRoute("/account-support")({
  head: () => ({ meta: [{ title: "Suporte — CS2 PRO AI COACH" }] }),
  component: AccountSupportPage,
});

const tk = (k: string) => k as TranslationKey;

function AccountSupportPage() {
  const t = useT();
  const { locale } = useI18n();
  const [form, setForm] = useState({ name: "", email: "", message: "", website: "" });
  const [state, setState] = useState<
    "idle" | "sending" | "sent" | "rate_limited" | "failed" | "invalid" | "captcha"
  >("idle");
  // Security Program Phase 3 — Turnstile (only when the owner configured the site key).
  const captcha = useTurnstile("account_support");
  const [captchaKey, setCaptchaKey] = useState<
    "captcha.interaction" | "captcha.expired" | "captcha.timeout"
  >("captcha.timeout");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (state === "sending") return;
    const name = form.name.trim();
    const email = form.email.trim();
    const message = form.message.trim();
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || message.length < 10) {
      setState("invalid");
      return;
    }
    setState("sending");
    // PX 2.0: wait for the security check instead of reporting a challenge that is not shown.
    const cap = await captcha.obtain();
    if (!cap.proceed) {
      if (cap.messageKey !== "captcha.interaction") captcha.reset();
      setCaptchaKey(cap.messageKey);
      setState("captcha");
      return;
    }
    const r = await sendAccountSupportMessage({
      data: {
        name,
        email,
        message,
        locale,
        ...(form.website ? { website: form.website } : {}),
        ...(cap.token ? { captchaToken: cap.token } : {}),
      },
    }).catch(() => ({ ok: false as const, reason: "failed" as const }));
    captcha.reset();
    setState(r.ok ? "sent" : r.reason);
  }

  if (state === "sent")
    return (
      <AuthLayout
        title={t(tk("m3.accountSupport.sent.title"))}
        subtitle={t(tk("m3.accountSupport.sent.body"))}
      >
        <Button asChild variant="outline" className="w-full">
          <Link to="/login">{t(tk("m3.emailLink.toLogin"))}</Link>
        </Button>
      </AuthLayout>
    );

  return (
    <AuthLayout title={t(tk("m3.accountSupport.title"))} subtitle={t(tk("m3.accountSupport.body"))}>
      <form className="space-y-4" onSubmit={submit} noValidate data-support-form>
        <div className="space-y-1.5">
          <Label htmlFor="support-name">{t(tk("m3.accountSupport.name"))}</Label>
          <Input
            id="support-name"
            autoComplete="name"
            maxLength={80}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="support-email">{t(tk("m3.accountSupport.email"))}</Label>
          <Input
            id="support-email"
            type="email"
            autoComplete="email"
            maxLength={254}
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="support-message">{t(tk("m3.accountSupport.message"))}</Label>
          <textarea
            id="support-message"
            rows={6}
            maxLength={4000}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            value={form.message}
            onChange={(e) => setForm({ ...form, message: e.target.value })}
          />
        </div>
        {/* Honeypot: invisible to people, filled by bots. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label htmlFor="support-website">Website</label>
          <input
            id="support-website"
            tabIndex={-1}
            autoComplete="off"
            value={form.website}
            onChange={(e) => setForm({ ...form, website: e.target.value })}
          />
        </div>
        {captcha.widget}
        {state === "captcha" ? (
          <p className="text-sm text-destructive" role="alert">
            {t(captchaKey)}
          </p>
        ) : null}
        {state === "invalid" || state === "rate_limited" || state === "failed" ? (
          <p className="text-sm text-destructive" role="alert">
            {t(tk(`m3.accountSupport.error.${state}`))}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={state === "sending"}>
          {t(tk(state === "sending" ? "m3.accountSupport.sending" : "m3.accountSupport.send"))}
        </Button>
        <Button asChild variant="ghost" className="w-full">
          <Link to="/login">{t(tk("m3.emailLink.toLogin"))}</Link>
        </Button>
      </form>
    </AuthLayout>
  );
}
