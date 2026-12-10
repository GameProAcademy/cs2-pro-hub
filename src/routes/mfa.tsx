/**
 * Security Program Phase 2 — second step of the sign-in, ONLY for accounts that chose MFA.
 *
 * Reached from /login (and from the authenticated gate) when the account has a verified TOTP
 * factor and this session is still AAL1. Until the code is verified the database serves nothing
 * to this session (`caller_account_access()` = 'mfa_required'), so this page talks only to the
 * auth server. Accounts without MFA never see it: they are sent on immediately.
 */
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { SafeForm } from "@/components/common/SafeForm";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { safeReturnTo } from "@/lib/postLogin";
import { listTotpFactors, mfaStep, normalizeTotp, verifyTotp } from "@/lib/security/mfa";
import { finishSignIn } from "@/lib/security/postSignIn";

export const Route = createFileRoute("/mfa")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { returnTo?: string } => {
    const returnTo = safeReturnTo(search["returnTo"]);
    return returnTo ? { returnTo } : {};
  },
  head: () => ({ meta: [{ title: "Verificação em duas etapas — CS2 PRO" }] }),
  component: MfaChallengePage,
});

function MfaChallengePage() {
  const t = useT();
  const navigate = useNavigate();
  const { returnTo } = Route.useSearch();
  const [ready, setReady] = useState(false);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function proceed(userId: string) {
    const next = await finishSignIn(userId, returnTo);
    if (next.kind === "reactivate") return navigate({ to: "/reactivate", replace: true });
    if (next.kind === "inactive") return navigate({ to: "/login", replace: true });
    return navigate({ to: next.to, replace: true });
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.auth.getUser();
      if (cancelled) return;
      if (!data.user) {
        void navigate({ to: "/login", replace: true });
        return;
      }
      // No second step pending (no MFA, or already verified): carry on as a normal sign-in.
      if ((await mfaStep()) === "none") {
        if (!cancelled) void proceed(data.user.id);
        return;
      }
      if (!cancelled) setReady(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount by design
  }, []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (loading) return;
    setError(null);
    const totp = normalizeTotp(code);
    if (!totp) return setError(t("mfa.errorCode"));
    setLoading(true);
    const factors = (await listTotpFactors()).filter((f) => f.status === "verified");
    let ok = false;
    // Any of the account's verified authenticators (main or backup device) is accepted.
    for (const factor of factors) {
      if (await verifyTotp(factor.id, totp)) {
        ok = true;
        break;
      }
    }
    if (!ok) {
      setLoading(false);
      setCode("");
      return setError(t("mfa.errorCode"));
    }
    const { data } = await supabase.auth.getUser();
    if (!data.user) return navigate({ to: "/login", replace: true });
    await proceed(data.user.id);
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    void navigate({ to: "/login", replace: true });
  }

  if (!ready) {
    return (
      <AuthLayout title={t("mfa.challengeTitle")}>
        <Loader2
          className="mx-auto size-6 animate-spin text-primary motion-reduce:animate-none"
          aria-hidden
        />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t("mfa.challengeTitle")} subtitle={t("mfa.challengeSubtitle")}>
      <SafeForm className="space-y-4" onSubmit={handleSubmit} noValidate>
        <div className="space-y-2">
          <Label htmlFor="mfa-code">{t("mfa.codeLabel")}</Label>
          <Input
            id="mfa-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            disabled={loading}
            autoFocus
          />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          {t("mfa.verify")}
        </Button>
        <p className="text-xs leading-relaxed text-muted-foreground">{t("mfa.lostDevice")}</p>
        <Button type="button" variant="ghost" className="w-full" onClick={handleSignOut}>
          {t("mfa.signOut")}
        </Button>
      </SafeForm>
    </AuthLayout>
  );
}
