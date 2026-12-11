import { createFileRoute } from "@tanstack/react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { AppShell } from "@/components/layout/AppShell";
import { TeamActivation } from "@/components/team/TeamActivation";
import { PlayerOnlyGate } from "@/components/team/PlayerOnlyGate";
import { useT } from "@/i18n";

export const Route = createFileRoute("/_authenticated/team/activate")({
  head: () => ({ meta: [{ title: "Times — CS2 PRO INSIGHTS" }] }),
  component: TeamActivatePage,
});

function TeamActivatePage() {
  const t = useT();
  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("team.eyebrow")}
          title={t("team.act.title")}
          description={t("team.act.description")}
        />
        <PlayerOnlyGate>
          <TeamActivation />
        </PlayerOnlyGate>
      </div>
    </AppShell>
  );
}
