import { createFileRoute } from "@tanstack/react-router";

import { AdminPanel } from "@/components/admin/AdminKit";
import { AdminShell } from "@/components/admin/AdminShell";
import { SupportEmailCard } from "@/components/admin/SupportEmailCard";
import { SupportReportsPanel } from "@/components/admin/SupportReportsPanel";
import { PageHeader } from "@/components/common/PageHeader";
import { useT } from "@/i18n";

/**
 * VGL Admin 1.0 — e-mail and support (moved out of the overview).
 *
 * The card is the existing one: same status read (`getSupportEmailStatus`), same test send with
 * its server-side rate limit (one message every 10 minutes). Nothing new is sent or stored.
 */
export const Route = createFileRoute("/_authenticated/admin/support")({
  head: () => ({ meta: [{ title: "E-mail e suporte — Administração CS2 PRO INSIGHTS" }] }),
  component: AdminSupportPage,
});

function AdminSupportPage() {
  const t = useT();
  const { adminSession } = Route.useRouteContext();
  return (
    <AdminShell session={adminSession}>
      <PageHeader
        eyebrow={t("adminx.group.system")}
        title={t("adminx.support.title")}
        description={t("adminx.support.subtitle")}
      />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <SupportEmailCard />
        <AdminPanel title={t("adminx.support.howTitle")}>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li>{t("adminx.support.how1")}</li>
            <li>{t("adminx.support.how2")}</li>
            <li>{t("adminx.support.how3")}</li>
          </ul>
        </AdminPanel>
      </div>
      <div className="mt-6">
        <SupportReportsPanel />
      </div>
    </AdminShell>
  );
}
