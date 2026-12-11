import { createFileRoute } from "@tanstack/react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { TeamAccessGate } from "@/components/team/TeamAccessGate";
import { AppShell } from "@/components/layout/AppShell";
import { MyTeamInvites } from "@/components/team/MyTeamInvites";
import { useT } from "@/i18n";

export const Route = createFileRoute("/_authenticated/team/invites")({
  head: () => ({ meta: [{ title: "Convites de times — CS2 PRO INSIGHTS" }] }),
  component: TeamInvitesPage,
});

function TeamInvitesPage() {
  const t = useT();
  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("team.eyebrow")}
          title={t("team.inv.myTitle")}
          description={t("team.inv.myBody")}
        />
        <TeamAccessGate>
          <MyTeamInvites />
        </TeamAccessGate>
      </div>
    </AppShell>
  );
}
