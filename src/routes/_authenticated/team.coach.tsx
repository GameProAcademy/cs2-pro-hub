import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { TeamAccessGate } from "@/components/team/TeamAccessGate";
import { AppShell } from "@/components/layout/AppShell";
import { TeamAssistant } from "@/components/team/TeamAssistant";
import { useT } from "@/i18n";
import { getMyTeam } from "@/lib/team/teamCore.functions";

export const Route = createFileRoute("/_authenticated/team/coach")({
  head: () => ({ meta: [{ title: "Assistente Técnico — CS2 PRO AI COACH" }] }),
  component: TeamCoachPage,
});

function TeamCoachPage() {
  const t = useT();
  const team = useQuery({ queryKey: ["team", "mine"], queryFn: () => getMyTeam() });
  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("team.eyebrow")}
          title={t("team.coach.title")}
          description={t("team.coach.description")}
        />
        <TeamAccessGate>
          {team.isLoading ? (
            <div className="h-48 animate-pulse rounded-xl border border-border bg-card" />
          ) : team.data ? (
            <TeamAssistant />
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
