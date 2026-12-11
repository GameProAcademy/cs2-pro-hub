/**
 * Team Scout filters (UX mobile 1.0).
 *
 * Desktop (md+): the original grid of selects, unchanged.
 * Phone/tablet (< md): one compact "Filtrar jogadores" button (with the number of active filters)
 * that opens a bottom-sheet modal with every existing filter as visual controls — chips for role,
 * region, language, map, day and time of day, a segmented control for the sort and a switch for
 * the shortlist. The modal edits a draft; "Aplicar filtros" commits it, "Limpar filtros" restores
 * the defaults at once, reopening shows the current selection. Same values, same query: the
 * filters object is exactly the one the selects produce.
 */
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { SlidersHorizontal, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useT, type TranslationKey } from "@/i18n";
import { TEAM_LANGUAGES, TEAM_REGIONS } from "@/lib/team/teamCore";
import { CS2_MAPS, FINDER_ROLES, PERIODS } from "@/lib/team/teamFinder.functions";
import type { ScoutFilters } from "@/lib/team/teamScout.functions";
import { cn } from "@/lib/utils";

export type ScoutUiFilters = Omit<ScoutFilters, "teamId">;

export const SCOUT_START: ScoutUiFilters = {
  role: null,
  region: null,
  language: null,
  map: null,
  day: null,
  period: null,
  scoreMin: null,
  scoreMax: null,
  goal: null,
  slot: "any",
  favoritesOnly: false,
  sort: "fit",
};

const SORTS = ["fit", "score", "recent"] as const;
const DAYS = [0, 1, 2, 3, 4, 5, 6] as const;

/** Filters the user changed from the defaults (the sort is an order, not a filter). */
export function activeScoutFilters(f: ScoutUiFilters): number {
  return (
    [f.role, f.region, f.language, f.map, f.day, f.period].filter((v) => v !== null).length +
    (f.favoritesOnly ? 1 : 0)
  );
}

const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";

/** A selectable chip; the selected one is lime (design-system primary). */
function Chip({
  on,
  onClick,
  children,
  wide = false,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-10 items-center justify-center rounded-md border px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        wide && "w-full",
        on
          ? "border-primary bg-primary/15 text-primary"
          : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
      )}
      data-scout-chip
    >
      {children}
    </button>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
        {label}
      </legend>
      {children}
    </fieldset>
  );
}

/** Single-choice chip row with the "any" option first (value null). */
function OneOf<T extends string | number>({
  value,
  options,
  anyLabel,
  label,
  onChange,
  cols,
}: {
  value: T | null;
  options: readonly T[];
  anyLabel: string;
  label: (v: T) => string;
  onChange: (v: T | null) => void;
  cols?: string;
}) {
  return (
    <div className={cols ? cn("grid gap-2", cols) : "flex flex-wrap gap-2"}>
      <Chip on={value === null} onClick={() => onChange(null)} wide={!!cols}>
        {anyLabel}
      </Chip>
      {options.map((o) => (
        <Chip key={String(o)} on={value === o} onClick={() => onChange(o)} wide={!!cols}>
          {label(o)}
        </Chip>
      ))}
    </div>
  );
}

