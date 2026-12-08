/**
 * CS2 PRO TIMES — compact VGLX chips for roles, training days and periods (Team/Player Finder).
 * Read-only by default; pass `onToggle` to make them selectable. Text never below 12 px.
 */
import { Moon, MoonStar, Sun, Sunrise } from "lucide-react";

import { useT, type TranslationKey } from "@/i18n";
import { FINDER_ROLES, PERIODS } from "@/lib/team/teamFinder.functions";
import { cn } from "@/lib/utils";

const PERIOD_ICON = { morning: Sunrise, afternoon: Sun, night: Moon, late: MoonStar } as const;

function chipClass(on: boolean, interactive: boolean) {
  return cn(
    "inline-flex min-h-8 items-center justify-center rounded border px-2 text-xs font-bold uppercase tracking-wide",
    on
      ? "border-primary/60 bg-primary/15 text-foreground"
      : "border-border/60 text-muted-foreground/60",
    interactive && "min-h-9 cursor-pointer hover:border-primary",
  );
}

export function RoleChips({
  selected,
  onToggle,
  roles = FINDER_ROLES,
}: {
  selected: readonly string[];
  onToggle?: (role: string) => void;
  roles?: readonly string[];
}) {
  const t = useT();
  return (
    <div className="flex flex-wrap gap-1" data-role-chips>
      {roles.map((r) => {
        const on = selected.includes(r);
        const label = t(r === "coach" ? "team.coach" : (`team.role.${r}` as TranslationKey));
        return onToggle ? (
          <button
            key={r}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(r)}
            className={chipClass(on, true)}
          >
            {label}
          </button>
        ) : (
          <span key={r} className={chipClass(on, false)} aria-hidden={!on}>
            {label}
          </span>
        );
      })}
    </div>
  );
}

export function DayChips({
  days,
  onToggle,
}: {
  days: readonly number[];
  onToggle?: (d: number) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-wrap gap-1" data-day-chips>
      {[0, 1, 2, 3, 4, 5, 6].map((d) => {
        const on = days.includes(d);
        const label = t(`team.day.${d}` as TranslationKey);
        const full = t(`team.dayFull.${d}` as TranslationKey);
        return onToggle ? (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            aria-label={full}
            title={full}
            onClick={() => onToggle(d)}
            className={cn(chipClass(on, true), "w-9")}
          >
            {label}
          </button>
        ) : (
          <span key={d} title={full} className={cn(chipClass(on, false), "w-8")}>
            {label}
          </span>
        );
      })}
    </div>
  );
}

export function PeriodChips({
  periods,
  onToggle,
}: {
  periods: readonly string[];
  onToggle?: (p: string) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-wrap gap-1" data-period-chips>
      {PERIODS.map((p) => {
        const Icon = PERIOD_ICON[p];
        const on = periods.includes(p);
        const label = t(`team.period.${p}` as TranslationKey);
        return onToggle ? (
          <button
            key={p}
            type="button"
            aria-pressed={on}
            aria-label={label}
            title={label}
            onClick={() => onToggle(p)}
            className={cn(chipClass(on, true), "w-10")}
          >
            <Icon className="size-4" aria-hidden />
          </button>
        ) : (
          <span key={p} title={label} className={cn(chipClass(on, false), "w-9")}>
            <Icon className="size-4" aria-hidden />
            <span className="sr-only">{label}</span>
          </span>
        );
      })}
    </div>
  );
}

export function toggle<T>(list: readonly T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}
