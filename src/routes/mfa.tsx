/**
 * Second step of the sign-in, ONLY for accounts that turned on two-step verification.
 *
 * Advanced Defense §1.2: the code is sent to the account's own e-mail by the server
 * (`sendSecondFactorCode`) and checked by the server (`verifySecondFactorCode`). Until then the
 * database serves nothing to this session (`caller_account_access()` = 'mfa_required'), so this
 * page only talks to those two server functions. Accounts without the step are sent on at once.
 * An account that still has a legacy authenticator-app factor enters that app's code instead.
 */
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { SafeForm } from "@/components/common/SafeForm";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { safeReturnTo } from "@/lib/postLogin";
import {
  listTotpFactors,
  mfaStep,
  normalizeTotp,
  secondFactorErrorKey,
  verifyTotp,
} from "@/lib/security/mfa";
import { finishSignIn } from "@/lib/security/postSignIn";
import {
  getSecondFactorState,
  sendSecondFactorCode,
  verifySecondFactorCode,
} from "@/lib/security/secondFactor.functions";

export const Route = createFileRoute("/mfa")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { returnTo?: string } => {
    const returnTo = safeReturnTo(search["returnTo"]);
    return returnTo ? { returnTo } : {};
  },
  head: () => ({ meta: [{ title: "Verificação em duas etapas — CS2 INSIGHTS" }] }),
  component: MfaChallengePage,
});

const RESEND_SECONDS = 60;

function MfaChallengePage() {
  const t = useT();
  const navigate = useNavigate();
  const { returnTo } = Route.useSearch();
  const [mode, setMode] = useState<"loading" | "email" | "totp">("loading");
  const [email, setEmail] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const sentOnce = useRef(false);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  async function proceed() {
    const { data } = await supabase.auth.getUser();
    if (!data.user) return navigate({ to: "/login", replace: true });
    const next = await finishSignIn(data.user.id, returnTo);
    // Still held by the database (e.g. a legacy authenticator AND the e-mail step): next step.
    if (next.kind === "mfa") return void load();
    if (next.kind === "reactivate") return navigate({ to: "/reactivate", replace: true });
    if (next.kind === "inactive") return navigate({ to: "/login", replace: true });
    return navigate({ to: next.to, replace: true });
  }

  async function send() {
    setBusy(true);
    setError(null);
    const r = await sendSecondFactorCode({ data: { purpose: "sign_in" } }).catch(() => null);
    setBusy(false);
    if (!r) return setError(t("mfa.errorGeneric"));
    if (r.ok) {
      setEmail(r.email);
      setWait(RESEND_SECONDS);
      return;
    }
    if (r.reason === "state") return void proceed(); // already verified (other tab) or turned off
    setError(t(secondFactorErrorKey(r.reason)));
    if (r.retryAfter) setWait(Math.min(r.retryAfter, 15 * 60));
  }

  async function load() {
    const { data } = await supabase.auth.getUser();
    if (!data.user) {
      void navigate({ to: "/login", replace: true });
      return;
    }
    const state = await getSecondFactorState().catch(() => null);
    if (state?.legacyTotp) {
      setCode("");
      setMode("totp");
      return;
    }
    if (!state?.pending && (await mfaStep()) === "none") {
      void proceed();
      return;
    }
    setEmail(state?.email ?? null);
    setCode("");
    setMode("email");
    if (!sentOnce.current) {
      sentOnce.current = true;
      await send();
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount by design
  }, []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    const value = normalizeTotp(code);
    if (!value) return setError(t("mfa.err.invalid"));
    setBusy(true);
    if (mode === "totp") {
      let ok = false;
      for (const f of (await listTotpFactors()).filter((x) => x.status === "verified")) {
        if (await verifyTotp(f.id, value)) {
          ok = true;
          break;
        }
      }
      setBusy(false);
      if (!ok) {
        setCode("");
        return setError(t("mfa.err.invalid"));
      }
      return void proceed();
    }
    const r = await verifySecondFactorCode({ data: { purpose: "sign_in", code: value } }).catch(
      () => null,
    );
    setBusy(false);
    if (r?.ok) return void proceed();
    setCode("");
    setError(t(r ? secondFactorErrorKey(r.reason) : "mfa.errorGeneric"));
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    void navigate({ to: "/login", replace: true });
  }

  if (mode === "loading") {
    return (
      <AuthLayout title={t("mfa.challengeTitle")}>
        <Loader2
          className="mx-auto size-6 animate-spin text-primary motion-reduce:animate-none"
          aria-hidden
        />
      </AuthLayout>
    );
  }

  const subtitle =
    mode === "totp"
      ? t("mfa.legacyHint")
      : t("mfa.challengeSubtitle").replace("{email}", email ?? "e-mail");

  return (
    <AuthLayout title={t("mfa.challengeTitle")} subtitle={subtitle}>
      <SafeForm className="space-y-4" onSubmit={handleSubmit} noValidate>
        <div className="space-y-2">
          <Label htmlFor="mfa-code">
            {mode === "totp" ? t("mfa.legacyCodeLabel") : t("mfa.codeLabel")}
          </Label>
          <Input
            id="mfa-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            disabled={busy}
            autoFocus
          />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          {t("mfa.verify")}
        </Button>
        {mode === "email" ? (
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={busy || wait > 0}
            onClick={() => void send()}
            data-testid="mfa-resend"
          >
            {wait > 0 ? t("mfa.resendIn").replace("{s}", String(wait)) : t("mfa.resend")}
          </Button>
        ) : null}
        {mode === "email" ? (
          <p className="text-xs leading-relaxed text-muted-foreground">{t("mfa.noEmail")}</p>
        ) : null}
        <Button type="button" variant="ghost" className="w-full" onClick={handleSignOut}>
          {t("mfa.signOut")}
        </Button>
      </SafeForm>
    </AuthLayout>
  );
}