function MobileFilters({ f, setF }: { f: ScoutUiFilters; setF: (f: ScoutUiFilters) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ScoutUiFilters>(f);
  const active = activeScoutFilters(f);
  const put = <K extends keyof ScoutUiFilters>(k: K, v: ScoutUiFilters[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(v) => {
        // Reopening always starts from what is applied now.
        if (v) setDraft(f);
        setOpen(v);
      }}
    >
      <div className="flex items-center gap-2 md:hidden" data-scout-filters-mobile>
        <DialogPrimitive.Trigger asChild>
          <button
            type="button"
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md border border-border bg-card px-4 text-sm font-semibold text-foreground hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            data-scout-filter-button
          >
            <SlidersHorizontal className="size-4 text-primary" aria-hidden />
            {t("team.scout.filter.open")}
            {active ? (
              <span
                className="ml-1 inline-flex min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold leading-6 text-primary-foreground"
                aria-label={t("team.scout.filter.active").replace("{n}", String(active))}
                data-scout-filter-count={active}
              >
                {active}
              </span>
            ) : null}
          </button>
        </DialogPrimitive.Trigger>
      </div>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 md:hidden" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 flex max-h-[90dvh] flex-col rounded-t-2xl border-t border-border bg-card shadow-xl focus:outline-none data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=closed]:duration-200 data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=open]:duration-300 md:hidden"
          data-scout-filter-modal
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <DialogPrimitive.Title className="font-display text-lg font-bold uppercase tracking-wide text-foreground">
              {t("team.scout.filter.title")}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close
              className="inline-flex size-11 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={t("team.scout.filter.close")}
            >
              <X className="size-5" aria-hidden />
            </DialogPrimitive.Close>
          </div>
          <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
            <Group label={t("team.scout.filter.role")}>
              <OneOf
                value={draft.role}
                options={FINDER_ROLES}
                anyLabel={t("team.finder.anyRole")}
                label={(r) =>
                  t(r === "coach" ? "team.coach" : (`team.role.${r}` as TranslationKey))
                }
                onChange={(v) => put("role", v as ScoutUiFilters["role"])}
              />
            </Group>
            <Group label={t("team.scout.filter.region")}>
              <OneOf
                value={draft.region}
                options={TEAM_REGIONS}
                anyLabel={t("team.finder.anyRegion")}
                label={(r) => t(`team.region.${r}` as TranslationKey)}
                onChange={(v) => put("region", v as ScoutUiFilters["region"])}
                cols="grid-cols-2"
              />
            </Group>
            <Group label={t("team.scout.filter.language")}>
              <OneOf
                value={draft.language}
                options={TEAM_LANGUAGES}
                anyLabel={t("team.finder.anyLanguage")}
                label={(l) => l}
                onChange={(v) => put("language", v as ScoutUiFilters["language"])}
              />
            </Group>
            <Group label={t("team.scout.filter.map")}>
              <OneOf
                value={draft.map}
                options={CS2_MAPS}
                anyLabel={t("team.finder.anyMap")}
                label={(m) => m}
                onChange={(v) => put("map", v as ScoutUiFilters["map"])}
              />
            </Group>
            <Group label={t("team.scout.filter.day")}>
              <OneOf
                value={draft.day}
                options={DAYS}
                anyLabel={t("team.finder.anyDay")}
                label={(d) => t(`team.dayFull.${d}` as TranslationKey)}
                onChange={(v) => put("day", v as ScoutUiFilters["day"])}
              />
            </Group>
            <Group label={t("team.scout.filter.period")}>
              <OneOf
                value={draft.period}
                options={PERIODS}
                anyLabel={t("team.finder.anyPeriod")}
                label={(p) => t(`team.period.${p}` as TranslationKey)}
                onChange={(v) => put("period", v as ScoutUiFilters["period"])}
              />
            </Group>
            <Group label={t("team.scout.filter.sort")}>
              <div
                className="grid grid-cols-3 gap-1 rounded-md border border-border p-1"
                role="radiogroup"
                aria-label={t("team.scout.sort")}
              >
                {SORTS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={draft.sort === s}
                    onClick={() => put("sort", s)}
                    className={cn(
                      "min-h-10 rounded px-2 text-xs font-semibold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      draft.sort === s
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                    data-scout-sort={s}
                  >
                    {t(`team.scout.sort.${s}` as TranslationKey)}
                  </button>
                ))}
              </div>
            </Group>
            <label className="flex min-h-11 items-center justify-between gap-3 rounded-md border border-border px-3 text-sm text-foreground">
              {t("team.scout.favoritesOnly")}
              <button
                type="button"
                role="switch"
                aria-checked={draft.favoritesOnly}
                onClick={() => put("favoritesOnly", !draft.favoritesOnly)}
                className={cn(
                  "relative h-6 w-11 shrink-0 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  draft.favoritesOnly ? "border-primary bg-primary" : "border-border bg-muted",
                )}
                data-scout-favorites
              >
                <span
                  aria-hidden
                  className={cn(
                    "absolute top-0.5 size-4 rounded-full bg-background transition-transform",
                    draft.favoritesOnly ? "translate-x-[22px]" : "translate-x-0.5",
                  )}
                />
              </button>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-border px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={() => {
                // Restores the defaults and applies them at once (nothing stays filtered).
                setDraft(SCOUT_START);
                setF(SCOUT_START);
              }}
              className="min-h-11 rounded-md border border-border px-3 text-sm font-semibold text-foreground hover:border-primary/50"
              data-scout-filter-clear
            >
              {t("team.scout.filter.clear")}
            </button>
            <button
              type="button"
              onClick={() => {
                setF(draft);
                setOpen(false);
              }}
              className="min-h-11 rounded-md border border-primary bg-primary px-3 text-sm font-semibold text-primary-foreground"
              data-scout-filter-apply
            >
              {t("team.scout.filter.apply")}
            </button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Desktop: the original selects (unchanged values and behaviour). */
function DesktopFilters({ f, setF }: { f: ScoutUiFilters; setF: (f: ScoutUiFilters) => void }) {
  const t = useT();
  const sel = <K extends keyof ScoutUiFilters>(k: K, v: string) =>
    setF({ ...f, [k]: v === "" ? null : (v as ScoutUiFilters[K]) });
  return (
    <div className="hidden gap-2 md:grid md:grid-cols-2 lg:grid-cols-4" data-scout-filters>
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
      <select
        className={field}
        value={f.day ?? ""}
        onChange={(e) => setF({ ...f, day: e.target.value === "" ? null : Number(e.target.value) })}
        aria-label={t("team.lft.days")}
      >
        <option value="">{t("team.finder.anyDay")}</option>
        {DAYS.map((d) => (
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
      <select
        className={field}
        value={f.sort}
        onChange={(e) => setF({ ...f, sort: e.target.value as ScoutUiFilters["sort"] })}
        aria-label={t("team.scout.sort")}
      >
        {SORTS.map((s) => (
          <option key={s} value={s}>
            {t(`team.scout.sort.${s}` as TranslationKey)}
          </option>
        ))}
      </select>
      <label className="flex min-h-10 items-center gap-2 text-sm text-foreground">
        <input
          type="checkbox"
          checked={f.favoritesOnly}
          onChange={(e) => setF({ ...f, favoritesOnly: e.target.checked })}
        />
        {t("team.scout.favoritesOnly")}
      </label>
    </div>
  );
}

export function ScoutFilterBar({
  f,
  setF,
}: {
  f: ScoutUiFilters;
  setF: (f: ScoutUiFilters) => void;
}) {
  return (
    <>
      <MobileFilters f={f} setF={setF} />
      <DesktopFilters f={f} setF={setF} />
    </>
  );
}
