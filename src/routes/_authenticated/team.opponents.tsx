import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { TeamAccessGate } from "@/components/team/TeamAccessGate";
import { AppShell } from "@/components/layout/AppShell";
import { TeamOpponents } from "@/components/team/TeamOpponents";
import { useT } from "@/i18n";
import { getMyTeam } from "@/lib/team/teamCore.functions";

export const Route = createFileRoute("/_authenticated/team/opponents")({
  head: () => ({ meta: [{ title: "Adversários — CS2 PRO INSIGHTS" }] }),
  component: TeamOpponentsPage,
});

function TeamOpponentsPage() {
  const t = useT();
  const team = useQuery({ queryKey: ["team", "mine"], queryFn: () => getMyTeam() });
  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("team.eyebrow")}
          title={t("team.opp.pageTitle")}
          description={t("team.opp.description")}
        />
        <TeamAccessGate>
          {team.isLoading ? (
            <div className="h-48 animate-pulse rounded-xl border border-border bg-card" />
          ) : team.data ? (
            <TeamOpponents teamId={team.data.id} />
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
