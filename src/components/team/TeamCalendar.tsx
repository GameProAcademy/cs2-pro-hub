/**
 * CS2 PRO TIMES — team calendar (T15; Missão 3 F10 redesign). Month and week views in the
 * viewer's locale and time zone, category filters, the next events beside the grid, and the
 * staff's "Novo evento" panel (owner/coach create and remove; members see). Every event comes
 * from team_events; nothing is invented.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Radio, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { useI18n, useT, type TranslationKey } from "@/i18n";
import type { TeamErrorCode } from "@/lib/team/teamCore";
import {
  addDays,
  CALENDAR_KINDS,
  countdown,
  dayKey,
  eventsByDay,
  firstDayOfWeek,
  gridRange,
  KIND_STYLE,
  monthGrid,
  upcoming,
  weekDays,
  type CalendarKind,
} from "@/lib/team/teamCalendar";
import {
  deleteTeamEvent,
  listTeamEvents,
  saveTeamEvent,
  type TeamEvent,
} from "@/lib/team/teamOpponents.functions";
import { cn } from "@/lib/utils";

const tk = (k: string) => k as TranslationKey;
const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";
const btn =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

/** "2 d 3 h 30 min" in the viewer's locale (Intl unit formatting). */
export function formatCountdown(
  c: { days: number; hours: number; minutes: number },
  intlTag: string,
): string {
  const f = (n: number, unit: "day" | "hour" | "minute") =>
    new Intl.NumberFormat(intlTag, { style: "unit", unit, unitDisplay: "narrow" }).format(n);
  const parts: string[] = [];
  if (c.days) parts.push(f(c.days, "day"));
  if (c.hours || c.days) parts.push(f(c.hours, "hour"));
  if (!c.days) parts.push(f(c.minutes, "minute"));
  return parts.join(" ");
}

function todayKey(): string {
  return dayKey(new Date());
}

