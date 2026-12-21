/**
 * CS2 PRO TIMES — the player area of `/team`. Every signed-in user has it automatically, with no
 * team and no request: find a team (listings, LFT profile, applications, tryouts), answer invites
 * and, if he wants, ask to create a team. A team request never unlocks management by itself:
 * only an admin-approved request lets the user create the team (`create_team_from_request`).
 */
import { Link } from "@tanstack/react-router";
import { ArrowRight, MailOpen, Search, ShieldPlus, type LucideIcon } from "lucide-react";

import { LftCard } from "@/components/team/LftCard";
import { useTeamNav } from "@/components/team/useTeamNav";
import { useT, type TranslationKey } from "@/i18n";
import { MAP_ASSETS } from "@/lib/cs2/assets";
import type { TeamRequestBanner } from "@/lib/team/teamNav";

const BANNER: Record<Exclude<TeamRequestBanner, "none">, TranslationKey> = {
  pending: "team.player.banner.pending",
  changes: "team.player.banner.changes",
  approved: "team.player.banner.approved",
  rejected: "team.player.banner.rejected",
};

/**
 * UX 1.1 — the three doors of the player area as CS2 "mode select" tiles: each one sits on a CS2
 * map artwork already bundled with the app (src/lib/cs2/assets.ts), darkened so the text stays
 * readable, with a HUD index, an icon in a lime frame, corner brackets and a clear call to action.
 * The artwork only decorates; the destination, title and text are the same as before.
 */
const CARD_ART: Record<string, { map: keyof typeof MAP_ASSETS; icon: LucideIcon; index: string }> =
  {
    finder: { map: "de_mirage", icon: Search, index: "01" },
    invites: { map: "de_inferno", icon: MailOpen, index: "02" },
    create: { map: "de_dust2", icon: ShieldPlus, index: "03" },
  };

function Card({
  to,
  title,
  body,
  testId,
  search,
}: {
  to: "/teams" | "/team/activate";
  search?: { tab: "applications" };
  title: TranslationKey;
  body: TranslationKey;
  testId: string;
}) {
  const t = useT();
  const art = CARD_ART[testId]!;
  const Icon = art.icon;
  return (
    <li>
      <Link
        to={to}
        {...(search ? { search } : {})}
        data-player-card={testId}
        className="group relative isolate flex h-full min-h-72 flex-col overflow-hidden rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
      >
        <img
          src={MAP_ASSETS[art.map]!.art}
          alt=""
          aria-hidden
          decoding="async"
          loading="lazy"
          className="absolute inset-0 -z-20 size-full object-cover opacity-60 transition-transform duration-500 ease-out group-hover:scale-105 motion-reduce:transition-none"
          data-player-card-art={art.map}
        />
        <span
          aria-hidden
          className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--background)_55%,transparent)_0%,color-mix(in_oklab,var(--background)_88%,transparent)_55%,var(--background)_100%)]"
        />
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 w-1 bg-primary opacity-60 transition-opacity group-hover:opacity-100"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute right-3 top-3 size-7 rounded-tr-md border-r-2 border-t-2 border-primary/60"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-3 left-3 size-7 rounded-bl-md border-b-2 border-l-2 border-primary/30"
        />
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-lg border border-primary/60 bg-background/70 text-primary">
            <Icon className="size-5" aria-hidden />
          </span>
          <span className="font-mono text-xs uppercase tracking-[0.24em] text-primary">
            {art.index}
          </span>
        </div>
        <span className="mt-auto pt-10 font-display text-2xl font-bold uppercase leading-tight tracking-wide text-foreground">
          {t(title)}
        </span>
        <span className="mt-2 text-sm text-muted-foreground">{t(body)}</span>
        <span className="mt-4 inline-flex min-h-10 w-fit items-center gap-2 rounded-md border border-primary/60 bg-primary/10 px-4 text-sm font-bold uppercase tracking-wide text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
          {t("team.player.open")}
          <ArrowRight className="size-4" aria-hidden />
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
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-player-cards>
        <Card
          to="/teams"
          title="team.player.finder.title"
          body="team.player.finder.body"
          testId="finder"
        />
        <Card
          to="/teams"
          search={{ tab: "applications" }}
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
      <LftCard />
    </div>
  );
}
