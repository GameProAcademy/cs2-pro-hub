import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { LoadingState } from "@/components/common/States";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { useT } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { checkSignIn } from "@/lib/account/accountLifecycle.functions";
import { fetchAccountStatus } from "@/lib/auth";
import { mfaStep } from "@/lib/security/mfa";
import { markSignIn } from "@/lib/startPanel";
import { parseFaceitHandover } from "@/lib/faceit/faceitLogin";

/**
 * PM5 — end of "Continue with FACEIT". The server callback put a one-time session token hash in
 * the URL FRAGMENT (never sent to a server or logged); it is removed from the address bar at
 * once and exchanged for a session with `verifyOtp`. The same active-account check as the
 * password login applies.
 */
export const Route = createFileRoute("/auth/faceit")({
  head: () => ({ meta: [{ title: "FACEIT — CS2 PRO INSIGHTS" }] }),
  component: FaceitHandoverPage,
});

function FaceitHandoverPage() {
  const t = useT();
  const navigate = useNavigate();
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const handover = parseFaceitHandover(window.location.hash);
    window.history.replaceState(null, "", window.location.pathname);
    const fail = () => navigate({ to: "/login", search: { faceit: "failed" }, replace: true });
    if (!handover) {
      fail();
      return;
    }
    void (async () => {
      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: handover.tokenHash,
        type: "magiclink",
      });
      if (error || !data.user) return fail();
      // PX 2.0 "Painel inicial": a marker only — access is decided by the server later.
      markSignIn();
      // Optional MFA: signing in with FACEIT replaces the password, never the second factor.
      if ((await mfaStep()) === "verify") return navigate({ to: "/mfa", replace: true });
      // Missão 3 (F2): same server-side sign-in check as the password login.
      const verdict = await checkSignIn()
        .then((r) => r.verdict)
        .catch(() => "blocked" as const);
      if (verdict === "reactivate") return navigate({ to: "/reactivate", replace: true });
      if (verdict !== "active" || (await fetchAccountStatus(data.user.id)) !== "active") {
        await supabase.auth.signOut();
        return fail();
      }
      // A new account lands on the FACEIT card (/profile), where the first sync shows.
      if (handover.created)
        navigate({
          to: "/profile",
          search: { connection: "faceit_success" } as never,
          replace: true,
        });
      else navigate({ to: "/dashboard", replace: true });
    })();
  }, [navigate]);

  return (
    <AuthLayout title={t("login.faceit.signingIn")} subtitle={t("login.faceit.signingInSubtitle")}>
      <LoadingState />
    </AuthLayout>
  );
}
