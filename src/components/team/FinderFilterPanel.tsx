/**
 * Team Finder (/teams) — compact filters: search, "Filtros" (with the number of active filters),
 * "Limpar filtros" and removable chips of what is applied; the full set lives in a grouped dialog
 * (Perfil do time · Composição · Disponibilidade · Preferências competitivas).
 * The dialog edits a draft that survives closing/reopening and only reaches the search on
 * "Aplicar filtros". Filter semantics are the server's (finderFiltersSchema / matchesFilters).
 */
import { Check, Search, SlidersHorizontal, X } from "lucide-react";
import type { ReactNode } from "react";

import { CountrySelect } from "@/components/team/CountrySelect";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { mapDisplayName } from "@/lib/cs2/maps";
import { CountryFlag } from "@/components/common/CountryFlag";
import { countryName } from "@/lib/profile/taxonomy";
import { COMPETITIVE_GOALS, TEAM_LANGUAGES, TEAM_REGIONS } from "@/lib/team/teamCore";
import {
  CS2_MAPS,
  FINDER_ROLES,
  PERIODS,
  type FinderFilters,
} from "@/lib/team/teamFinder.functions";
import {
  activeCount,
  activeKeys,
  clearKey,
  DEFAULT_FILTERS,
  setKey,
  toggleKey,
  type FilterKey,
} from "@/lib/team/finderFilterState";
import { languageOption, type TeamRegion } from "@/lib/team/teamRegions";
import { cn } from "@/lib/utils";

const tk = (k: string) => k as TranslationKey;

/** Human label of one active filter (used by the summary chips). */
export function useFilterLabel() {
  const t = useT();
  const { intlTag } = useI18n();
  return (f: FinderFilters, k: FilterKey): string => {
    switch (k) {
      case "region":
        return t(tk(`team.region.${f.region}`));
      case "country":
        return countryName(f.country!, intlTag);
      case "language":
        return languageOption(f.language!, intlTag).name;
      case "teamType":
        return t(tk(`team.goal.${f.teamType}`));
      case "role":
        return t(f.role === "coach" ? "team.coach" : tk(`team.role.${f.role}`));
      case "vacancy":
        return t(tk(`team.finder.vacancy.${f.vacancy}`));
      case "withCoach":
        return t(tk(`team.finder.coach.${f.withCoach}`));
      case "recruitingOnly":
        return t("team.finder.recruitingOnly");
      case "day":
        return t(tk(`team.dayFull.${f.day}`));
      case "period":
        return t(tk(`team.period.${f.period}`));
      case "map":
        return mapDisplayName(f.map);
      case "score":
        return t(tk("m3.tf.scoreChip")).replace("{n}", String(f.score));
    }
  };
}

function Chip({
  on,
  onClick,
  children,
  ...rest
}: { on: boolean; onClick: () => void; children: ReactNode } & Record<`data-${string}`, unknown>) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        on
          ? "border-primary/70 bg-primary/15 text-foreground"
          : "border-border bg-background/60 text-muted-foreground hover:border-primary/50 hover:text-foreground",
      )}
      {...rest}
    >
      {on ? <Check className="size-3.5 text-primary" aria-hidden /> : null}
      {children}
    </button>
  );
}

