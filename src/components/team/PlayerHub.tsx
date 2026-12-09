/**
 * CS2 PRO TIMES — the player area of `/team`. Every signed-in user has it automatically, with no
 * team and no request: find a team (listings, LFT profile, applications, tryouts), answer invites
 * and, if he wants, ask to create a team. A team request never unlocks management by itself:
 * only an admin-approved request lets the user create the team (`create_team_from_request`).
 */
import { Link } from "@tanstack/react-router";

import { useTeamNav } from "@/components/team/useTeamNav";
import { useT, type TranslationKey } from "@/i18n";
import type { TeamRequestBanner } from "@/lib/team/teamNav";

const BANNER: Record<Exclude<TeamRequestBanner, "none">, TranslationKey> = {
  pending: "team.player.banner.pending",
  changes: "team.player.banner.changes",
  approved: "team.player.banner.approved",
  rejected: "team.player.banner.rejected",
};

function Card({
  to,
  title,
  body,
  testId,
}: {
  to: "/teams" | "/team/invites" | "/team/activate";
  title: TranslationKey;
  body: TranslationKey;
  testId: string;
}) {
  const t = useT();
  return (
    <li>
      <Link
        to={to}
        data-player-card={testId}
        className="flex h-full min-h-24 flex-col gap-1 rounded-xl border border-border bg-card p-4 hover:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
      >
        <span className="font-semibold text-foreground">{t(title)}</span>
        <span className="text-sm text-muted-foreground">{t(body)}</span>
        <span className="mt-auto pt-2 text-sm font-semibold text-primary">
          {t("team.player.open")}
        </span>
      </Link>
    </li>
  );
}

export function PlayerHub() {
  const t = useT();
  const nav = useTeamNav(true);
  const banner = nav.banner;
  const reason = nav.state?.request?.decisionReason ?? null;
  // An open request is followed on /team/activate; a new one can be sent after a rejection.
  const showCreate = banner === "none" || banner === "rejected";
  return (
    <div className="space-y-4" data-player-hub data-team-request={banner}>
      {banner !== "none" ? (
        <div
          role="status"
          className={
            banner === "rejected"
              ? "space-y-2 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm"
              : "space-y-2 rounded-xl border border-primary/40 bg-primary/5 p-4 text-sm"
          }
        >
          <p className="text-foreground">{t(BANNER[banner])}</p>
          {reason && (banner === "rejected" || banner === "changes") ? (
            <p className="text-muted-foreground">
              {t("team.player.banner.reason")}: {reason}
            </p>
          ) : null}
          <Link to="/team/activate" className="inline-flex font-semibold text-primary">
            {t("team.player.banner.follow")}
          </Link>
        </div>
      ) : null}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Card
          to="/teams"
          title="team.player.finder.title"
          body="team.player.finder.body"
          testId="finder"
        />
        <Card
          to="/team/invites"
          title="team.player.invites.title"
          body="team.player.invites.body"
          testId="invites"
        />
        {showCreate ? (
          <Card
            to="/team/activate"
            title="team.player.create.title"
            body="team.player.create.body"
            testId="create"
          />
        ) : null}
      </ul>
    </div>
  );
}
