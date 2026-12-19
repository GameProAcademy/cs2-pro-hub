import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import gameproSymbol from "@/assets/gamepro-symbol.png";
import { LoadingState } from "@/components/common/States";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { startGameProIdSignIn } from "@/lib/gameproId/signIn";
import { safeReturnTo } from "@/lib/postLogin";

/**
 * Create account = create a GamePro ID (owner decision, 2026-12-19): one account and one password
 * for every GamePro product. This page only hands over to id.gamepro.gg, opened on "create
 * account"; the person comes back here signed in.
 */
export const Route = createFileRoute("/register")({
  head: () => ({ meta: [{ title: "Criar conta — CS2 INSIGHTS" }] }),
  component: RegisterPage,
});

function RegisterPage() {
  const t = useT();
  const [failed, setFailed] = useState(false);
  const go = () => {
    let returnTo: string | undefined;
    try {
      // A team invite opened before signing up comes back to the invite.
      returnTo = safeReturnTo(sessionStorage.getItem("cs2pro.teamInvite")) ?? undefined;
    } catch {
      returnTo = undefined;
    }
    void startGameProIdSignIn({ returnTo, register: true }).then((ok) => setFailed(!ok));
  };
  useEffect(go, []);

  return (
    <AuthLayout
      legalLinks
      title={t("login.gameproId.signingIn")}
      subtitle={t("login.gameproId.only")}
    >
      {failed ? (
        <Button type="button" className="w-full" onClick={go}>
          <img src={gameproSymbol} alt="" className="size-4" />
          {t("login.gameproId.continue")}
        </Button>
      ) : (
        <LoadingState />
      )}
    </AuthLayout>
  );
}
