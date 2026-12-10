/**
 * Security Program — the account's own security page: optional two-step verification (Phase 2)
 * and the password change (re-authenticated). Sessions and recent activity land here in Phase 5.
 */
import { createFileRoute } from "@tanstack/react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { AppShell } from "@/components/layout/AppShell";
import { PasswordCard } from "@/components/profile/PasswordCard";
import { MfaCard } from "@/components/security/MfaCard";
import { useT } from "@/i18n";

export const Route = createFileRoute("/_authenticated/settings/security")({
  head: () => ({ meta: [{ title: "Segurança da conta — CS2 PRO" }] }),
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
        </div>
      </div>
    </AppShell>
  );
}
