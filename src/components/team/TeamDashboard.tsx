/**
 * Missão 3 (F14) — team dashboard pieces: the hero (logo, name, tag, status, region, members,
 * banner or automatic CS2 map art, "Ver perfil público"), "Próximos eventos" (every kind of the
 * calendar, with countdown) and the G3 explanation. Real data only: logo and photos are the team's and members' own uploads (signed
 * server-side), events come from team_events. Entry animations via IntersectionObserver, off
 * under reduced motion.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  CalendarClock,
  CalendarPlus,
  ChevronDown,
  ExternalLink,
  Cpu,
  Fingerprint,
  Radio,
  ShieldCheck,
  Upload,
  UsersRound,
  XCircle,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { formatCountdown } from "@/components/team/TeamCalendar";
import { TeamBannerArt } from "@/components/team/TeamBannerArt";
import { revealClass, useReveal } from "@/hooks/useReveal";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { CountryFlag } from "@/components/common/CountryFlag";
import { countryName } from "@/lib/profile/taxonomy";
import { countdown, KIND_STYLE, upcoming } from "@/lib/team/teamCalendar";
import type { MyTeamView } from "@/lib/team/teamCore.functions";
import { listTeamEvents } from "@/lib/team/teamOpponents.functions";
import { cn } from "@/lib/utils";

const tk = (k: string) => k as TranslationKey;

export function Reveal({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string | undefined;
  delay?: number;
}) {
  const { ref, visible } = useReveal<HTMLDivElement>();
  return (
    <div
      ref={ref}
      className={cn(revealClass(visible), className)}
      style={visible && delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
  );
}

function Initials({ name, className }: { name: string; className?: string | undefined }) {
  const letters = name
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <span
      aria-hidden
      className={cn(
        "flex items-center justify-center bg-gradient-to-br from-primary/30 to-primary/5 font-display font-bold text-primary",
        className,
      )}
    >
      {letters || "?"}
    </span>
  );
}

/** A photo URL, or initials when there is none (never someone else's picture). */
export function TeamPhoto({
  url,
  name,
  className,
}: {
  url: string | null;
  name: string;
  className?: string | undefined;
}) {
  const [failed, setFailed] = useState(false);
  if (url && !failed)
    return (
      <img
        src={url}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={cn("object-cover", className)}
      />
    );
  return <Initials name={name} className={className} />;
}

/** The public page is reachable only when the server says so (flag on, not blocked, active). */
export function publicProfileHref(
  team: Pick<MyTeamView, "slug" | "isPublic" | "publishBlocked" | "status">,
): string | null {
  return team.isPublic && !team.publishBlocked && team.status === "active"
    ? `/t/${team.slug}`
    : null;
}

