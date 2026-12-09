/**
 * Missão 3 (F14) — team dashboard pieces: the hero (logo, name, tag, status, region, members),
 * "Próximas partidas" (official matches from the calendar, with countdown) and the G3
 * explanation. Real data only: logo and photos are the team's and members' own uploads (signed
 * server-side), events come from team_events. Entry animations via IntersectionObserver, off
 * under reduced motion.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  CalendarClock,
  ChevronDown,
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
import { revealClass, useReveal } from "@/hooks/useReveal";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { countryFlagEmoji, countryName } from "@/lib/profile/taxonomy";
import { countdown, upcoming } from "@/lib/team/teamCalendar";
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

export function TeamHero({ team }: { team: MyTeamView }) {
  const t = useT();
  const { intlTag } = useI18n();
  const country = team.profile.country;
  return (
    <Reveal>
      <section
        className="vgl-grid relative isolate overflow-hidden rounded-2xl border border-border bg-card"
        data-team-hero
      >
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 -z-10 size-80 rounded-full bg-primary/15 blur-3xl"
        />
        <span aria-hidden className="absolute bottom-0 left-0 h-1 w-32 bg-primary" />
        <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:p-7">
          <TeamPhoto
            url={team.logoUrl}
            name={team.name}
            className="size-20 shrink-0 rounded-2xl border border-border sm:size-24"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">
              {t("team.eyebrow")} · {t(tk(`team.status.${team.status}`))}
            </p>
            <h1 className="truncate font-display text-3xl font-bold uppercase tracking-tight text-foreground sm:text-4xl">
              {team.name}
              {team.tag ? <span className="ml-3 text-primary">[{team.tag}]</span> : null}
            </h1>
            <ul className="flex flex-wrap gap-2 text-xs text-muted-foreground">
              <li className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1">
                <UsersRound className="size-3.5" aria-hidden />
                {t(tk("m3.dash.members")).replace("{n}", String(team.members.length))}
              </li>
              {team.profile.region ? (
                <li className="rounded-full border border-border px-2.5 py-1">
                  {t(tk(`team.region.${team.profile.region}`))}
                </li>
              ) : null}
              {country ? (
                <li className="rounded-full border border-border px-2.5 py-1">
                  <span aria-hidden>{countryFlagEmoji(country)} </span>
                  {countryName(country, intlTag)}
                </li>
              ) : null}
              <li className="rounded-full border border-border px-2.5 py-1">
                {team.isPublic ? t(tk("m3.dash.public")) : t(tk("m3.dash.private"))}
              </li>
            </ul>
          </div>
        </div>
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

export function UpcomingMatches({ teamId, staff }: { teamId: string; staff: boolean }) {
  const t = useT();
  const { intlTag } = useI18n();
  const now = useMinuteClock();
  const q = useQuery({
    queryKey: ["team", "events", teamId, "upcoming"],
    queryFn: () => listTeamEvents({ data: { teamId } }),
  });
  const matches = upcoming(q.data?.events ?? [], now, { kinds: new Set(["match"]), limit: 3 });
  return (
    <Reveal>
      <section
        className="surface-panel rounded-xl border border-border p-4 sm:p-5"
        aria-labelledby="team-next-matches"
        data-team-next-matches
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id="team-next-matches"
            className="flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wide"
          >
            <CalendarClock className="size-4 text-primary" aria-hidden />
            {t(tk("m3.dash.nextMatches"))}
          </h2>
          <Link to="/team/calendar" className="text-xs font-semibold text-primary hover:underline">
            {t(tk("m3.dash.openCalendar"))}
          </Link>
        </div>
        {q.isPending ? (
          <div className="mt-3 h-16 animate-pulse rounded-lg bg-muted/30" />
        ) : matches.length ? (
          <ul className="mt-3 grid gap-3 md:grid-cols-3">
            {matches.map((e) => {
              const c = countdown(e.startsAt, e.endsAt, now);
              return (
                <li
                  key={e.id}
                  className="relative overflow-hidden rounded-lg border border-primary/30 bg-primary/5 p-3"
                  data-next-match
                >
                  <p className="font-mono text-2xl font-bold tabular-nums text-foreground">
                    {c.state === "live" ? (
                      <span className="inline-flex items-center gap-2 text-primary">
                        <Radio className="size-5 motion-safe:animate-pulse" aria-hidden />
                        {t(tk("m3.cal.live"))}
                      </span>
                    ) : (
                      formatCountdown(c, intlTag)
                    )}
                  </p>
                  <p className="mt-1 truncate font-semibold text-foreground">{e.title}</p>
                  <p className="font-mono text-xs text-muted-foreground">
                    {new Intl.DateTimeFormat(intlTag, {
                      weekday: "short",
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    }).format(new Date(e.startsAt))}
                  </p>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border p-4">
            <p className="text-sm text-muted-foreground">{t(tk("m3.dash.nextMatchesEmpty"))}</p>
            {staff ? (
              <Link
                to="/team/calendar"
                className="inline-flex min-h-9 items-center rounded-md border border-primary px-3 text-sm font-semibold text-primary"
              >
                {t(tk("m3.dash.scheduleMatch"))}
              </Link>
            ) : null}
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
