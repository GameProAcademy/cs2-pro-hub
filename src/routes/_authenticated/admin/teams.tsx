import { createFileRoute } from "@tanstack/react-router";

import { AdminShell } from "@/components/admin/AdminShell";
import { TeamAdminPanel } from "@/components/admin/TeamAdminPanel";
import { PageHeader } from "@/components/common/PageHeader";
import { useT } from "@/i18n";

/** CS2 PRO TIMES — "Gestão de Times" (admin master only; every action re-checked by the RPCs). */
export const Route = createFileRoute("/_authenticated/admin/teams")({
  head: () => ({ meta: [{ title: "Gestão de Times — Administração CS2 PRO AI COACH" }] }),
  component: AdminTeamsPage,
});

function AdminTeamsPage() {
  const t = useT();
  const { adminSession } = Route.useRouteContext();
  return (
    <AdminShell session={adminSession}>
      <PageHeader
        eyebrow={t("adminx.group.product")}
        title={t("team.admin.title")}
        description={t("team.admin.subtitle")}
      />
      <TeamAdminPanel />
    </AdminShell>
  );
}
