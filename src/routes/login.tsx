import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import gameproSymbol from "@/assets/gamepro-symbol.png";
import { LoadingState } from "@/components/common/States";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { fetchAccountStatus } from "@/lib/auth";
import { getAdminSessionProbe } from "@/lib/admin.functions";
import { signingOut } from "@/lib/gameproId/config";
import { startGameProIdSignIn } from "@/lib/gameproId/signIn";
import { postLoginTarget, safeReturnTo } from "@/lib/postLogin";
import { mfaStep } from "@/lib/security/mfa";

/**
 * Sign-in = GamePro ID, the only way to sign in or create an account in every GamePro product
 * (owner decision, 2026-12-19). There is no local e-mail/password form any more: this page resumes
 * a valid local session, otherwise it goes straight to id.gamepro.gg. Already signed in there →
 * back here at once, signed in, without typing anything.
 */
export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Entrar — CS2 INSIGHTS" },
      {
        name: "description",
        content: "Entre no CS2 INSIGHTS com o seu GamePro ID.",
      },
      { property: "og:title", content: "Entrar — CS2 INSIGHTS" },
      {
        property: "og:description",
        content: "Plataforma de análise de performance e treinamento personalizado para CS2.",
      },
    ],
  }),
  // `returnTo`: the in-app page the visitor was sent away from (validated, never an auth page or
  // another origin). `gameproId=failed`: the GamePro ID sign-in did not finish (no auto-redirect,
  // so a refused account never loops).
  validateSearch: (
    search: Record<string, unknown>,
  ): { returnTo?: string; gameproId?: "failed" } => {
    const returnTo = safeReturnTo(search["returnTo"]);
    return {
      ...(search["gameproId"] === "failed" ? { gameproId: "failed" as const } : {}),
      ...(returnTo ? { returnTo } : {}),
    };
  },
  component: LoginPage,
});

function LoginPage() {
  const t = useT();
  const navigate = useNavigate();
  const { returnTo, gameproId } = Route.useSearch();
  const [state, setState] = useState<"working" | "failed" | "idle">(
    gameproId ? "failed" : "working",
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data: local } = await supabase.auth.getSession();
        if (local.session) {
          // A session already persisted here is checked with the Auth server (a revoked one is
          // cleared, never reused).
          const { data, error } = await supabase.auth.getUser();
          if (error || !data.user) {
            await supabase.auth.signOut({ scope: "local" });
          } else {
            if ((await mfaStep()) === "verify") {
              if (!cancelled)
                navigate({ to: "/mfa", search: returnTo ? { returnTo } : {}, replace: true });
              return;
            }
            if ((await fetchAccountStatus(data.user.id)) === "active") {
              let isAdmin = false;
              if (!safeReturnTo(returnTo)) {
                try {
                  isAdmin = !!(await getAdminSessionProbe())?.isMaster;
                } catch {
                  isAdmin = false;
                }
              }
              if (!cancelled)
                navigate({ to: postLoginTarget({ returnTo, isAdmin }), replace: true });
              return;
            }
          }
        }
        if (gameproId) return;
        // Just signed out (or leaving to sign out): never start a sign-in; show the button.
        if (signingOut(window.sessionStorage)) {
          if (!cancelled) setState("idle");
          return;
        }
        if (!(await startGameProIdSignIn({ returnTo })) && !cancelled) setState("failed");
      } catch {
        if (!cancelled) setState("failed");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state === "working") {
    return (
      <AuthLayout
        title={t("login.gameproId.signingIn")}
        subtitle={t("login.faceit.signingInSubtitle")}
      >
        <LoadingState />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout legalLinks title={t("login.title")} subtitle={t("login.gameproId.only")}>
      {state === "failed" ? (
        <p role="alert" className="mb-4 text-sm text-destructive" data-gamepro-id-login-result>
          {t("login.gameproId.failed")}
        </p>
      ) : null}
      <Button
        type="button"
        className="w-full"
        data-gamepro-id-login
        onClick={() => void startGameProIdSignIn({ returnTo })}
      >
        {/* Ícone GamePro todo preto, para contrastar com o botão verde (igual à Academy). */}
        <img src={gameproSymbol} alt="" data-gamepro-icon className="size-5 brightness-0" />
        {t("login.gameproId.continue")}
      </Button>
    </AuthLayout>
  );
}