/** `openCreate`: the dashboard's "Agendar evento" opens this same form (no parallel form). */
export function TeamCalendar({
  teamId,
  openCreate = false,
}: {
  teamId: string;
  openCreate?: boolean;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  const qc = useQueryClient();
  const weekStart = firstDayOfWeek(intlTag);
  const [view, setView] = useState<"month" | "week">("month");
  const [cursor, setCursor] = useState<string>(todayKey); // a day inside the visible period
  const [selected, setSelected] = useState<string | null>(null);
  const [kinds, setKinds] = useState<Set<CalendarKind>>(() => new Set(CALENDAR_KINDS));
  const [creating, setCreating] = useState(openCreate);

  const [cy, cm] = cursor.split("-").map(Number) as [number, number];
  const grid = useMemo(() => monthGrid(cy, cm - 1, weekStart), [cy, cm, weekStart]);
  const week = useMemo(() => weekDays(cursor, weekStart), [cursor, weekStart]);
  const range =
    view === "month"
      ? gridRange(grid)
      : { from: `${addDays(week[0]!, -1)}T00:00:00Z`, to: `${addDays(week[6]!, 2)}T00:00:00Z` };
  const q = useQuery({
    queryKey: ["team", "events", teamId, range.from, range.to],
    queryFn: () => listTeamEvents({ data: { teamId, ...range } }),
  });
  const next = useQuery({
    queryKey: ["team", "events", teamId, "upcoming"],
    queryFn: () => listTeamEvents({ data: { teamId } }),
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["team", "events", teamId] });
  const del = useMutation({
    mutationFn: (id: string) => deleteTeamEvent({ data: { id } }),
    onSuccess: refresh,
  });

  const events = q.data?.events ?? [];
  const staff = q.data?.staff === true;
  const byDay = eventsByDay(events, kinds);
  const now = Date.now();
  const soon = upcoming(next.data?.events ?? [], now, { kinds, limit: 6 });
  const today = todayKey();

  const weekdayNames = week.map((k) =>
    new Intl.DateTimeFormat(intlTag, { weekday: "short", timeZone: "UTC" }).format(
      new Date(`${k}T12:00:00Z`),
    ),
  );
  const title =
    view === "month"
      ? new Intl.DateTimeFormat(intlTag, {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(Date.UTC(cy, cm - 1, 1)))
      : `${new Intl.DateTimeFormat(intlTag, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${week[0]}T12:00:00Z`))} – ${new Intl.DateTimeFormat(intlTag, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${week[6]}T12:00:00Z`))}`;
  const move = (dir: -1 | 1) => {
    if (view === "week") return setCursor(addDays(cursor, 7 * dir));
    const d = new Date(Date.UTC(cy, cm - 1 + dir, 1));
    setCursor(dayKey(d, "UTC"));
  };
  const time = (iso: string) =>
    new Intl.DateTimeFormat(intlTag, { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  const selectedEvents = selected ? (byDay.get(selected) ?? []) : [];

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]" data-team-calendar>
      <section className="surface-panel min-w-0 overflow-hidden rounded-xl border border-border">
        <header className="vgl-grid relative flex flex-wrap items-center justify-between gap-3 border-b border-border bg-elevated/60 px-4 py-3">
          <span aria-hidden className="absolute bottom-0 left-0 h-0.5 w-24 bg-primary" />
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={cn(btn, "min-h-9 w-9 border-border px-0")}
              aria-label={t(tk("m3.cal.prev"))}
              onClick={() => move(-1)}
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              className={cn(btn, "min-h-9 w-9 border-border px-0")}
              aria-label={t(tk("m3.cal.next"))}
              onClick={() => move(1)}
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
            <h2
              className="font-display text-lg font-semibold capitalize tracking-wide text-foreground"
              aria-live="polite"
              data-cal-title
            >
              {title}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={cn(btn, "border-border")}
              onClick={() => {
                setCursor(todayKey());
                setSelected(todayKey());
              }}
            >
              {t(tk("m3.cal.today"))}
            </button>
            <div role="group" className="inline-flex rounded-md border border-border p-0.5">
              {(["month", "week"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                  className={cn(
                    "min-h-8 rounded px-3 text-sm font-semibold",
                    view === v ? "bg-primary text-primary-foreground" : "text-muted-foreground",
                  )}
                  data-cal-view={v}
                >
                  {t(tk(`m3.cal.${v}`))}
                </button>
              ))}
            </div>
            {staff ? (
              <button
                type="button"
                className={cn(btn, "border-primary bg-primary text-primary-foreground")}
                onClick={() => setCreating(true)}
                data-cal-new
              >
                <Plus className="size-4" aria-hidden />
                {t(tk("m3.cal.new"))}
              </button>
            ) : null}
          </div>
        </header>

        <div
          className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2"
          role="group"
          aria-label={t(tk("m3.cal.filters"))}
          data-cal-filters
        >
          {CALENDAR_KINDS.map((k) => {
            const on = kinds.has(k);
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  const nextKinds = new Set(kinds);
                  if (on) nextKinds.delete(k);
                  else nextKinds.add(k);
                  setKinds(nextKinds);
                }}
                className={cn(
                  "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold",
                  on ? KIND_STYLE[k].chip : "border-border text-muted-foreground opacity-60",
                )}
                data-cal-filter={k}
              >
                <span aria-hidden className={cn("size-2 rounded-full", KIND_STYLE[k].dot)} />
                {t(tk(`team.cal.kind.${k}`))}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-7 border-b border-border bg-elevated/30">
          {weekdayNames.map((n, i) => (
            <span
              key={i}
              className="px-2 py-1.5 text-center font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground"
            >
              {n}
            </span>
          ))}
        </div>

        {view === "month" ? (
          <div className="grid grid-cols-7" data-cal-month>
            {grid.map((d) => {
              const list = byDay.get(d.key) ?? [];
              const isToday = d.key === today;
              return (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setSelected(d.key)}
                  aria-pressed={selected === d.key}
                  aria-label={`${new Intl.DateTimeFormat(intlTag, { dateStyle: "full", timeZone: "UTC" }).format(new Date(`${d.key}T12:00:00Z`))}${list.length ? ` · ${list.length}` : ""}`}
                  className={cn(
                    "group relative flex min-h-[4.5rem] flex-col items-stretch gap-1 border-b border-r border-border/60 p-1.5 text-left transition-colors hover:bg-primary/5 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-24",
                    !d.inMonth && "bg-background/40 text-muted-foreground/60",
                    selected === d.key && "bg-primary/10",
                  )}
                  data-cal-day={d.key}
                >
                  <span
                    className={cn(
                      "inline-flex size-6 items-center justify-center rounded-full font-mono text-xs tabular-nums",
                      isToday && "bg-primary font-bold text-primary-foreground",
                    )}
                  >
                    {d.day}
                  </span>
                  {list.slice(0, 2).map((e) => (
                    <span
                      key={e.id}
                      className={cn(
                        "hidden truncate rounded border px-1 py-0.5 text-xs sm:block",
                        KIND_STYLE[e.kind].chip,
                      )}
                    >
                      {time(e.startsAt)} {e.title}
                    </span>
                  ))}
                  {list.length ? (
                    <span className="flex items-center gap-1 sm:hidden" aria-hidden>
                      {list.slice(0, 3).map((e) => (
                        <span
                          key={e.id}
                          className={cn("size-1.5 rounded-full", KIND_STYLE[e.kind].dot)}
                        />
                      ))}
                    </span>
                  ) : null}
                  {list.length > 2 ? (
                    <span className="hidden text-xs text-muted-foreground sm:block">
                      {t(tk("m3.cal.more")).replace("{n}", String(list.length - 2))}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-7" data-cal-week>
            {week.map((k, i) => {
              const list = byDay.get(k) ?? [];
              return (
                <div
                  key={k}
                  className={cn(
                    "min-h-40 space-y-1.5 border-b border-r border-border/60 p-2",
                    k === today && "bg-primary/5",
                  )}
                  data-cal-day={k}
                >
                  <p className="flex items-center gap-2 font-mono text-xs text-muted-foreground sm:hidden">
                    {weekdayNames[i]}
                  </p>
                  <p
                    className={cn(
                      "inline-flex size-7 items-center justify-center rounded-full font-mono text-sm tabular-nums",
                      k === today && "bg-primary font-bold text-primary-foreground",
                    )}
                  >
                    {Number(k.slice(8))}
                  </p>
                  {list.length ? (
                    list.map((e) => (
                      <div
                        key={e.id}
                        className={cn(
                          "rounded-md border px-2 py-1.5 text-xs",
                          KIND_STYLE[e.kind].chip,
                        )}
                        data-event={e.kind}
                      >
                        <p className="font-mono">
                          {time(e.startsAt)}
                          {e.endsAt ? `–${time(e.endsAt)}` : ""}
                        </p>
                        <p className="font-semibold text-foreground">{e.title}</p>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-muted-foreground/70">{t(tk("m3.cal.dayEmpty"))}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {q.isPending ? <div className="h-1 animate-pulse bg-primary/40" aria-hidden /> : null}
      </section>

      <aside className="space-y-4">
        {selected && view === "month" ? (
          <section
            className="surface-panel rounded-xl border border-border p-4"
            aria-labelledby="cal-selected"
            data-cal-selected
          >
            <div className="flex items-start justify-between gap-2">
              <h3
                id="cal-selected"
                className="font-display text-sm font-semibold uppercase tracking-wide"
              >
                {new Intl.DateTimeFormat(intlTag, { dateStyle: "full", timeZone: "UTC" }).format(
                  new Date(`${selected}T12:00:00Z`),
                )}
              </h3>
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground"
                aria-label={t(tk("m3.cal.close"))}
                onClick={() => setSelected(null)}
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
            {selectedEvents.length ? (
              <ul className="mt-3 space-y-2">
                {selectedEvents.map((e) => (
                  <EventRow
                    key={e.id}
                    e={e}
                    staff={staff}
                    onRemove={() => del.mutate(e.id)}
                    time={time}
                  />
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">{t("team.cal.empty")}</p>
            )}
          </section>
        ) : null}
        <section
          className="surface-panel rounded-xl border border-border p-4"
          aria-labelledby="cal-upcoming"
          data-cal-upcoming
        >
          <h3
            id="cal-upcoming"
            className="flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wide"
          >
            <CalendarDays className="size-4 text-primary" aria-hidden />
            {t(tk("m3.cal.upcoming"))}
          </h3>
          {soon.length ? (
            <ul className="mt-3 space-y-2">
              {soon.map((e) => (
                <EventRow
                  key={e.id}
                  e={e}
                  staff={staff}
                  onRemove={() => del.mutate(e.id)}
                  time={time}
                  withDate
                />
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">{t(tk("m3.cal.upcomingEmpty"))}</p>
          )}
        </section>
      </aside>

      {creating && staff ? (
        <NewEventPanel
          initialDay={selected}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function EventRow({
  e,
  staff,
  onRemove,
  time,
  withDate,
}: {
  e: TeamEvent;
  staff: boolean;
  onRemove: () => void;
  time: (iso: string) => string;
  withDate?: boolean;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  const c = countdown(e.startsAt, e.endsAt, Date.now());
  return (
    <li className="rounded-lg border border-border bg-background/50 p-3" data-event={e.kind}>
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "rounded-full border px-2 py-0.5 text-xs font-semibold",
            KIND_STYLE[e.kind].chip,
          )}
        >
          {t(tk(`team.cal.kind.${e.kind}`))}
        </span>
        <span className="ml-auto font-mono text-xs text-muted-foreground">
          {c.state === "live" ? (
            <span className="inline-flex items-center gap-1 text-primary">
              <Radio className="size-3" aria-hidden />
              {t(tk("m3.cal.live"))}
            </span>
          ) : (
            t(tk("m3.cal.in")).replace("{t}", formatCountdown(c, intlTag))
          )}
        </span>
      </div>
      <p className="mt-1.5 font-semibold text-foreground">{e.title}</p>
      <p className="font-mono text-xs text-muted-foreground">
        {withDate
          ? new Intl.DateTimeFormat(intlTag, {
              weekday: "short",
              day: "2-digit",
              month: "short",
            }).format(new Date(e.startsAt)) + " · "
          : ""}
        {time(e.startsAt)}
        {e.endsAt ? `–${time(e.endsAt)}` : ""}
      </p>
      {e.notes ? <p className="mt-1 text-sm text-muted-foreground">{e.notes}</p> : null}
      {staff ? (
        <button
          type="button"
          className="mt-2 text-xs font-semibold text-muted-foreground hover:text-destructive"
          onClick={onRemove}
        >
          {t("team.cal.remove")}
        </button>
      ) : null}
    </li>
  );
}

function NewEventPanel({
  initialDay,
  onClose,
  onSaved,
}: {
  initialDay: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const [kind, setKind] = useState<CalendarKind>("practice");
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState(initialDay ? `${initialDay}T20:00` : "");
  const [minutes, setMinutes] = useState(120);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    formRef.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }, []);
  const save = useMutation({
    mutationFn: () => {
      const start = new Date(when);
      return saveTeamEvent({
        data: {
          id: null,
          kind,
          title,
          startsAt: start.toISOString(),
          endsAt: minutes > 0 ? new Date(start.getTime() + minutes * 60_000).toISOString() : null,
          notes,
          opponentId: null,
          boardId: null,
        },
      });
    },
    onSuccess: (r) => {
      if (!r.ok) return setError(r.error);
      onSaved();
    },
  });
  return (
    <form
      ref={formRef}
      className="surface-panel grid gap-3 rounded-xl border border-primary/40 p-4 sm:grid-cols-4 xl:col-span-2"
      onSubmit={(e) => (e.preventDefault(), save.mutate())}
      data-event-create
    >
      <div className="flex items-center justify-between sm:col-span-4">
        <h3 className="font-display text-sm font-semibold uppercase tracking-wide">
          {t(tk("m3.cal.new"))}
        </h3>
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground"
          aria-label={t(tk("m3.cal.close"))}
          onClick={onClose}
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <div
        className="flex flex-wrap gap-2 sm:col-span-4"
        role="radiogroup"
        aria-label={t("team.cal.kind")}
      >
        {CALENDAR_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={cn(
              "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold",
              kind === k ? KIND_STYLE[k].chip : "border-border text-muted-foreground",
            )}
          >
            <span aria-hidden className={cn("size-2 rounded-full", KIND_STYLE[k].dot)} />
            {t(tk(`team.cal.kind.${k}`))}
          </button>
        ))}
      </div>
      <input
        className={cn(field, "sm:col-span-4")}
        value={title}
        maxLength={80}
        placeholder={t("team.cal.title")}
        aria-label={t("team.cal.title")}
        onChange={(e) => setTitle(e.target.value)}
      />
      <input
        type="datetime-local"
        className={cn(field, "sm:col-span-2")}
        value={when}
        onChange={(e) => setWhen(e.target.value)}
        aria-label={t("team.cal.when")}
      />
      <label className="flex items-center gap-2 text-sm text-muted-foreground sm:col-span-2">
        {t("team.cal.duration")}
        <input
          type="number"
          min={0}
          max={600}
          step={15}
          className={cn(field, "w-24")}
          value={minutes}
          onChange={(e) => setMinutes(Math.max(0, Math.min(600, Number(e.target.value) || 0)))}
        />
      </label>
      <input
        className={cn(field, "sm:col-span-4")}
        value={notes}
        maxLength={500}
        placeholder={t("team.cal.notes")}
        aria-label={t("team.cal.notes")}
        onChange={(e) => setNotes(e.target.value)}
      />
      <button
        type="submit"
        className={cn(
          btn,
          "min-h-10 border-primary bg-primary text-primary-foreground sm:col-span-4",
        )}
        disabled={title.trim().length < 2 || !when || save.isPending}
      >
        {t("team.cal.add")}
      </button>
      {error ? (
        <p role="alert" className="text-sm text-destructive sm:col-span-4">
          {t(tk(`team.err.${error}`))}
        </p>
      ) : null}
    </form>
  );
}
