import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { LoadingState } from "@/components/common/States";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { useT, type TranslationKey } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { checkSignIn } from "@/lib/account/accountLifecycle.functions";
import { consumeEmailSignIn, tokenFromHash } from "@/lib/account/emailLinks.functions";
import { fetchAccountStatus } from "@/lib/auth";
import { mfaStep } from "@/lib/security/mfa";
import { markSignIn } from "@/lib/startPanel";

/**
 * One-click sign-in from an account e-mail (2026-12-10). The token arrives in the URL FRAGMENT
 * (never sent to a server), is removed from the address bar at once and exchanged by a POST
 * for a one-time session token hash; then the same sign-in check as the password login runs.
 */
export const Route = createFileRoute("/auth/link")({
  ssr: false,
  head: () => ({ meta: [{ title: "CS2 PRO INSIGHTS" }] }),
  component: EmailLinkPage,
});

const tk = (k: string) => k as TranslationKey;

function EmailLinkPage() {
  const t = useT();
  const navigate = useNavigate();
  const ran = useRef(false);
  const [failure, setFailure] = useState<"invalid" | "blocked" | null>(null);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const token = tokenFromHash(window.location.hash);
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) {
      setFailure("invalid");
      return;
    }
    void (async () => {
      const result = await consumeEmailSignIn({ data: { token } }).catch(() => null);
      if (!result?.ok) {
        setFailure(result && !result.ok ? result.reason : "invalid");
        return;
      }
      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: result.tokenHash,
        type: "magiclink",
      });
      if (error || !data.user) {
        setFailure("invalid");
        return;
      }
      // PX 2.0 "Painel inicial": a marker only — access is decided by the server later.
      markSignIn();
      // Optional MFA: an e-mail link replaces the password, never the second factor.
      if ((await mfaStep()) === "verify") return navigate({ to: "/mfa", replace: true });
      const verdict = await checkSignIn()
        .then((r) => r.verdict)
        .catch(() => "blocked" as const);
      if (verdict === "reactivate") return navigate({ to: "/reactivate", replace: true });
      if (verdict !== "active" || (await fetchAccountStatus(data.user.id)) !== "active") {
        await supabase.auth.signOut();
        setFailure("blocked");
        return;
      }
      navigate({ to: "/dashboard", replace: true });
    })();
  }, [navigate]);

  if (!failure)
    return (
      <AuthLayout title={t(tk("m3.emailLink.signingIn"))}>
        <LoadingState />
      </AuthLayout>
    );
  return (
    <AuthLayout
      title={t(tk(`m3.emailLink.${failure}.title`))}
      subtitle={t(tk(`m3.emailLink.${failure}.body`))}
    >
      <Button asChild className="w-full">
        <Link to="/login">{t(tk("m3.emailLink.toLogin"))}</Link>
      </Button>
    </AuthLayout>
  );
}
