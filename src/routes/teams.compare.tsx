import { createFileRoute } from "@tanstack/react-router";

import { PublicTeamShell } from "@/components/team/PublicTeamShell";
import { PublicTeamsCompare } from "@/components/team/PublicTeamView";
import { useT } from "@/i18n";

/** CS2 PRO TIMES — public comparison of published teams (`?teams=a,b[,c,d]`). */
export const Route = createFileRoute("/teams/compare")({
  head: () => ({ meta: [{ title: "Comparar times — CS2 INSIGHTS" }] }),
  validateSearch: (search: Record<string, unknown>): { teams?: string } =>
    typeof search["teams"] === "string" ? { teams: search["teams"].slice(0, 200) } : {},
  component: CompareRoute,
});

function CompareRoute() {
  const t = useT();
  const { teams } = Route.useSearch();
  const slugs = (teams ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 4);
  return (
    <PublicTeamShell>
      <div className="space-y-4">
        <h1 className="font-display text-2xl font-bold uppercase tracking-wide text-foreground">
          {t("team.pub.compareTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("team.pub.compareHint")}</p>
        <PublicTeamsCompare slugs={slugs} />
      </div>
    </PublicTeamShell>
  );
}
