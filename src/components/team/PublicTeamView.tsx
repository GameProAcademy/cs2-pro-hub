/**
 * CS2 PRO TIMES — public team profile and public comparison (no login required).
 * Everything shown comes from the whitelist of `teamPublic.functions.ts`.
 * The header follows the public player profile (same hero layout, chips, share bar): banner or the
 * team's automatic CS2 map art behind, logo where the player avatar sits, name + tag, chips.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { GraduationCap, Globe, Mail, Shield, UserRound, UsersRound } from "lucide-react";
import { useState } from "react";

import { ProfileTag as Tag } from "@/components/publicProfile/ProfileTag";
import { ShareBar } from "@/components/publicProfile/ShareBar";
import { TeamBannerArt } from "@/components/team/TeamBannerArt";
import { TeamJoinCta } from "@/components/team/TeamJoinCta";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { fill } from "@/lib/format";
import { CountryFlag } from "@/components/common/CountryFlag";
import { languageOption } from "@/lib/team/teamRegions";
import {
  getPublicTeam,
  getPublicTeamsCompare,
  type PublicTeam,
  type PublicTeamMember,
} from "@/lib/team/teamPublic.functions";
import { cn } from "@/lib/utils";

const CONTACT_ORDER = [
  "website",
  "email",
  "instagram",
  "x",
  "youtube",
  "twitch",
  "discord",
] as const;

function MemberTile({ m }: { m: PublicTeamMember }) {
  const t = useT();
  const coach = m.adminRole === "coach" || m.isCoach;
  const name = m.nickname ?? t("team.member.unnamed");
  return (
    <li
      className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-xl border border-border bg-card p-3 text-center"
      data-public-member
    >
      <span className="flex size-11 items-center justify-center rounded-full border border-border bg-background">
        {coach ? (
          <GraduationCap className="size-5 text-primary" aria-hidden />
        ) : (
          <UserRound className="size-5 text-muted-foreground" aria-hidden />
        )}
      </span>
      {m.publicId ? (
        <a
          href={`/p/${m.publicId}`}
          className="max-w-full truncate font-semibold text-foreground hover:text-primary"
        >
          {name}
        </a>
      ) : (
        <span className="max-w-full truncate font-semibold text-foreground">{name}</span>
      )}
      <span className="flex flex-wrap justify-center gap-1">
        {coach ? (
          <span className="rounded border border-primary/50 px-1.5 py-0.5 text-xs font-semibold uppercase text-primary">
            {t("team.coach")}
          </span>
        ) : null}
        {m.sportRoles.map((r) => (
          <span
            key={r}
            className="rounded border border-border px-1.5 py-0.5 text-xs font-semibold uppercase text-foreground"
          >
            {t(`team.role.${r}` as TranslationKey)}
          </span>
        ))}
      </span>
    </li>
  );
}

export function PublicTeamView({ slug }: { slug: string }) {
  const t = useT();
  const q = useQuery({
    queryKey: ["public-team", slug],
    queryFn: () => getPublicTeam({ data: { slug } }),
  });
  if (q.isLoading)
    return <div className="h-72 animate-pulse rounded-xl border border-border bg-card" />;
  if (!q.data || q.data.state !== "OK")
    return (
      <section
        className="rounded-xl border border-border bg-card p-8 text-center"
        data-public-team="not-found"
      >
        <h1 className="font-display text-2xl font-bold text-foreground">
          {t("team.pub.notFound")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("team.pub.notFoundBody")}</p>
      </section>
    );
  const team: PublicTeam = q.data.team;
  const starters = team.members.filter((m) => m.rosterType === "starter");
  const subs = team.members.filter((m) => m.rosterType === "substitute");
  const staff = team.members.filter((m) => m.rosterType === "staff");
  const contacts = CONTACT_ORDER.filter((k) => team.contact[k]);
  return (
    <div className="space-y-6" data-public-team={team.slug}>
      <PublicTeamHero team={team} />
      <ShareBar
        name={team.name}
        path={`/t/${team.slug}`}
        text={fill(t("m3.tp.shareText" as TranslationKey), { name: team.name })}
      />
      {team.description || team.history || team.goals ? (
        <section className="grid gap-4 md:grid-cols-3">
          {(["description", "history", "goals"] as const)
            .filter((k) => team[k])
            .map((k) => (
              <div key={k} className="rounded-xl border border-border bg-card p-4">
                <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  {t(`team.set.f.${k}` as TranslationKey)}
                </h2>
                <p className="mt-2 whitespace-pre-line text-sm text-foreground">{team[k]}</p>
              </div>
            ))}
        </section>
      ) : null}
      <section>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          {t("team.roster.starters")} · {starters.length}/5
        </h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {starters.map((m, i) => (
            <MemberTile key={i} m={m} />
          ))}
          {Array.from({ length: Math.max(0, 5 - starters.length) }, (_, i) => (
            <li
              key={`e${i}`}
              className="flex min-h-32 items-center justify-center rounded-xl border border-dashed border-border/70 text-sm text-muted-foreground"
            >
              {t("team.roster.openSlot")}
            </li>
          ))}
        </ul>
        {subs.length || staff.length ? (
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {[...subs, ...staff].map((m, i) => (
              <MemberTile key={`x${i}`} m={m} />
            ))}
          </ul>
        ) : null}
      </section>
      <section
        className="rounded-xl border border-border bg-card p-4"
        data-public-stats={team.stats.state}
      >
        <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          {t("team.pub.stats")}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">{t("team.pub.statsUnavailable")}</p>
      </section>
      {contacts.length ? (
        <section className="rounded-xl border border-border bg-card p-4" data-public-contact>
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {t("team.set.contact")}
          </h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {contacts.map((k) =>
              k === "email" ? (
                // the team e-mail is shown as selectable text (no mail-client links in the app, R-support)
                <li
                  key={k}
                  className="inline-flex min-h-10 select-all items-center gap-2 rounded-md border border-border px-3 text-sm text-foreground"
                  data-public-contact-email
                >
                  <Mail className="size-4" aria-hidden />
                  {team.contact[k]}
                </li>
              ) : (
                <li key={k}>
                  <a
                    href={team.contact[k]}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex min-h-10 items-center gap-2 rounded-md border border-border px-3 text-sm text-foreground hover:border-primary"
                  >
                    <Globe className="size-4" aria-hidden />
                    {t(`team.set.contact.${k}` as TranslationKey)}
                  </a>
                </li>
              ),
            )}
          </ul>
        </section>
      ) : null}
      <CompareLauncher slug={team.slug} />
    </div>
  );
}

/** Same structure as the player Hero (PublicProfileView): art behind, identity block, chips. */
export function PublicTeamHero({ team }: { team: PublicTeam }) {
  const t = useT();
  const { intlTag } = useI18n();
  const flag = team.country;
  const starters = team.members.filter((m) => m.rosterType === "starter").length;
  return (
    <header
      className="relative isolate overflow-hidden rounded-2xl border border-border"
      data-public-team-identity
    >
      <TeamBannerArt
        bannerUrl={team.bannerUrl}
        seed={team.slug}
        className="px-5 py-6 sm:px-8 sm:py-9"
      >
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center">
            <div className="relative size-24 shrink-0 sm:size-28">
              <div className="flex size-full items-center justify-center overflow-hidden rounded-2xl border-2 border-primary/60 bg-elevated shadow-[0_0_32px_-8px_var(--primary)]">
                {team.logoUrl ? (
                  <img
                    src={team.logoUrl}
                    alt=""
                    className="size-full object-cover"
                    data-public-team-logo="photo"
                  />
                ) : (
                  <Shield
                    className="size-10 text-primary"
                    aria-hidden
                    data-public-team-logo="default"
                  />
                )}
              </div>
              {flag ? (
                <span
                  aria-hidden
                  className="absolute -bottom-2 -right-2 flex rounded-md border border-border bg-background p-1"
                >
                  <CountryFlag code={flag} size="md" />
                </span>
              ) : null}
            </div>
            <div className="min-w-0">
              <p className="font-mono text-xs uppercase tracking-[0.22em] text-primary">
                {t("m3.tp.eyebrow" as TranslationKey)}
              </p>
              <h1 className="mt-1 break-words font-display text-4xl font-semibold uppercase leading-none tracking-wide sm:text-5xl">
                {team.name}
                {team.tag ? (
                  <span
                    className="ml-3 align-middle text-2xl text-primary sm:text-3xl"
                    data-public-team-tag
                  >
                    [{team.tag}]
                  </span>
                ) : null}
              </h1>
              <div className="mt-3 flex flex-wrap gap-1.5" data-public-tags>
                {team.region ? (
                  <Tag data-public-region={team.region}>
                    {t(`team.region.${team.region}` as TranslationKey)}
                  </Tag>
                ) : null}
                {/* UX 1.1: the country is the flag on the team photo only (no duplicate chip). */}
                {team.languages.map((code) => {
                  const l = languageOption(code, intlTag);
                  return (
                    <Tag key={code} data-public-language={code}>
                      <CountryFlag code={l.flagCountry} />
                      {l.name}
                    </Tag>
                  );
                })}
                {team.teamType ? (
                  <Tag tone="brand" data-public-team-type={team.teamType}>
                    {t(`team.goal.${team.teamType}` as TranslationKey)}
                  </Tag>
                ) : null}
                <Tag data-public-roster>
                  <UsersRound className="size-3" aria-hidden />
                  {t("team.roster.starters")} · {starters}/5
                </Tag>
              </div>
            </div>
          </div>
          <div
            className="flex shrink-0 flex-col items-start gap-2 sm:items-end"
            data-public-team-status
          >
            <span
              className={cn(
                "inline-flex w-fit shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold uppercase tracking-wide",
                team.recruiting
                  ? "border-primary/60 bg-primary/10 text-primary"
                  : "border-border bg-background/60 text-muted-foreground",
              )}
              data-public-recruiting={team.recruiting}
            >
              {team.recruiting ? (
                <span
                  aria-hidden
                  className="size-1.5 rounded-full bg-primary motion-safe:animate-pulse"
                />
              ) : null}
              {team.recruiting ? t("team.pub.recruiting") : t("team.pub.notRecruiting")}
            </span>
            {/* UX 1.1: visitors without an account — how to join / contact this team. */}
            <TeamJoinCta team={team} />
          </div>
        </div>
      </TeamBannerArt>
    </header>
  );
}

