/**
 * CS2 PRO TIMES — "Buscar Times" (T5). Find teams, apply, follow my applications, LFT panel.
 * Inspired by the flow of team-finder products, built with the VGLX design system.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Crown, GraduationCap, UserRound } from "lucide-react";
import { useEffect, useState } from "react";

import { CountryFlag } from "@/components/common/CountryFlag";
import { DayChips, PeriodChips, RoleChips, toggle } from "@/components/team/FinderChips";
import { HudCard, HudPhoto, Section, StatTile } from "@/components/team/HudCard";
import { LanguageName } from "@/components/team/LanguageName";
import { TeamBannerArt } from "@/components/team/TeamBannerArt";
import { FinderFilterBar } from "@/components/team/FinderFilterPanel";
import { LftEditor } from "@/components/team/LftEditor";
import { LftQuickControls } from "@/components/team/LftQuickControls";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT, type TranslationKey } from "@/i18n";
import { mapDisplayName } from "@/lib/cs2/maps";
import { type TeamErrorCode } from "@/lib/team/teamCore";
import {
  applyToTeam,
  cancelApplication,
  CS2_MAPS,
  FINDER_ROLES,
  listFinderTeams,
  listMyApplications,
  PERIODS,
  type FinderFilters,
  type FinderRole,
  type FinderTeam,
} from "@/lib/team/teamFinder.functions";
import { DEFAULT_FILTERS, matchesSearch } from "@/lib/team/finderFilterState";
import { listMyTryouts } from "@/lib/team/teamScout.functions";
import { cn } from "@/lib/utils";

const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";

function Slots({ team }: { team: FinderTeam }) {
  const t = useT();
  return (
    <div className="space-y-2">
      <div className="flex gap-1.5" data-finder-slots>
        {Array.from({ length: 5 }, (_, i) => (
          <span
            key={i}
            className={cn(
              "flex size-10 items-center justify-center rounded-md border",
              i < team.starters
                ? "border-primary/50 bg-primary/10"
                : "border-dashed border-border/70",
            )}
          >
            {i === 0 && team.starters > 0 ? (
              <Crown className="size-4 text-primary" aria-hidden />
            ) : i < team.starters ? (
              <UserRound className="size-4 text-foreground" aria-hidden />
            ) : null}
          </span>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("team.roster.subs")}: {team.substitutes}/2 · {t("team.coach")}:{" "}
        {team.hasCoach ? t("team.yes") : t("team.no")}
      </p>
    </div>
  );
}

function ApplyDialog({ team, onClose }: { team: FinderTeam; onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const roles = (
    team.listing?.roles.length ? team.listing.roles : FINDER_ROLES
  ) as readonly FinderRole[];
  const [role, setRole] = useState<FinderRole | null>(roles.length === 1 ? roles[0]! : null);
  const [message, setMessage] = useState("");
  const [experience, setExperience] = useState("");
  const [goals, setGoals] = useState("");
  const [extra, setExtra] = useState("");
  const [days, setDays] = useState<number[]>([]);
  const [periods, setPeriods] = useState<string[]>([]);
  const [maps, setMaps] = useState<string[]>([]);
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const send = useMutation({
    mutationFn: () =>
      applyToTeam({
        data: {
          slug: team.slug,
          role: role!,
          message,
          experience,
          days,
          periods: periods as (typeof PERIODS)[number][],
          maps: maps as (typeof CS2_MAPS)[number][],
          goals,
          extra,
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.error);
      void qc.invalidateQueries({ queryKey: ["team", "finder"] });
      void qc.invalidateQueries({ queryKey: ["team", "my-applications"] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : null)}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" data-apply-dialog>
        <DialogHeader>
          <DialogTitle className="font-display uppercase tracking-wide">
            {t("team.finder.applyTitle")} · {team.name}
          </DialogTitle>
          <DialogDescription>{t("team.finder.applyBody")}</DialogDescription>
        </DialogHeader>
        {team.listing?.instructions ? (
          <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
            <p className="font-semibold text-foreground">{t("team.finder.instructions")}</p>
            <p className="mt-1 whitespace-pre-line text-foreground">{team.listing.instructions}</p>
            <p className="mt-2 text-xs text-muted-foreground">{t("team.finder.instructionsBy")}</p>
          </div>
        ) : null}
        <div className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.finder.whichRole")}</span>
          <RoleChips
            roles={roles}
            selected={role ? [role] : []}
            onToggle={(r) => setRole(r as FinderRole)}
          />
        </div>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.finder.message")}</span>
          <textarea
            className={cn(field, "h-28 py-2")}
            value={message}
            maxLength={2000}
            onChange={(e) => setMessage(e.target.value)}
            data-apply-message
          />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.lft.experience")}</span>
          <textarea
            className={cn(field, "h-20 py-2")}
            value={experience}
            maxLength={1000}
            onChange={(e) => setExperience(e.target.value)}
          />
        </label>
        <div className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.lft.days")}</span>
          <DayChips days={days} onToggle={(d) => setDays((x) => toggle(x, d))} />
          <PeriodChips periods={periods} onToggle={(p) => setPeriods((x) => toggle(x, p))} />
        </div>
        <div className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.lft.maps")}</span>
          <div className="flex flex-wrap gap-1">
            {CS2_MAPS.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={maps.includes(m)}
                onClick={() => setMaps((x) => toggle(x, m))}
                className={cn(
                  "min-h-9 rounded border px-2 text-xs font-semibold uppercase",
                  maps.includes(m)
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border text-muted-foreground",
                )}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.finder.goals")}</span>
          <input
            className={field}
            value={goals}
            maxLength={500}
            onChange={(e) => setGoals(e.target.value)}
          />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.finder.extra")}</span>
          <input
            className={field}
            value={extra}
            maxLength={1000}
            onChange={(e) => setExtra(e.target.value)}
          />
        </label>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {t(`team.err.${error}` as TranslationKey)}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="min-h-10 px-4 text-sm font-semibold text-muted-foreground"
            onClick={onClose}
          >
            {t("team.set.cancel")}
          </button>
          <button
            type="button"
            disabled={!role || message.trim().length < 10 || send.isPending}
            onClick={() => send.mutate()}
            className="min-h-10 rounded-md bg-primary px-5 text-sm font-semibold uppercase text-primary-foreground disabled:opacity-50"
            data-apply-send
          >
            {t("team.finder.apply")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * UX 1.1 — the team card of "Buscar Times" in the same CS2 HUD language as the scout player card:
 * the team logo (always: the GamePro symbol without one) with a recruiting badge, the name and
 * tag, region / country flag / type, the team's banner (or its map art) behind the header, HUD
 * tiles for openings and the required CS2 PRO Score, labelled sections (roles wanted, training
 * days, maps, languages with flags, members) and touch-size actions. Same data and actions.
 */
