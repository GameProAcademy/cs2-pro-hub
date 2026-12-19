import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";

import { LoadingState } from "@/components/common/States";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { useT } from "@/i18n";
import { GAMEPRO_ID_ISSUER } from "@/lib/gameproId/config";

/**
 * The password is the GamePro ID password (one for every GamePro product). Old reset links and
 * "forgot password" land on the GamePro ID's own page.
 */
export const Route = createFileRoute("/reset-password")({
  head: () => ({ meta: [{ title: "Senha — CS2 INSIGHTS" }] }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const t = useT();
  useEffect(() => {
    window.location.replace(new URL("/account/password/forgot", GAMEPRO_ID_ISSUER).toString());
  }, []);
  return (
    <AuthLayout title={t("login.gameproId.signingIn")} subtitle={t("login.gameproId.only")}>
      <LoadingState />
    </AuthLayout>
  );
}