export function TeamHero({ team }: { team: MyTeamView }) {
  const t = useT();
  const { intlTag } = useI18n();
  const country = team.profile.country;
  const publicHref = publicProfileHref(team);
  return (
    <Reveal>
      <section
        className="relative isolate overflow-hidden rounded-2xl border border-border bg-card"
        data-team-hero
      >
        <TeamBannerArt bannerUrl={team.bannerUrl} seed={team.slug} className="vgl-grid">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-24 -top-24 -z-10 size-80 rounded-full bg-primary/15 blur-3xl"
          />
          <span aria-hidden className="absolute bottom-0 left-0 h-1 w-32 bg-primary" />
          <div className="flex flex-col gap-5 p-5 sm:p-7 lg:flex-row lg:items-center">
            <div className="flex min-w-0 flex-1 flex-col gap-5 sm:flex-row sm:items-center">
              <TeamPhoto
                url={team.logoUrl}
                name={team.name}
                className="size-20 shrink-0 rounded-2xl border-2 border-primary/60 bg-elevated shadow-[0_0_32px_-8px_var(--primary)] sm:size-24"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">
                  {t("team.eyebrow")} · {t(tk(`team.status.${team.status}`))}
                </p>
                <h1 className="break-words font-display text-3xl font-bold uppercase tracking-tight text-foreground sm:text-4xl">
                  {team.name}
                  {team.tag ? <span className="ml-3 text-primary">[{team.tag}]</span> : null}
                </h1>
                <ul className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                  <li className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background/60 px-2.5 py-1">
                    <UsersRound className="size-3.5" aria-hidden />
                    {t(tk("m3.dash.members")).replace("{n}", String(team.members.length))}
                  </li>
                  {team.profile.region ? (
                    <li className="rounded-full border border-border bg-background/60 px-2.5 py-1">
                      {t(tk(`team.region.${team.profile.region}`))}
                    </li>
                  ) : null}
                  {country ? (
                    <li className="rounded-full border border-border bg-background/60 px-2.5 py-1">
                      <CountryFlag code={country} className="mr-1" />
                      {countryName(country, intlTag)}
                    </li>
                  ) : null}
                  <li
                    className="rounded-full border border-border bg-background/60 px-2.5 py-1"
                    data-team-public-state={publicHref ? "public" : "private"}
                  >
                    {publicHref ? t(tk("m3.dash.public")) : t(tk("m3.dash.private"))}
                  </li>
                </ul>
              </div>
            </div>
            {publicHref ? (
              <a
                href={publicHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-md border border-primary bg-primary/10 px-4 text-sm font-semibold text-primary transition-all hover:-translate-y-0.5 hover:bg-primary hover:text-primary-foreground hover:shadow-[0_0_24px_-6px_var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-auto lg:self-center"
                data-team-view-public
              >
                {t(tk("m3.tp.viewPublic"))}
                <ExternalLink className="size-4" aria-hidden />
              </a>
            ) : null}
          </div>
        </TeamBannerArt>
      </section>
    </Reveal>
  );
}

/** Re-renders every minute so countdowns stay right (no work when the tab is hidden). */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") setNow(Date.now());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/** How many upcoming events the dashboard card lists before pointing to the calendar. */
export const DASHBOARD_EVENTS_LIMIT = 4;

/**
 * "Próximos eventos": every kind the calendar supports (practice, match, review, tryout, other),
 * read through the same server function and RLS as /team/calendar, upcoming or live only, soonest
 * first, in the viewer's time zone (the calendar's rule). A removed event is gone from
 * team_events, so it can never show here. Shares the calendar's query key prefix, so creating or
 * removing an event there refreshes this card.
 */
export function UpcomingEvents({ teamId, staff }: { teamId: string; staff: boolean }) {
  const t = useT();
  const { intlTag } = useI18n();
  const now = useMinuteClock();
  const q = useQuery({
    queryKey: ["team", "events", teamId, "upcoming"],
    queryFn: () => listTeamEvents({ data: { teamId } }),
  });
  const all = upcoming(q.data?.events ?? [], now, { limit: 300 });
  const events = all.slice(0, DASHBOARD_EVENTS_LIMIT);
  const more = all.length - events.length;
  const when = new Intl.DateTimeFormat(intlTag, {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <Reveal>
      <section
        className="surface-panel rounded-xl border border-border p-4 sm:p-5"
        aria-labelledby="team-next-events"
        data-team-next-events
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="team-next-events"
            className="flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wide"
          >
            <CalendarClock className="size-4 text-primary" aria-hidden />
            {t(tk("m3.dash.nextEvents"))}
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            {staff ? (
              <Link
                to="/team/calendar"
                search={{ new: 1 }}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-primary px-3 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-foreground"
                data-team-schedule-event
              >
                <CalendarPlus className="size-3.5" aria-hidden />
                {t(tk("m3.dash.scheduleEvent"))}
              </Link>
            ) : null}
            <Link
              to="/team/calendar"
              className="text-xs font-semibold text-primary hover:underline"
              data-team-open-calendar
            >
              {t(tk("m3.dash.openCalendar"))}
            </Link>
          </div>
        </div>
        {q.isPending ? (
          <div className="mt-3 h-16 animate-pulse rounded-lg bg-muted/30" />
        ) : events.length ? (
          <>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {events.map((e) => {
                const c = countdown(e.startsAt, e.endsAt, now);
                return (
                  <li
                    key={e.id}
                    className="relative min-w-0 overflow-hidden rounded-lg border border-border bg-background/40 p-3"
                    data-next-event={e.kind}
                  >
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-xs font-semibold",
                        KIND_STYLE[e.kind].chip,
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn("size-1.5 rounded-full", KIND_STYLE[e.kind].dot)}
                      />
                      {t(tk(`team.cal.kind.${e.kind}`))}
                    </span>
                    <p className="mt-2 truncate font-semibold text-foreground" title={e.title}>
                      {e.title}
                    </p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {when.format(new Date(e.startsAt))}
                    </p>
                    <p className="mt-1 font-mono text-sm font-bold tabular-nums text-foreground">
                      {c.state === "live" ? (
                        <span className="inline-flex items-center gap-1.5 text-primary">
                          <Radio className="size-4 motion-safe:animate-pulse" aria-hidden />
                          {t(tk("m3.cal.live"))}
                        </span>
                      ) : (
                        formatCountdown(c, intlTag)
                      )}
                    </p>
                  </li>
                );
              })}
            </ul>
            {more > 0 ? (
              <p className="mt-2 text-xs text-muted-foreground" data-team-more-events={more}>
                {t(tk("m3.dash.moreEvents")).replace("{n}", String(more))}
              </p>
            ) : null}
          </>
        ) : (
          <div
            className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border p-4"
            data-team-no-events
          >
            <p className="text-sm text-muted-foreground">{t(tk("m3.dash.nextEventsEmpty"))}</p>
          </div>
        )}
      </section>
    </Reveal>
  );
}

const G3_STEPS = [
  { icon: Upload, k: "step1" },
  { icon: Cpu, k: "step2" },
  { icon: Fingerprint, k: "step3" },
  { icon: UsersRound, k: "step4" },
] as const;

/**
 * "G3 — Distribuição Inteligente de Demos do Time": what it does (4 steps), what it does NOT do
 * and the requirements. `compact` starts collapsed (used in settings next to the opt-out).
 */
export function TeamG3Explainer({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(!compact);
  return (
    <Reveal>
      <section
        className="surface-panel overflow-hidden rounded-xl border border-border"
        aria-labelledby="team-g3-title"
        data-team-g3
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="team-g3-body"
          className="flex w-full items-start gap-3 p-4 text-left sm:p-5"
        >
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0 flex-1">
            <span
              id="team-g3-title"
              className="block font-display text-sm font-semibold uppercase tracking-wide text-foreground"
            >
              {t(tk("m3.g3.title"))}
            </span>
            <span className="mt-1 block text-sm text-muted-foreground">{t(tk("m3.g3.lead"))}</span>
          </span>
          <ChevronDown
            className={cn(
              "mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
              open && "rotate-180",
            )}
            aria-hidden
          />
        </button>
        {open ? (
          <div id="team-g3-body" className="space-y-5 border-t border-border p-4 sm:p-5">
            <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-g3-steps>
              {G3_STEPS.map((s, i) => (
                <li
                  key={s.k}
                  className="relative rounded-lg border border-border bg-background/50 p-3"
                >
                  <span className="flex items-center gap-2">
                    <span className="flex size-7 items-center justify-center rounded-md border border-primary/40 bg-primary/10 font-mono text-xs font-bold text-primary">
                      {i + 1}
                    </span>
                    <s.icon className="size-4 text-primary" aria-hidden />
                  </span>
                  <p className="mt-2 font-semibold text-foreground">{t(tk(`m3.g3.${s.k}.t`))}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{t(tk(`m3.g3.${s.k}.b`))}</p>
                </li>
              ))}
            </ol>
            <div className="grid gap-4 md:grid-cols-2">
              <div data-g3-not>
                <h3 className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
                  {t(tk("m3.g3.notTitle"))}
                </h3>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {[1, 2, 3, 4].map((n) => (
                    <li key={n} className="flex gap-2">
                      <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                      {t(tk(`m3.g3.not${n}`))}
                    </li>
                  ))}
                </ul>
              </div>
              <div data-g3-req>
                <h3 className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
                  {t(tk("m3.g3.reqTitle"))}
                </h3>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {[1, 2, 3].map((n) => (
                    <li key={n} className="flex gap-2">
                      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                      {t(tk(`m3.g3.req${n}`)).replace("{opt}", t("team.set.fanout"))}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ) : null}
      </section>
    </Reveal>
  );
}