function TeamCard({
  team,
  onApply,
  canApply,
}: {
  team: FinderTeam;
  onApply: () => void;
  canApply: boolean;
}) {
  const t = useT();
  const l = team.listing;
  const open = team.recruiting && l !== null;
  const openings = l
    ? [
        l.starterSlots ? `${l.starterSlots} ${t("team.roster.starters")}` : null,
        l.substituteSlots ? `${l.substituteSlots} ${t("team.roster.subs")}` : null,
        l.coachSlot ? t("team.coach") : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  const score =
    l && (l.scoreMin !== null || l.scoreMax !== null)
      ? `${l.scoreMin ?? 0}–${l.scoreMax ?? 100}`
      : "—";
  return (
    <HudCard edge={open ? 0.9 : 0.3} attrs={{ "data-finder-team": team.slug }}>
      <TeamBannerArt
        bannerUrl={team.bannerUrl ?? null}
        seed={team.slug}
        className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-32 opacity-50 [mask-image:linear-gradient(to_bottom,black,transparent)]"
      />
      <div className="relative space-y-4 p-4 pl-5 @2xl:p-5 @2xl:pl-6">
        <div
          className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 pr-6 [grid-template-areas:'photo_id''stats_stats'] @3xl:grid-cols-[auto_minmax(0,1fr)_minmax(0,20rem)] @3xl:gap-4 @3xl:[grid-template-areas:'photo_id_stats']"
          data-finder-card-head
        >
          <div className="[grid-area:photo]">
            <HudPhoto
              src={team.logoUrl}
              name={team.name}
              square
              badge={open ? t("team.pub.recruiting") : null}
            />
          </div>
          <div className="min-w-0 [grid-area:id]">
            <a
              href={`/t/${team.slug}`}
              className="break-words font-display text-lg font-bold uppercase leading-tight tracking-wide text-foreground hover:text-primary @2xl:text-xl"
              data-finder-team-name
            >
              {team.name}
              {team.tag ? <span className="ml-1.5 text-muted-foreground">[{team.tag}]</span> : null}
            </a>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 font-semibold uppercase tracking-wide",
                  open ? "text-primary" : "text-muted-foreground",
                )}
                data-finder-open={open}
              >
                <span
                  aria-hidden
                  className={cn("size-1.5 rounded-full", open ? "bg-primary" : "bg-border")}
                />
                {open ? t("team.pub.recruiting") : t("team.finder.readOnly")}
              </span>
              {team.region ? (
                <span className="uppercase tracking-wide">
                  {t(`team.region.${team.region}` as TranslationKey)}
                </span>
              ) : null}
              {team.country ? (
                <span className="inline-flex items-center gap-1">
                  <CountryFlag code={team.country} />
                  <span className="uppercase">{team.country}</span>
                </span>
              ) : null}
              {team.teamType ? (
                <span className="uppercase tracking-wide">
                  {t(`team.goal.${team.teamType}` as TranslationKey)}
                </span>
              ) : null}
            </div>
            {team.description ? (
              <p className="mt-1.5 line-clamp-3 break-words text-sm text-foreground">
                {team.description}
              </p>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-2 [grid-area:stats]" data-finder-metrics>
            <StatTile
              label={t("team.finder.openings")}
              value={open && openings ? openings : "—"}
              accent={open}
            />
            <StatTile label="CS2 PRO Score" value={open ? score : "—"} />
          </div>
        </div>

        <div className="grid gap-4 @xl:grid-cols-2" data-finder-card-body>
          <Section label={t("team.finder.members")}>
            <Slots team={team} />
          </Section>
          {open ? (
            <Section label={t("team.finder.rolesWanted")}>
              <RoleChips selected={l!.roles} />
            </Section>
          ) : null}
          {open ? (
            <Section label={t("team.lft.days")}>
              <div className="flex flex-wrap gap-2">
                <DayChips days={l!.days} />
                <PeriodChips periods={l!.periods} />
              </div>
            </Section>
          ) : null}
          {open && l!.maps.length ? (
            <Section label={t("team.lft.maps")}>
              <ul className="flex flex-wrap gap-1.5">
                {l!.maps.map((m) => (
                  <li
                    key={m}
                    className="rounded border border-border px-2 py-1 font-mono text-xs font-semibold uppercase tracking-wide text-foreground"
                  >
                    {mapDisplayName(m)}
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
          {team.languages.length ? (
            <Section label={t("team.scout.card.languages")}>
              <ul className="flex flex-wrap gap-x-3 gap-y-1.5 text-sm text-foreground">
                {team.languages.map((code) => (
                  <li key={code}>
                    <LanguageName code={code} />
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
        </div>

        <div
          className="grid grid-cols-2 gap-2 border-t border-border/70 pt-4 @lg:flex @lg:flex-wrap @lg:items-center"
          data-finder-actions
        >
          {!open ? (
            <p className="col-span-2 text-sm text-muted-foreground">{t("team.finder.fullHint")}</p>
          ) : team.applied ? (
            <span className="col-span-2 inline-flex min-h-10 items-center text-sm font-semibold text-primary @lg:col-span-1">
              {t("team.finder.applied")}
            </span>
          ) : (
            <button
              type="button"
              disabled={!canApply}
              onClick={onApply}
              className="col-span-2 min-h-10 rounded-md bg-primary px-5 text-sm font-bold uppercase text-primary-foreground disabled:opacity-50 @lg:col-span-1"
              data-finder-apply
            >
              {t("team.finder.apply")}
            </button>
          )}
          <a
            href={`/t/${team.slug}`}
            className="col-span-2 inline-flex min-h-10 items-center justify-center text-sm font-semibold text-muted-foreground hover:text-primary @lg:col-span-1 @lg:ml-auto"
          >
            {t("team.finder.viewTeam")} →
          </a>
        </div>
      </div>
    </HudCard>
  );
}

function MyApplicationsList() {
  const t = useT();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["team", "my-applications"],
    queryFn: () => listMyApplications(),
  });
  const cancel = useMutation({
    mutationFn: (applicationId: string) => cancelApplication({ data: { applicationId } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["team", "my-applications"] }),
  });
  if (q.isLoading)
    return <div className="h-32 animate-pulse rounded-xl border border-border bg-card" />;
  const rows = q.data ?? [];
  if (!rows.length)
    return (
      <div
        className="rounded-xl border border-border bg-card p-6 text-center"
        data-my-applications="empty"
      >
        <h2 className="font-display text-xl font-bold text-foreground">
          {t("team.finder.noApplications")}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">{t("team.finder.noApplicationsBody")}</p>
      </div>
    );
  return (
    <ul className="space-y-3" data-my-applications="list">
      {rows.map((a) => (
        <li
          key={a.id}
          className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4"
        >
          <HudPhoto src={a.teamLogoUrl ?? null} name={a.teamName} size={44} square />
          <a
            href={`/t/${a.teamSlug}`}
            className="min-w-0 flex-1 truncate font-semibold text-foreground hover:text-primary"
          >
            {a.teamName}
          </a>
          <span className="text-sm text-muted-foreground">
            {t(a.role === "coach" ? "team.coach" : (`team.role.${a.role}` as TranslationKey))}
          </span>
          <span
            className="rounded-full border border-border px-3 py-1 text-xs font-semibold uppercase"
            data-application-status={a.status}
          >
            {t(`team.app.status.${a.status}` as TranslationKey)}
          </span>
          {a.note ? (
            <span className="basis-full text-sm text-muted-foreground">{a.note}</span>
          ) : null}
          {a.status === "accepted" ? (
            <Link to="/team/invites" className="text-sm font-semibold text-primary">
              {t("team.inv.myTitle")}
            </Link>
          ) : null}
          {["sent", "viewed", "in_review", "tryout_invited"].includes(a.status) ? (
            <button
              type="button"
              className="min-h-9 text-sm text-destructive hover:underline"
              onClick={() => cancel.mutate(a.id)}
            >
              {t("team.set.cancel")}
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export type FinderTab = "teams" | "applications" | "lft";

export function TeamFinder({
  inTeam,
  initialTab,
}: {
  inTeam: boolean;
  initialTab?: FinderTab | undefined;
}) {
  const t = useT();
  const [tab, setTab] = useState<FinderTab>(initialTab ?? "teams");
  // /teams?tab=lft (the "Editar perfil LFT" button on /team) opens the LFT tab
  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);
  const [f, setF] = useState<FinderFilters>(DEFAULT_FILTERS);
  // the dialog's draft: survives closing/reopening, reaches `f` only on "Aplicar filtros"
  const [draft, setDraft] = useState<FinderFilters>(DEFAULT_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [applyTo, setApplyTo] = useState<FinderTeam | null>(null);
  const teams = useQuery({
    queryKey: ["team", "finder", f],
    queryFn: () => listFinderTeams({ data: f }),
    enabled: tab === "teams",
  });
  const shown = (teams.data ?? []).filter((x) => matchesSearch(x, search));
  const tabBtn = (id: typeof tab, label: TranslationKey) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={cn(
        "min-h-11 border-b-2 px-4 text-sm font-bold uppercase tracking-wide",
        tab === id ? "border-primary text-foreground" : "border-transparent text-muted-foreground",
      )}
      data-finder-tab={id}
    >
      {t(label)}
    </button>
  );
  return (
    <div className="space-y-5" data-team-finder>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border">
        <div role="tablist" className="flex flex-wrap">
          {tabBtn("teams", "team.finder.tabTeams")}
          {tabBtn("applications", "team.finder.tabApplications")}
          {tabBtn("lft", "team.lft.panelTitle")}
        </div>
        <Link
          to="/team/activate"
          className="min-h-10 px-2 text-sm font-bold uppercase text-primary"
        >
          + {t("team.finder.createTeam")}
        </Link>
      </div>
      <div className="min-w-0 space-y-4">
        {tab === "teams" ? (
          <>
            <FinderFilterBar
              applied={f}
              onApply={setF}
              draft={draft}
              setDraft={setDraft}
              open={filtersOpen}
              setOpen={setFiltersOpen}
              search={search}
              setSearch={setSearch}
              extra={<LftQuickControls onEdit={() => setTab("lft")} />}
            />
            <p className="text-sm font-semibold text-muted-foreground" data-finder-count>
              {shown.length} {t("team.finder.shown")}
            </p>
            {teams.isLoading ? (
              <div className="h-48 animate-pulse rounded-xl border border-border bg-card" />
            ) : shown.length === 0 ? (
              <p className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
                {t("team.finder.empty")}
              </p>
            ) : (
              <ul className="grid gap-3 2xl:grid-cols-2" data-finder-list>
                {shown.map((team) => (
                  <TeamCard
                    key={team.slug}
                    team={team}
                    canApply={!inTeam}
                    onApply={() => setApplyTo(team)}
                  />
                ))}
              </ul>
            )}
            {inTeam ? (
              <p className="text-sm text-muted-foreground">{t("team.finder.inTeamHint")}</p>
            ) : null}
          </>
        ) : tab === "applications" ? (
          <MyApplications />
        ) : (
          <LftPanel />
        )}
      </div>
      {applyTo ? <ApplyDialog team={applyTo} onClose={() => setApplyTo(null)} /> : null}
    </div>
  );
}

/** "Procurando time (LFT)" — the full LFT editor, as a tab of /teams (moved off /profile). */
function LftPanel() {
  const t = useT();
  return (
    <section className="rounded-xl border border-border bg-card p-5" data-lft-panel>
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold uppercase tracking-wide text-foreground">
        <GraduationCap className="size-5 text-primary" aria-hidden />
        {t("team.lft.panelTitle")}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("team.lft.panelBody")}</p>
      <div className="mt-4">
        <LftEditor />
      </div>
    </section>
  );
}

function MyTryouts() {
  const t = useT();
  const q = useQuery({ queryKey: ["team", "my-tryouts"], queryFn: () => listMyTryouts() });
  const rows = q.data ?? [];
  if (!rows.length) return null;
  return (
    <section className="space-y-2 rounded-xl border border-primary/40 bg-card p-4" data-my-tryouts>
      <h2 className="font-display text-lg font-bold text-foreground">{t("team.tryout.mine")}</h2>
      <ul className="space-y-1 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3">
            <HudPhoto src={r.teamLogoUrl ?? null} name={r.teamName} size={40} square />
            <a
              href={`/t/${r.teamSlug}`}
              className="font-semibold text-foreground hover:text-primary"
            >
              {r.teamName}
            </a>
            <span className="text-muted-foreground">
              {new Date(r.scheduledAt).toLocaleString()}
            </span>
            <span className="ml-auto rounded-full border border-border px-3 py-0.5 text-xs font-semibold uppercase">
              {t(`team.tryout.status.${r.status}` as TranslationKey)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function MyApplications() {
  return (
    <div className="space-y-4">
      <MyTryouts />
      <MyApplicationsList />
    </div>
  );
}
