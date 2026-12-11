import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { TeamAccessGate } from "@/components/team/TeamAccessGate";
import { AppShell } from "@/components/layout/AppShell";
import { TeamReview } from "@/components/team/TeamReview";
import { useT } from "@/i18n";
import { getMyTeam } from "@/lib/team/teamCore.functions";

export const Route = createFileRoute("/_authenticated/team/review")({
  head: () => ({ meta: [{ title: "Revisão do time — CS2 PRO INSIGHTS" }] }),
  component: TeamReviewPage,
});

function TeamReviewPage() {
  const t = useT();
  const team = useQuery({ queryKey: ["team", "mine"], queryFn: () => getMyTeam() });
  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("team.eyebrow")}
          title={t("team.review.title")}
          description={t("team.review.description")}
        />
        <TeamAccessGate>
          {team.isLoading ? (
            <div className="h-48 animate-pulse rounded-xl border border-border bg-card" />
          ) : team.data ? (
            <TeamReview teamId={team.data.id} />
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