function CompareLauncher({ slug }: { slug: string }) {
  const t = useT();
  const [other, setOther] = useState("");
  const target = other
    .trim()
    .toLowerCase()
    .replace(/^.*\/t\//, "");
  return (
    <section className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-card p-4">
      <label className="min-w-0 flex-1 space-y-1 text-sm">
        <span className="font-medium text-foreground">{t("team.pub.compareWith")}</span>
        <input
          className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground"
          value={other}
          placeholder="game-pro-academy"
          onChange={(e) => setOther(e.target.value)}
        />
      </label>
      <a
        href={`/teams/compare?teams=${encodeURIComponent(`${slug},${target}`)}`}
        aria-disabled={!target}
        className={cn(
          "inline-flex min-h-10 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground",
          !target && "pointer-events-none opacity-50",
        )}
      >
        {t("team.pub.compare")}
      </a>
    </section>
  );
}

export function PublicTeamsCompare({ slugs }: { slugs: string[] }) {
  const t = useT();
  const q = useQuery({
    queryKey: ["public-team-compare", slugs.join(",")],
    queryFn: () => getPublicTeamsCompare({ data: { slugs } }),
    enabled: slugs.length > 0,
  });
  if (!slugs.length)
    return <p className="text-sm text-muted-foreground">{t("team.pub.compareEmpty")}</p>;
  if (q.isLoading)
    return <div className="h-48 animate-pulse rounded-xl border border-border bg-card" />;
  const teams = q.data ?? [];
  if (teams.length < 2)
    return (
      <p className="text-sm text-muted-foreground" data-compare-state="insufficient">
        {t("team.pub.compareNeedTwo")}
      </p>
    );
  const rows: Array<[TranslationKey, (x: PublicTeam) => string]> = [
    [
      "team.pub.row.region",
      (x) => (x.region ? t(`team.region.${x.region}` as TranslationKey) : "—"),
    ],
    ["team.pub.row.languages", (x) => x.languages.join(", ") || "—"],
    [
      "team.pub.row.type",
      (x) => (x.teamType ? t(`team.goal.${x.teamType}` as TranslationKey) : "—"),
    ],
    [
      "team.pub.row.roster",
      (x) => `${x.members.filter((m) => m.rosterType === "starter").length}/5`,
    ],
    [
      "team.pub.row.coach",
      (x) =>
        x.members.some((m) => m.adminRole === "coach" || m.isCoach) ? t("team.yes") : t("team.no"),
    ],
    ["team.pub.row.recruiting", (x) => (x.recruiting ? t("team.yes") : t("team.no"))],
    ["team.pub.stats", () => t("team.pub.statsShort")],
  ];
  return (
    <div className="overflow-x-auto rounded-xl border border-border" data-compare-state="ok">
      <table className="w-full min-w-[480px] text-sm">
        <thead>
          <tr className="border-b border-border bg-card">
            <th
              className="p-3 text-left text-xs uppercase tracking-wide text-muted-foreground"
              scope="col"
            />
            {teams.map((x) => (
              <th key={x.slug} scope="col" className="p-3 text-left">
                <Link
                  to="/t/$slug"
                  params={{ slug: x.slug }}
                  className="font-display text-base font-bold uppercase text-foreground hover:text-primary"
                >
                  {x.name}
                </Link>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, fn]) => (
            <tr key={label} className="border-b border-border last:border-0">
              <th scope="row" className="p-3 text-left text-muted-foreground">
                {t(label)}
              </th>
              {teams.map((x) => (
                <td key={x.slug} className="p-3 text-foreground">
                  {fn(x)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
