/**
 * CS2 PRO TIMES — team calendar (T15): practices, official matches, reviews and tryouts.
 * Members see it; owner/coach create and remove. Times are shown in the viewer's time zone.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useI18n, useT, type TranslationKey } from "@/i18n";
import type { TeamErrorCode } from "@/lib/team/teamCore";
import {
  deleteTeamEvent,
  EVENT_KINDS,
  listTeamEvents,
  saveTeamEvent,
} from "@/lib/team/teamOpponents.functions";
import { cn } from "@/lib/utils";

const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";
const btn =
  "inline-flex min-h-10 items-center justify-center rounded-md border px-3 text-sm font-semibold disabled:opacity-50";

export function TeamCalendar({ teamId }: { teamId: string }) {
  const t = useT();
  const { intlTag } = useI18n();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["team", "events", teamId],
    queryFn: () => listTeamEvents({ data: { teamId } }),
  });
  const [kind, setKind] = useState<(typeof EVENT_KINDS)[number]>("practice");
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState("");
  const [minutes, setMinutes] = useState(120);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["team", "events", teamId] });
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
      setError(null);
      setTitle("");
      setNotes("");
      refresh();
    },
  });
  const del = useMutation({
    mutationFn: (id: string) => deleteTeamEvent({ data: { id } }),
    onSuccess: refresh,
  });
  const events = q.data?.events ?? [];
  const now = Date.now();
  return (
    <div className="space-y-6">
      {q.data?.staff ? (
        <form
          className="grid gap-2 rounded-xl border border-border bg-card p-4 sm:grid-cols-4"
          onSubmit={(e) => (e.preventDefault(), save.mutate())}
          data-event-create
        >
          <select
            className={field}
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
            aria-label={t("team.cal.kind")}
          >
            {EVENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`team.cal.kind.${k}` as TranslationKey)}
              </option>
            ))}
          </select>
          <input
            className={cn(field, "sm:col-span-3")}
            value={title}
            maxLength={80}
            placeholder={t("team.cal.title")}
            aria-label={t("team.cal.title")}
            onChange={(e) => setTitle(e.target.value)}
          />
          <input
            type="datetime-local"
            className={field}
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            aria-label={t("team.cal.when")}
          />
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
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
            className={cn(field, "sm:col-span-2")}
            value={notes}
            maxLength={500}
            placeholder={t("team.cal.notes")}
            aria-label={t("team.cal.notes")}
            onChange={(e) => setNotes(e.target.value)}
          />
          <button
            type="submit"
            className={cn(btn, "border-primary bg-primary text-primary-foreground sm:col-span-4")}
            disabled={title.trim().length < 2 || !when || save.isPending}
          >
            {t("team.cal.add")}
          </button>
          {error ? (
            <p role="alert" className="text-sm text-destructive sm:col-span-4">
              {t(`team.err.${error}` as TranslationKey)}
            </p>
          ) : null}
        </form>
      ) : null}
      {events.length ? (
        <ul className="space-y-2" data-event-list>
          {events.map((e) => {
            const past = new Date(e.endsAt ?? e.startsAt).getTime() < now;
            return (
              <li
                key={e.id}
                className={cn(
                  "flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4",
                  past && "opacity-60",
                )}
                data-event={e.kind}
              >
                <span className="rounded-full border border-primary/50 px-3 py-0.5 text-xs font-semibold uppercase text-primary">
                  {t(`team.cal.kind.${e.kind}` as TranslationKey)}
                </span>
                <span className="font-semibold text-foreground">{e.title}</span>
                <span className="text-sm text-muted-foreground">
                  {new Date(e.startsAt).toLocaleString(intlTag, {
                    weekday: "short",
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                  {e.endsAt
                    ? ` – ${new Date(e.endsAt).toLocaleTimeString(intlTag, { hour: "2-digit", minute: "2-digit" })}`
                    : ""}
                </span>
                {e.notes ? <span className="w-full text-sm text-foreground">{e.notes}</span> : null}
                {q.data?.staff ? (
                  <button
                    type="button"
                    className={cn(btn, "ml-auto min-h-8 border-border")}
                    onClick={() => del.mutate(e.id)}
                  >
                    {t("team.cal.remove")}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t("team.cal.empty")}</p>
      )}
    </div>
  );
}
