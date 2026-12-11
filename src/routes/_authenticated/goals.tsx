import { createFileRoute } from "@tanstack/react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { AppShell } from "@/components/layout/AppShell";
import { ProfileGoals } from "@/components/goals/ProfileGoals";
import { GoalsPanel } from "@/components/notifications/GoalsPanel";
import { useT } from "@/i18n";
import { CoachWordCard } from "@/components/coachWord/CoachWordCard";

export const Route = createFileRoute("/_authenticated/goals")({
  head: () => ({ meta: [{ title: "Objetivos — CS2 PRO INSIGHTS" }] }),
  component: GoalsPage,
});

function GoalsPage() {
  const t = useT();
  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader title={t("goals.title")} description={t("goals.description")} />
        <CoachWordCard section="goals" />
        {/* VGL 5.2 (11): the profile's objectives, editable, before the metric targets. */}
        <ProfileGoals />
        <section aria-labelledby="metric-goals-title" className="space-y-3">
          <h2
            id="metric-goals-title"
            className="flex items-center gap-2 font-display text-lg font-semibold uppercase tracking-wide text-foreground"
          >
            <span aria-hidden className="h-4 w-1 -skew-x-12 rounded-sm bg-primary" />
            {t("vgl52.goals.metricTitle")}
          </h2>
          <GoalsPanel />
        </section>
      </div>
    </AppShell>
  );
}
