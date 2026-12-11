/**
 * Team Scout filters (UX mobile 1.0 + desktop follow-up).
 *
 * Every width: one "Filtrar jogadores" button (with the number of active filters) and the active
 * filters as removable chips; the full set lives in a modal — a bottom sheet on phones, a
 * centered dialog from `md` up. Role, region, language (flag + name), map, day and time of day are
 * chips (lime when selected, "any" first), the sort is a segmented control and the shortlist a
 * switch. The modal edits a draft: "Aplicar filtros" commits it, "Limpar filtros" restores and
 * applies the defaults, reopening shows what is applied. Same values and query as before: the
 * filters object is exactly the one the old selects produced, with only existing options.
 */
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { SlidersHorizontal, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { LanguageName } from "@/components/team/LanguageName";
import { useT, type TranslationKey } from "@/i18n";
import { mapDisplayName } from "@/lib/cs2/maps";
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

type ChipKey = "role" | "region" | "language" | "map" | "day" | "period" | "favoritesOnly";

/** The applied filters as [key, label] pairs, in the modal's order (for the removable chips). */
function useActiveChips() {
  const t = useT();
  return (f: ScoutUiFilters): Array<[ChipKey, ReactNode]> => {
    const out: Array<[ChipKey, ReactNode]> = [];
    if (f.role)
      out.push([
        "role",
        t(f.role === "coach" ? "team.coach" : (`team.role.${f.role}` as TranslationKey)),
      ]);
    if (f.region) out.push(["region", t(`team.region.${f.region}` as TranslationKey)]);
    if (f.language) out.push(["language", <LanguageName key="l" code={f.language} />]);
    if (f.map) out.push(["map", mapDisplayName(f.map)]);
    if (f.day !== null) out.push(["day", t(`team.dayFull.${f.day}` as TranslationKey)]);
    if (f.period) out.push(["period", t(`team.period.${f.period}` as TranslationKey)]);
    if (f.favoritesOnly) out.push(["favoritesOnly", t("team.scout.favoritesOnly")]);
    return out;
  };
}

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
        "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
  label: (v: T) => ReactNode;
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

export function ScoutFilterBar({
  f,
  setF,
}: {
  f: ScoutUiFilters;
  setF: (f: ScoutUiFilters) => void;
}) {
  const t = useT();
  const chipsOf = useActiveChips();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ScoutUiFilters>(f);
  const active = activeScoutFilters(f);
  const chips = chipsOf(f);
  const put = <K extends keyof ScoutUiFilters>(k: K, v: ScoutUiFilters[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));
  const remove = (k: ChipKey) =>
    setF({ ...f, [k]: k === "favoritesOnly" ? false : SCOUT_START[k] } as ScoutUiFilters);
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(v) => {
        // Reopening always starts from what is applied now.
        if (v) setDraft(f);
        setOpen(v);
      }}
    >
      <div className="flex flex-wrap items-center gap-2" data-scout-filters-bar>
        <DialogPrimitive.Trigger asChild>
          <button
            type="button"
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md border border-border bg-card px-4 text-sm font-semibold text-foreground hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none"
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
        <span className="hidden text-sm text-muted-foreground sm:inline" data-scout-sort-label>
          {t("team.scout.filter.sort")}:{" "}
          <span className="font-semibold text-foreground">
            {t(`team.scout.sort.${f.sort}` as TranslationKey)}
          </span>
        </span>
        {chips.length ? (
          <ul className="flex w-full flex-wrap gap-2" data-scout-active-chips>
            {chips.map(([k, label]) => (
              <li key={k}>
                <button
                  type="button"
                  onClick={() => remove(k)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-primary/50 bg-primary/10 pl-3 pr-2 text-xs font-semibold text-foreground hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  data-scout-active-chip={k}
                >
                  {label}
                  <X className="size-3.5 text-primary" aria-hidden />
                  <span className="sr-only">{t("team.scout.filter.clear")}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={cn(
            // phones: bottom sheet
            "fixed inset-x-0 bottom-0 z-50 flex max-h-[90dvh] flex-col rounded-t-2xl border-t border-border bg-card shadow-xl focus:outline-none",
            "data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=closed]:duration-200 data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=open]:duration-300",
            // md+: centered dialog
            "md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:max-h-[85vh] md:w-[min(44rem,calc(100vw-4rem))] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl md:border",
            "md:data-[state=closed]:slide-out-to-bottom-0 md:data-[state=closed]:zoom-out-95 md:data-[state=open]:slide-in-from-bottom-0 md:data-[state=open]:zoom-in-95",
          )}
          data-scout-filter-modal
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3 md:px-6">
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
          <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 md:px-6 md:py-5">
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
                cols="grid-cols-2 md:grid-cols-3"
              />
            </Group>
            <Group label={t("team.scout.filter.language")}>
              <OneOf
                value={draft.language}
                options={TEAM_LANGUAGES}
                anyLabel={t("team.finder.anyLanguage")}
                label={(l) => <LanguageName code={l} />}
                onChange={(v) => put("language", v as ScoutUiFilters["language"])}
              />
            </Group>
            <Group label={t("team.scout.filter.map")}>
              <OneOf
                value={draft.map}
                options={CS2_MAPS}
                anyLabel={t("team.finder.anyMap")}
                label={(m) => mapDisplayName(m)}
                onChange={(v) => put("map", v as ScoutUiFilters["map"])}
              />
            </Group>
            <div className="grid gap-5 md:grid-cols-2">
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
            </div>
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
                      "min-h-10 rounded px-2 text-xs font-semibold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm",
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
          <div className="grid grid-cols-2 gap-2 border-t border-border px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:flex md:justify-end md:px-6 md:pb-4">
            <button
              type="button"
              onClick={() => {
                // Restores the defaults and applies them at once (nothing stays filtered).
                setDraft(SCOUT_START);
                setF(SCOUT_START);
              }}
              className="min-h-11 rounded-md border border-border px-4 text-sm font-semibold text-foreground hover:border-primary/50"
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
              className="min-h-11 rounded-md border border-primary bg-primary px-5 text-sm font-semibold text-primary-foreground"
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
