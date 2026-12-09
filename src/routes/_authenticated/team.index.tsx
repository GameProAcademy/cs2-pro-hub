import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";

import { PageHeader } from "@/components/common/PageHeader";
import { AppShell } from "@/components/layout/AppShell";
import { TeamG3Explainer, TeamHero, UpcomingMatches } from "@/components/team/TeamDashboard";
import { TeamInvitePanel } from "@/components/team/TeamInvitePanel";
import { PlayerHub } from "@/components/team/PlayerHub";
import { TeamHubLinks } from "@/components/team/TeamHubLinks";
import { OpenTeamActions } from "@/components/team/TeamReview";
import { TeamRoster } from "@/components/team/TeamRoster";
import { useT, type TranslationKey } from "@/i18n";
import { getMyTeam } from "@/lib/team/teamCore.functions";

export const Route = createFileRoute("/_authenticated/team/")({
  head: () => ({ meta: [{ title: "Meu time — CS2 PRO AI COACH" }] }),
  // Missão 3 (F13): set when a member was sent here from /teams or /team/activate.
  validateSearch: (search: Record<string, unknown>): { notice?: "already-member" } =>
    search["notice"] === "already-member" ? { notice: "already-member" } : {},
  component: TeamHomePage,
});

export const MY_TEAM_KEY = ["team", "mine"] as const;

function TeamHomePage() {
  const t = useT();
  const team = useQuery({ queryKey: MY_TEAM_KEY, queryFn: () => getMyTeam() });
  const { notice } = Route.useSearch();
  return (
    <AppShell>
      <div className="space-y-6">
        {notice === "already-member" && team.data ? (
          <p
            role="status"
            className="rounded-lg border border-primary/30 bg-primary/10 p-3 text-sm text-foreground"
            data-team-notice="already-member"
          >
            {t("team.notice.alreadyMember" as TranslationKey)}
          </p>
        ) : null}
        {team.isLoading ? (
          <div className="h-64 animate-pulse rounded-xl border border-border bg-card" />
        ) : !team.data ? (
          <>
            <PageHeader
              eyebrow={t("team.eyebrow")}
              title={t("team.player.title")}
              description={t("team.player.description")}
            />
            <PlayerHub />
          </>
        ) : (
          <>
            <TeamHero team={team.data} />
            {team.data.status === "suspended" ? (
              <p
                role="status"
                className="flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-foreground"
              >
                <ShieldAlert className="mt-0.5 size-4 text-destructive" aria-hidden />
                <span>
                  {t("team.home.suspended")}
                  {team.data.suspendedReason
                    ? ` ${t("team.act.reason")}: ${team.data.suspendedReason}`
                    : ""}
                </span>
              </p>
            ) : null}
            <UpcomingMatches
              teamId={team.data.id}
              staff={team.data.myRole === "owner" || team.data.myRole === "coach"}
            />
            <OpenTeamActions teamId={team.data.id} />
            <TeamHubLinks />
            <TeamRoster team={team.data} />
            <TeamG3Explainer compact />
            {team.data.canInvite && team.data.status === "active" ? (
              <TeamInvitePanel
                teamId={team.data.id}
                dedicatedCoachOpen={
                  team.data.coachMode === "dedicated" &&
                  !team.data.members.some((m) => m.adminRole === "coach")
                }
              />
            ) : null}
          </>
        )}
      </div>
    </AppShell>
  );
}
