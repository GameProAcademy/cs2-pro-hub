/**
 * Missão 3 (Frente 10) — pure calendar logic for /team/calendar and the dashboard's
 * "Próximas partidas": month and week grids in the viewer's time zone, the first day of the week
 * of the viewer's locale, category filtering and countdowns. No dates are invented: every event
 * comes from team_events.
 */
export const CALENDAR_KINDS = ["practice", "match", "review", "tryout", "other"] as const;
export type CalendarKind = (typeof CALENDAR_KINDS)[number];

export interface CalendarEvent {
  id: string;
  kind: CalendarKind;
  title: string;
  startsAt: string;
  endsAt: string | null;
}

/** Category look (token classes only; the label comes from i18n `team.cal.kind.*`). */
export const KIND_STYLE: Record<CalendarKind, { dot: string; chip: string }> = {
  match: { dot: "bg-primary", chip: "border-primary/50 bg-primary/15 text-primary" },
  practice: { dot: "bg-side-ct", chip: "border-side-ct/50 bg-side-ct/15 text-side-ct" },
  review: { dot: "bg-warning", chip: "border-warning/50 bg-warning/15 text-warning" },
  tryout: { dot: "bg-side-t", chip: "border-side-t/50 bg-side-t/15 text-side-t" },
  other: { dot: "bg-muted-foreground", chip: "border-border bg-muted/40 text-muted-foreground" },
};

/** 0 = Sunday … 6 = Saturday, from the locale's region (Intl week info when available). */
export function firstDayOfWeek(intlTag: string): number {
  try {
    const loc = new Intl.Locale(intlTag) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info && typeof info.firstDay === "number") return info.firstDay % 7; // ISO: 7 = Sunday
  } catch {
    /* fall through */
  }
  const region = intlTag.split("-")[1]?.toUpperCase();
  return region === "US" || region === "BR" || region === "CA" || region === "MX" ? 0 : 1;
}

/** Local calendar day key "YYYY-MM-DD" of an instant, in the given time zone. */
export function dayKey(d: Date, timeZone?: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
  return parts; // en-CA formats as YYYY-MM-DD
}

const keyOf = (y: number, m: number, d: number) =>
  `${String(y).padStart(4, "0")}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

export interface GridDay {
  key: string;
  day: number;
  inMonth: boolean;
}

/** 6 weeks × 7 days covering `month` (0-based) of `year`, starting on the locale's first day. */
export function monthGrid(year: number, month: number, weekStart: number): GridDay[] {
  const first = new Date(Date.UTC(year, month, 1));
  const lead = (first.getUTCDay() - weekStart + 7) % 7;
  const out: GridDay[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(Date.UTC(year, month, 1 - lead + i));
    out.push({
      key: keyOf(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
      day: d.getUTCDate(),
      inMonth: d.getUTCMonth() === month,
    });
  }
  return out;
}

/** The 7 day keys of the week containing `key`. */
export function weekDays(key: string, weekStart: number): string[] {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  const base = new Date(Date.UTC(y, m - 1, d));
  const back = (base.getUTCDay() - weekStart + 7) % 7;
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(Date.UTC(y, m - 1, d - back + i));
    return keyOf(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate());
  });
}

/** Shift a day key by n days. */
export function addDays(key: string, n: number): string {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return keyOf(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate());
}

/** Events grouped by their local start day, sorted by start, only the enabled kinds. */
export function eventsByDay<T extends CalendarEvent>(
  events: readonly T[],
  kinds: ReadonlySet<CalendarKind>,
  timeZone?: string,
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const e of [...events].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    if (!kinds.has(e.kind)) continue;
    const k = dayKey(new Date(e.startsAt), timeZone);
    const list = map.get(k) ?? [];
    list.push(e);
    map.set(k, list);
  }
  return map;
}

/** Upcoming events (not finished yet), soonest first. */
export function upcoming<T extends CalendarEvent>(
  events: readonly T[],
  now: number,
  opts: { kinds?: ReadonlySet<CalendarKind>; limit?: number } = {},
): T[] {
  return events
    .filter((e) => new Date(e.endsAt ?? e.startsAt).getTime() > now)
    .filter((e) => !opts.kinds || opts.kinds.has(e.kind))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .slice(0, opts.limit ?? 5);
}

export type Countdown =
  { state: "live" } | { state: "soon"; days: number; hours: number; minutes: number };

/** Time left until `startsAt` (or "live" between start and end). */
export function countdown(startsAt: string, endsAt: string | null, now: number): Countdown {
  const start = new Date(startsAt).getTime();
  const end = endsAt ? new Date(endsAt).getTime() : start;
  if (now >= start && now < Math.max(end, start + 1)) return { state: "live" };
  const left = Math.max(0, start - now);
  const minutes = Math.floor(left / 60_000);
  return {
    state: "soon",
    days: Math.floor(minutes / 1440),
    hours: Math.floor((minutes % 1440) / 60),
    minutes: minutes % 60,
  };
}

/** Visible range of a month grid as ISO instants (for the server query, ±1 day of slack). */
export function gridRange(grid: readonly GridDay[]): { from: string; to: string } {
  return {
    from: `${addDays(grid[0]!.key, -1)}T00:00:00Z`,
    to: `${addDays(grid[grid.length - 1]!.key, 2)}T00:00:00Z`,
  };
}
