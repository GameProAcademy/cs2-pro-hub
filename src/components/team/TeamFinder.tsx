/**
 * CS2 PRO TIMES — "Buscar Times" (T5). Find teams, apply, follow my applications, LFT panel.
 * Inspired by the flow of team-finder products, built with the VGLX design system.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Crown, GraduationCap, Shield, UserRound } from "lucide-react";
import { useState } from "react";

import { DayChips, PeriodChips, RoleChips, toggle } from "@/components/team/FinderChips";
import { LftEditor } from "@/components/team/LftEditor";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT, type TranslationKey } from "@/i18n";
import {
  COMPETITIVE_GOALS,
  TEAM_LANGUAGES,
  TEAM_REGIONS,
  type TeamErrorCode,
} from "@/lib/team/teamCore";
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
import { listMyTryouts } from "@/lib/team/teamScout.functions";
import { cn } from "@/lib/utils";

const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";

const DEFAULT_FILTERS: FinderFilters = {
  region: null,
  language: null,
  role: null,
  teamType: null,
  recruitingOnly: false,
  withCoach: "any",
  vacancy: "any",
  day: null,
  period: null,
  map: null,
  country: null,
  score: null,
};

function Slots({ team }: { team: FinderTeam }) {
  const t = useT();
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        {t("team.finder.members")}
      </p>
      <div className="flex gap-1.5">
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
  return (
    <li
      className="grid gap-4 rounded-xl border border-border bg-card p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]"
      data-finder-team={team.slug}
    >
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-background">
            {team.logoUrl ? (
              <img src={team.logoUrl} alt="" className="size-full object-cover" />
            ) : (
              <Shield className="size-5 text-primary" aria-hidden />
            )}
          </span>
          <div className="min-w-0">
            <a
              href={`/t/${team.slug}`}
              className="block truncate font-display text-xl font-bold uppercase text-foreground hover:text-primary"
            >
              {team.name}
              {team.tag ? <span className="ml-1 text-muted-foreground">[{team.tag}]</span> : null}
            </a>
            <span
              className={cn(
                "inline-flex items-center rounded border px-2 py-0.5 text-xs font-bold uppercase",
                open ? "border-primary/60 text-primary" : "border-border text-muted-foreground",
              )}
              data-finder-open={open}
            >
              {open ? t("team.pub.recruiting") : t("team.finder.readOnly")}
            </span>
          </div>
        </div>
        <Slots team={team} />
        <p className="text-xs text-muted-foreground">
          {[
            team.region ? t(`team.region.${team.region}` as TranslationKey) : null,
            team.country,
            team.languages.join(" · ") || null,
            team.teamType ? t(`team.goal.${team.teamType}` as TranslationKey) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <div className="space-y-3">
        {team.description ? <p className="text-sm text-foreground">{team.description}</p> : null}
        {open ? (
          <>
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                {t("team.finder.rolesWanted")}
              </p>
              <RoleChips selected={l!.roles} />
            </div>
            <div className="flex flex-wrap gap-4">
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  {t("team.lft.days")}
                </p>
                <DayChips days={l!.days} />
                <PeriodChips periods={l!.periods} />
              </div>
              <div className="space-y-1 text-sm">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  {t("team.finder.openings")}
                </p>
                <p className="text-foreground">
                  {[
                    l!.starterSlots ? `${l!.starterSlots} ${t("team.roster.starters")}` : null,
                    l!.substituteSlots ? `${l!.substituteSlots} ${t("team.roster.subs")}` : null,
                    l!.coachSlot ? t("team.coach") : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {l!.scoreMin !== null || l!.scoreMax !== null ? (
                  <p className="text-muted-foreground">
                    CS2 PRO Score {l!.scoreMin ?? 0}–{l!.scoreMax ?? 100}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="flex justify-end">
              {team.applied ? (
                <span className="text-sm font-semibold text-primary">
                  {t("team.finder.applied")}
                </span>
              ) : (
                <button
                  type="button"
                  disabled={!canApply}
                  onClick={onApply}
                  className="min-h-10 rounded-md bg-primary px-5 text-sm font-bold uppercase text-primary-foreground disabled:opacity-50"
                  data-finder-apply
                >
                  {t("team.finder.apply")}
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t("team.finder.fullHint")}</p>
        )}
      </div>
    </li>
  );
}

function Filters({ f, setF }: { f: FinderFilters; setF: (f: FinderFilters) => void }) {
  const t = useT();
  const sel = <K extends keyof FinderFilters>(k: K, v: string) =>
    setF({ ...f, [k]: v === "" ? null : (v as FinderFilters[K]) });
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" data-finder-filters>
      <select
        className={field}
        value={f.region ?? ""}
        onChange={(e) => sel("region", e.target.value)}
        aria-label={t("team.act.f.region")}
      >
        <option value="">{t("team.finder.anyRegion")}</option>
        {TEAM_REGIONS.map((r) => (
          <option key={r} value={r}>
            {t(`team.region.${r}` as TranslationKey)}
          </option>
        ))}
      </select>
      <select
        className={field}
        value={f.language ?? ""}
        onChange={(e) => sel("language", e.target.value)}
        aria-label={t("team.pub.row.languages")}
      >
        <option value="">{t("team.finder.anyLanguage")}</option>
        {TEAM_LANGUAGES.map((l) => (
          <option key={l} value={l}>
            {l}
          </option>
        ))}
      </select>
      <select
        className={field}
        value={f.role ?? ""}
        onChange={(e) => sel("role", e.target.value)}
        aria-label={t("team.finder.rolesWanted")}
      >
        <option value="">{t("team.finder.anyRole")}</option>
        {FINDER_ROLES.map((r) => (
          <option key={r} value={r}>
            {t(r === "coach" ? "team.coach" : (`team.role.${r}` as TranslationKey))}
          </option>
        ))}
      </select>
      <select
        className={field}
        value={f.teamType ?? ""}
        onChange={(e) => sel("teamType", e.target.value)}
        aria-label={t("team.pub.row.type")}
      >
        <option value="">{t("team.finder.anyType")}</option>
        {COMPETITIVE_GOALS.map((g) => (
          <option key={g} value={g}>
            {t(`team.goal.${g}` as TranslationKey)}
          </option>
        ))}
      </select>
      <select
        className={field}
        value={f.vacancy}
        onChange={(e) => setF({ ...f, vacancy: e.target.value as FinderFilters["vacancy"] })}
        aria-label={t("team.finder.openings")}
      >
        {(["any", "starter", "substitute", "coach"] as const).map((v) => (
          <option key={v} value={v}>
            {t(`team.finder.vacancy.${v}` as TranslationKey)}
          </option>
        ))}
      </select>
      <select
        className={field}
        value={f.withCoach}
        onChange={(e) => setF({ ...f, withCoach: e.target.value as FinderFilters["withCoach"] })}
        aria-label={t("team.coach")}
      >
        {(["any", "yes", "no"] as const).map((v) => (
          <option key={v} value={v}>
            {t(`team.finder.coach.${v}` as TranslationKey)}
          </option>
        ))}
      </select>
      <select
        className={field}
        value={f.map ?? ""}
        onChange={(e) => sel("map", e.target.value)}
        aria-label={t("team.lft.maps")}
      >
        <option value="">{t("team.finder.anyMap")}</option>
        {CS2_MAPS.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
      <div className="flex items-center gap-2">
        <select
          className={field}
          value={f.day ?? ""}
          onChange={(e) =>
            setF({ ...f, day: e.target.value === "" ? null : Number(e.target.value) })
          }
          aria-label={t("team.lft.days")}
        >
          <option value="">{t("team.finder.anyDay")}</option>
          {[0, 1, 2, 3, 4, 5, 6].map((d) => (
            <option key={d} value={d}>
              {t(`team.dayFull.${d}` as TranslationKey)}
            </option>
          ))}
        </select>
        <select
          className={field}
          value={f.period ?? ""}
          onChange={(e) => sel("period", e.target.value)}
          aria-label={t("team.finder.period")}
        >
          <option value="">{t("team.finder.anyPeriod")}</option>
          {PERIODS.map((p) => (
            <option key={p} value={p}>
              {t(`team.period.${p}` as TranslationKey)}
            </option>
          ))}
        </select>
      </div>
      <label className="flex min-h-10 items-center gap-2 text-sm text-foreground">
        <input
          type="checkbox"
          checked={f.recruitingOnly}
          onChange={(e) => setF({ ...f, recruitingOnly: e.target.checked })}
        />
        {t("team.finder.recruitingOnly")}
      </label>
      <label className="flex min-h-10 items-center gap-2 text-sm text-foreground">
        <span className="shrink-0">{t("team.finder.myScore")}</span>
        <input
          type="number"
          min={0}
          max={100}
          className={field}
          value={f.score ?? ""}
          onChange={(e) =>
            setF({
              ...f,
              score:
                e.target.value === "" ? null : Math.max(0, Math.min(100, Number(e.target.value))),
            })
          }
        />
      </label>
    </div>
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

export function TeamFinder({ inTeam }: { inTeam: boolean }) {
  const t = useT();
  const [tab, setTab] = useState<"teams" | "applications">("teams");
  const [f, setF] = useState<FinderFilters>(DEFAULT_FILTERS);
  const [applyTo, setApplyTo] = useState<FinderTeam | null>(null);
  const teams = useQuery({
    queryKey: ["team", "finder", f],
    queryFn: () => listFinderTeams({ data: f }),
    enabled: tab === "teams",
  });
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
        </div>
        <Link
          to="/team/activate"
          className="min-h-10 px-2 text-sm font-bold uppercase text-primary"
        >
          + {t("team.finder.createTeam")}
        </Link>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          {tab === "teams" ? (
            <>
              <Filters f={f} setF={setF} />
              <p className="text-sm font-semibold text-muted-foreground" data-finder-count>
                {(teams.data ?? []).length} {t("team.finder.shown")}
              </p>
              {teams.isLoading ? (
                <div className="h-48 animate-pulse rounded-xl border border-border bg-card" />
              ) : (teams.data ?? []).length === 0 ? (
                <p className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
                  {t("team.finder.empty")}
                </p>
              ) : (
                <ul className="space-y-4">
                  {(teams.data ?? []).map((team) => (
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
          ) : (
            <MyApplications />
          )}
        </div>
        <aside
          className="space-y-3 rounded-xl border border-border bg-card p-4 lg:self-start"
          data-lft-panel
        >
          <h2 className="flex items-center gap-2 font-display text-lg font-bold uppercase tracking-wide text-foreground">
            <GraduationCap className="size-5 text-primary" aria-hidden />
            {t("team.lft.panelTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("team.lft.panelBody")}</p>
          <LftEditor compact />
          <Link to="/profile" className="text-sm font-semibold text-primary">
            {t("team.lft.editFull")}
          </Link>
        </aside>
      </div>
      {applyTo ? <ApplyDialog team={applyTo} onClose={() => setApplyTo(null)} /> : null}
    </div>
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
