import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { TeamAccessGate } from "@/components/team/TeamAccessGate";
import { AppShell } from "@/components/layout/AppShell";
import { TeamCalendar } from "@/components/team/TeamCalendar";
import { useT } from "@/i18n";
import { getMyTeam } from "@/lib/team/teamCore.functions";

export const Route = createFileRoute("/_authenticated/team/calendar")({
  head: () => ({ meta: [{ title: "Calendário — CS2 PRO INSIGHTS" }] }),
  // `?new=1` (dashboard "Agendar evento") opens the calendar's own "Novo evento" form.
  validateSearch: (search: Record<string, unknown>): { new?: 1 } =>
    search["new"] === 1 || search["new"] === "1" ? { new: 1 } : {},
  component: TeamCalendarPage,
});

function TeamCalendarPage() {
  const t = useT();
  const search = Route.useSearch();
  const team = useQuery({ queryKey: ["team", "mine"], queryFn: () => getMyTeam() });
  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("team.eyebrow")}
          title={t("team.cal.pageTitle")}
          description={t("team.cal.description")}
        />
        <TeamAccessGate>
          {team.isLoading ? (
            <div className="h-48 animate-pulse rounded-xl border border-border bg-card" />
          ) : team.data ? (
            <TeamCalendar teamId={team.data.id} openCreate={search.new === 1} />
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
