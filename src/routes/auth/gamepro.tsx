import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { LoadingState } from "@/components/common/States";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { useT } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { readCallbackOutcome } from "@/lib/gameproId/config";
import { safeReturnTo } from "@/lib/postLogin";
import { mfaStep } from "@/lib/security/mfa";
import { finishSignIn } from "@/lib/security/postSignIn";
import { markSignIn } from "@/lib/startPanel";

/**
 * End of "Entrar com GamePro ID" (and of the silent single sign-on). Supabase Auth already did the
 * OIDC code exchange with id.gamepro.gg and put the session in the URL; the browser client reads
 * it on load. The tokens are removed from the address bar at once and the same fail-closed checks
 * as the password login apply (ban/lifecycle, active profile, optional MFA).
 */
export const Route = createFileRoute("/auth/gamepro")({
  head: () => ({ meta: [{ title: "GamePro ID — CS2 INSIGHTS" }] }),
  validateSearch: (search: Record<string, unknown>): { returnTo?: string; silent?: string } => {
    const returnTo = safeReturnTo(search["returnTo"]);
    return {
      ...(returnTo ? { returnTo } : {}),
      ...(search["silent"] === "1" || search["silent"] === 1 ? { silent: "1" } : {}),
    };
  },
  component: GameProIdCallbackPage,
});

function GameProIdCallbackPage() {
  const t = useT();
  const navigate = useNavigate();
  const { returnTo, silent } = Route.useSearch();
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const outcome = readCallbackOutcome(window.location.search, window.location.hash);
    const back = (gameproId?: "failed") =>
      navigate({
        to: "/login",
        search: { ...(returnTo ? { returnTo } : {}), ...(gameproId ? { gameproId } : {}) } as never,
        replace: true,
      });
    void (async () => {
      // Let the client finish reading the session from the URL before it is cleaned.
      const { data } = await supabase.auth.getSession();
      window.history.replaceState(null, "", window.location.pathname);
      if (outcome.kind === "silent_miss") return back();
      if (outcome.kind === "error" || !data.session) return back(silent ? undefined : "failed");
      const { data: user, error } = await supabase.auth.getUser();
      if (error || !user.user) return back("failed");
      markSignIn();
      if ((await mfaStep()) === "verify")
        return navigate({ to: "/mfa", search: returnTo ? { returnTo } : {}, replace: true });
      const next = await finishSignIn(user.user.id, returnTo);
      if (next.kind === "reactivate") return navigate({ to: "/reactivate", replace: true });
      if (next.kind === "mfa")
        return navigate({ to: "/mfa", search: returnTo ? { returnTo } : {}, replace: true });
      if (next.kind === "inactive") return back("failed");
      return navigate({ to: next.to, replace: true });
    })();
  }, [navigate, returnTo, silent]);

  return (
    <AuthLayout
      title={t("login.gameproId.signingIn")}
      subtitle={t("login.faceit.signingInSubtitle")}
    >
      <LoadingState />
    </AuthLayout>
  );
}