function Group({ title, children, id }: { title: string; children: ReactNode; id: string }) {
  return (
    <section className="space-y-3" aria-labelledby={`tf-${id}`} data-filter-group={id}>
      <h3
        id={`tf-${id}`}
        className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-primary"
      >
        {title}
      </h3>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

const select =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";

/** The grouped filter form; edits `draft` only. */
export function FilterForm({
  draft,
  setDraft,
}: {
  draft: FinderFilters;
  setDraft: (f: FinderFilters) => void;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  return (
    <div className="space-y-6" data-filter-form>
      <Group id="profile" title={t(tk("m3.tf.group.profile"))}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("team.act.f.region")}>
            <select
              className={select}
              value={draft.region ?? ""}
              onChange={(e) =>
                setDraft(
                  setKey(draft, "region", (e.target.value || null) as FinderFilters["region"]),
                )
              }
              data-filter-field="region"
            >
              <option value="">{t("team.finder.anyRegion")}</option>
              {TEAM_REGIONS.map((r) => (
                <option key={r} value={r}>
                  {t(tk(`team.region.${r}`))}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t(tk("m3.tf.country"))}>
            <CountrySelect
              className={select}
              region={(draft.region as TeamRegion | null) ?? null}
              value={draft.country ?? ""}
              onChange={(code) => setDraft(setKey(draft, "country", code || null))}
            />
          </Field>
        </div>
        <Field label={t("team.pub.row.languages")}>
          <div className="flex flex-wrap gap-2">
            {TEAM_LANGUAGES.map((l) => {
              const o = languageOption(l, intlTag);
              return (
                <Chip
                  key={l}
                  on={draft.language === l}
                  onClick={() => setDraft(toggleKey(draft, "language", l))}
                  data-filter-chip={`language:${l}`}
                >
                  <CountryFlag code={o.flagCountry} />
                  {o.name}
                </Chip>
              );
            })}
          </div>
        </Field>
        <Field label={t("team.pub.row.type")}>
          <div className="flex flex-wrap gap-2">
            {COMPETITIVE_GOALS.map((g) => (
              <Chip
                key={g}
                on={draft.teamType === g}
                onClick={() => setDraft(toggleKey(draft, "teamType", g))}
                data-filter-chip={`teamType:${g}`}
              >
                {t(tk(`team.goal.${g}`))}
              </Chip>
            ))}
          </div>
        </Field>
      </Group>

      <Group id="roster" title={t(tk("m3.tf.group.roster"))}>
        <Field label={t("team.finder.rolesWanted")}>
          <div className="flex flex-wrap gap-2">
            {FINDER_ROLES.map((r) => (
              <Chip
                key={r}
                on={draft.role === r}
                onClick={() => setDraft(toggleKey(draft, "role", r))}
                data-filter-chip={`role:${r}`}
              >
                {t(r === "coach" ? "team.coach" : tk(`team.role.${r}`))}
              </Chip>
            ))}
          </div>
        </Field>
        <Field label={t("team.finder.openings")}>
          <div className="flex flex-wrap gap-2">
            {(["starter", "substitute", "coach"] as const).map((v) => (
              <Chip
                key={v}
                on={draft.vacancy === v}
                onClick={() => setDraft(toggleKey(draft, "vacancy", v))}
                data-filter-chip={`vacancy:${v}`}
              >
                {t(tk(`team.finder.vacancy.${v}`))}
              </Chip>
            ))}
          </div>
        </Field>
        <Field label={t("team.coach")}>
          <div className="flex flex-wrap gap-2">
            {(["yes", "no"] as const).map((v) => (
              <Chip
                key={v}
                on={draft.withCoach === v}
                onClick={() => setDraft(toggleKey(draft, "withCoach", v))}
                data-filter-chip={`withCoach:${v}`}
              >
                {t(tk(`team.finder.coach.${v}`))}
              </Chip>
            ))}
          </div>
        </Field>
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md border border-border bg-background/60 px-3 text-sm font-medium text-foreground">
          {t("team.finder.recruitingOnly")}
          <input
            type="checkbox"
            className="size-4 accent-[var(--primary)]"
            checked={draft.recruitingOnly}
            onChange={(e) => setDraft(setKey(draft, "recruitingOnly", e.target.checked))}
            data-filter-field="recruitingOnly"
          />
        </label>
      </Group>

      <Group id="availability" title={t(tk("m3.tf.group.availability"))}>
        <Field label={t("team.lft.days")}>
          <div className="flex flex-wrap gap-2">
            {[0, 1, 2, 3, 4, 5, 6].map((d) => (
              <Chip
                key={d}
                on={draft.day === d}
                onClick={() => setDraft(toggleKey(draft, "day", d))}
                data-filter-chip={`day:${d}`}
              >
                {t(tk(`team.dayFull.${d}`))}
              </Chip>
            ))}
          </div>
        </Field>
        <Field label={t("team.finder.period")}>
          <div className="flex flex-wrap gap-2">
            {PERIODS.map((p) => (
              <Chip
                key={p}
                on={draft.period === p}
                onClick={() => setDraft(toggleKey(draft, "period", p))}
                data-filter-chip={`period:${p}`}
              >
                {t(tk(`team.period.${p}`))}
              </Chip>
            ))}
          </div>
        </Field>
      </Group>

      <Group id="competitive" title={t(tk("m3.tf.group.competitive"))}>
        <Field label={t("team.lft.maps")}>
          <div className="flex flex-wrap gap-2">
            {CS2_MAPS.map((m) => (
              <Chip
                key={m}
                on={draft.map === m}
                onClick={() => setDraft(toggleKey(draft, "map", m))}
                data-filter-chip={`map:${m}`}
              >
                {mapDisplayName(m)}
              </Chip>
            ))}
          </div>
        </Field>
        <Field label={t("team.finder.myScore")}>
          <input
            type="number"
            min={0}
            max={100}
            inputMode="numeric"
            className={cn(select, "sm:w-40")}
            value={draft.score ?? ""}
            placeholder="0–100"
            onChange={(e) => {
              const n = e.target.value === "" ? null : Number(e.target.value);
              setDraft(
                setKey(
                  draft,
                  "score",
                  n === null || Number.isNaN(n) ? null : Math.max(0, Math.min(100, Math.round(n))),
                ),
              );
            }}
            data-filter-field="score"
          />
          <p className="text-xs text-muted-foreground">{t(tk("m3.tf.scoreHint"))}</p>
        </Field>
      </Group>
    </div>
  );
}

export function FinderFilterBar({
  applied,
  onApply,
  draft,
  setDraft,
  open,
  setOpen,
  search,
  setSearch,
  extra,
}: {
  applied: FinderFilters;
  onApply: (f: FinderFilters) => void;
  draft: FinderFilters;
  setDraft: (f: FinderFilters) => void;
  open: boolean;
  setOpen: (v: boolean) => void;
  search: string;
  setSearch: (v: string) => void;
  /** Controls shown after the filter buttons, on the search row (same h-11 height). */
  extra?: ReactNode;
}) {
  const t = useT();
  const label = useFilterLabel();
  const count = activeCount(applied);
  const draftCount = activeCount(draft);
  return (
    <div className="space-y-3" data-finder-filters>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">{t(tk("m3.tf.search"))}</span>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t(tk("m3.tf.searchPlaceholder"))}
            className="h-11 w-full rounded-md border border-border bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            data-finder-search
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className={cn(
              "inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md border px-4 text-sm font-semibold transition-colors sm:flex-none",
              count
                ? "border-primary bg-primary/10 text-primary"
                : "border-border text-foreground hover:border-primary/60",
            )}
            aria-haspopup="dialog"
            data-finder-open-filters
          >
            <SlidersHorizontal className="size-4" aria-hidden />
            {t(tk("m3.tf.filters"))}
            {count ? (
              <span
                className="inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground"
                data-finder-active-count={count}
              >
                {count}
              </span>
            ) : null}
          </button>
          {count ? (
            <button
              type="button"
              onClick={() => {
                onApply(DEFAULT_FILTERS);
                setDraft(DEFAULT_FILTERS);
              }}
              className="inline-flex min-h-11 items-center justify-center rounded-md px-3 text-sm font-semibold text-muted-foreground hover:text-foreground"
              data-finder-clear
            >
              {t(tk("m3.tf.clearAll"))}
            </button>
          ) : null}
          {extra}
        </div>
      </div>
      {count ? (
        <ul className="flex flex-wrap gap-2" data-finder-active-chips>
          {activeKeys(applied).map((k) => (
            <li key={k}>
              <button
                type="button"
                onClick={() => {
                  const next = clearKey(applied, k);
                  onApply(next);
                  setDraft(next);
                }}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 py-1 pl-3 pr-2 text-xs font-semibold text-foreground hover:border-primary"
                aria-label={t(tk("m3.tf.removeChip")).replace("{label}", label(applied, k))}
                data-finder-chip={k}
              >
                {label(applied, k)}
                <X className="size-3.5 text-muted-foreground" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="flex max-h-[92dvh] w-[calc(100vw-1rem)] max-w-2xl flex-col gap-0 overflow-hidden rounded-xl p-0 sm:w-full"
          data-finder-dialog
        >
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="flex items-center gap-2 font-display text-lg uppercase tracking-wide">
              <SlidersHorizontal className="size-5 text-primary" aria-hidden />
              {t(tk("m3.tf.filters"))}
              {draftCount ? (
                <span className="rounded-full bg-primary px-2 text-xs font-bold text-primary-foreground">
                  {draftCount}
                </span>
              ) : null}
            </DialogTitle>
            <DialogDescription>{t(tk("m3.tf.dialogHint"))}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
            <FilterForm draft={draft} setDraft={setDraft} />
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border bg-card/80 px-5 py-3">
            <button
              type="button"
              onClick={() => setDraft(DEFAULT_FILTERS)}
              disabled={!draftCount}
              className="min-h-11 rounded-md px-3 text-sm font-semibold text-muted-foreground hover:text-foreground disabled:opacity-50"
              data-finder-dialog-clear
            >
              {t(tk("m3.tf.clear"))}
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(draft);
                setOpen(false);
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-5 text-sm font-bold text-primary-foreground hover:brightness-110"
              data-finder-apply
            >
              <Check className="size-4" aria-hidden />
              {t(tk("m3.tf.apply"))}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
