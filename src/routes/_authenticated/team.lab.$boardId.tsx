import { createFileRoute } from "@tanstack/react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { TeamAccessGate } from "@/components/team/TeamAccessGate";
import { AppShell } from "@/components/layout/AppShell";
import { BoardScreen } from "@/components/team/TacticalLab";
import { useT } from "@/i18n";

export const Route = createFileRoute("/_authenticated/team/lab/$boardId")({
  head: () => ({ meta: [{ title: "Tactical Lab — CS2 PRO INSIGHTS" }] }),
  component: TeamBoardPage,
});

function TeamBoardPage() {
  const t = useT();
  const { boardId } = Route.useParams();
  return (
    <AppShell>
      <div className="space-y-4">
        <PageHeader
          eyebrow={t("team.eyebrow")}
          title={t("team.lab.pageTitle")}
          description={t("team.lab.liveHint")}
        />
        <TeamAccessGate>
          <BoardScreen boardId={boardId} />
        </TeamAccessGate>
      </div>
    </AppShell>
  );
}
