/**
 * CS2 PRO TIMES — Team Coach (T13). Questions about the team, answered only from the team's
 * authorized context with the evidence cited. The conversation lives in this screen only.
 */
import { CoachText } from "@/components/coach/RealCoachChat";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { useI18n, useT, type TranslationKey } from "@/i18n";
import { askTeamCoach } from "@/lib/team/coach/teamCoach.functions";
import type { TeamErrorCode } from "@/lib/team/teamCore";
import { cn } from "@/lib/utils";

type Msg = { role: "user" | "assistant"; content: string };
const LOCALES = ["pt-BR", "pt-PT", "en", "es", "fr"] as const;

export function TeamCoach() {
  const t = useT();
  const { locale } = useI18n();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const loc = (LOCALES as readonly string[]).includes(locale)
    ? (locale as (typeof LOCALES)[number])
    : "en";
  const ask = useMutation({
    mutationFn: (question: string) =>
      askTeamCoach({ data: { question, locale: loc, history: msgs.slice(-6) } }),
    onSuccess: (r, question) => {
      if (!r.ok) return setError(r.error);
      setError(null);
      setMsgs((m) => [
        ...m,
        { role: "user", content: question },
        { role: "assistant", content: r.data.answer },
      ]);
      setQ("");
    },
  });
  const suggestions = ["team.coach.s1", "team.coach.s2", "team.coach.s3"] as const;
  return (
    <div className="space-y-4" data-team-coach>
      <p className="rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
        {t("team.coach.scope")}
      </p>
      <ul className="space-y-3" aria-live="polite" data-team-coach-thread>
        {msgs.map((m, i) => (
          <li
            key={i}
            className={cn(
              "rounded-xl border p-3 text-sm",
              m.role === "user"
                ? "ml-8 border-primary/40 bg-primary/5 text-foreground"
                : "mr-8 border-border bg-card text-foreground",
            )}
          >
            {m.role === "assistant" ? (
              <CoachText content={m.content} />
            ) : (
              <p className="whitespace-pre-line">{m.content}</p>
            )}
          </li>
        ))}
        {ask.isPending ? (
          <li className="mr-8 h-16 animate-pulse rounded-xl border border-border bg-card" />
        ) : null}
      </ul>
      {!msgs.length ? (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((k) => (
            <button
              key={k}
              type="button"
              className="rounded-full border border-border px-3 py-1 text-sm text-foreground hover:border-primary"
              onClick={() => setQ(t(k))}
            >
              {t(k)}
            </button>
          ))}
        </div>
      ) : null}
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim().length >= 3) ask.mutate(q.trim());
        }}
      >
        <textarea
          className="min-h-20 flex-1 rounded-md border border-border bg-background p-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          value={q}
          maxLength={600}
          placeholder={t("team.coach.placeholder")}
          aria-label={t("team.coach.placeholder")}
          onChange={(e) => setQ(e.target.value)}
        />
        <button
          type="submit"
          className="min-h-10 rounded-md border border-primary bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          disabled={ask.isPending || q.trim().length < 3}
        >
          {t("team.coach.ask")}
        </button>
      </form>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t(`team.err.${error}` as TranslationKey)}
        </p>
      ) : null}
    </div>
  );
}
