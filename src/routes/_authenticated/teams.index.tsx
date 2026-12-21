import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { AppShell } from "@/components/layout/AppShell";
import { TeamFinder, type FinderTab } from "@/components/team/TeamFinder";
import { PlayerOnlyGate } from "@/components/team/PlayerOnlyGate";
import { useT } from "@/i18n";
import { getMyTeamState } from "@/lib/team/teamCore.functions";

/** CS2 PRO TIMES — "Buscar Times" (Team Finder). */
export const Route = createFileRoute("/_authenticated/teams/")({
  head: () => ({ meta: [{ title: "Buscar Times — CS2 INSIGHTS" }] }),
  // ?tab=applications opens "Candidaturas e Convites" (card on /team; /team/invites redirects here,
  // so invite notifications, whose links cannot carry a query string, still land in this tab)
  validateSearch: (search: Record<string, unknown>): { tab?: FinderTab } =>
    search["tab"] === "applications" ? { tab: "applications" } : {},
  component: TeamsFinderPage,
});

function TeamsFinderPage() {
  const t = useT();
  const state = useQuery({ queryKey: ["team", "my-state"], queryFn: () => getMyTeamState() });
  const { tab } = Route.useSearch();
  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("team.eyebrow")}
          title={t("team.finder.title")}
          description={t("team.finder.description")}
        />
        <PlayerOnlyGate>
          <TeamFinder inTeam={Boolean(state.data?.team)} initialTab={tab} />
        </PlayerOnlyGate>
      </div>
    </AppShell>
  );
}
