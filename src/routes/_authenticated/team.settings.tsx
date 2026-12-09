import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { TeamAccessGate } from "@/components/team/TeamAccessGate";
import { AppShell } from "@/components/layout/AppShell";
import { TeamSettings } from "@/components/team/TeamSettings";
import { useT } from "@/i18n";
import { getMyTeam } from "@/lib/team/teamCore.functions";

export const Route = createFileRoute("/_authenticated/team/settings")({
  head: () => ({ meta: [{ title: "Configurações do time — CS2 PRO AI COACH" }] }),
  component: TeamSettingsPage,
});

function TeamSettingsPage() {
  const t = useT();
  const team = useQuery({ queryKey: ["team", "mine"], queryFn: () => getMyTeam() });
  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("team.eyebrow")}
          title={t("team.set.title")}
          description={t("team.set.description")}
        />
        <TeamAccessGate>
          {team.isLoading ? (
            <div className="h-64 animate-pulse rounded-xl border border-border bg-card" />
          ) : team.data ? (
            <TeamSettings team={team.data} key={team.data.id} />
          ) : (
            <Link to="/team/activate" className="text-sm font-semibold text-primary">
              {t("team.home.activate")}
            </Link>
          )}
        </TeamAccessGate>
      </div>
    </AppShell>
  );
}
