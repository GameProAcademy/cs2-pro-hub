/**
 * Security Program — the account's own security page: optional two-step verification (Phase 2)
 * , the password change (re-authenticated) and, Phase 5, the sessions / last sign-in.
 */
import { createFileRoute } from "@tanstack/react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { AppShell } from "@/components/layout/AppShell";
import { PasswordCard } from "@/components/profile/PasswordCard";
import { MfaCard } from "@/components/security/MfaCard";
import { SessionsCard } from "@/components/security/SessionsCard";
import { useT } from "@/i18n";

export const Route = createFileRoute("/_authenticated/settings/security")({
  head: () => ({ meta: [{ title: "Segurança da conta — CS2 INSIGHTS" }] }),
  component: SecuritySettingsPage,
});

function SecuritySettingsPage() {
  const t = useT();
  return (
    <AppShell>
      <div className="space-y-6" data-security-page>
        <PageHeader
          eyebrow={t("secpage.eyebrow")}
          title={t("secpage.title")}
          description={t("secpage.desc")}
        />
        <div className="grid gap-5 lg:grid-cols-2">
          <MfaCard />
          <PasswordCard />
          <div className="lg:col-span-2">
            <SessionsCard />
          </div>
        </div>
      </div>
    </AppShell>
  );
}
