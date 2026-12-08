/**
 * CS2 PRO TIMES — collective review (T12). Deterministic findings with replay links and samples,
 * then review sessions: a question, the rounds and at most 2 open actions. Team decisions, no
 * culprit ranking (findings never name a player).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useI18n, useT, type TranslationKey } from "@/i18n";
import type { TeamErrorCode } from "@/lib/team/teamCore";
import { replayLink } from "@/lib/team/teamFindings";
import {
  addReviewAction,
  closeReview,
  createReview,
  getTeamReview,
  listOpenTeamActions,
  setReviewAction,
  type ReviewSession,
} from "@/lib/team/teamReview.functions";
import { cn } from "@/lib/utils";

const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";
const btn =
  "inline-flex min-h-10 items-center justify-center rounded-md border px-3 text-sm font-semibold disabled:opacity-50";

function Err({ code }: { code: TeamErrorCode | null }) {
  const t = useT();
  return code ? (
    <p role="alert" className="text-sm text-destructive">
      {t(`team.err.${code}` as TranslationKey)}
    </p>
  ) : null;
}

function Session({
  s,
  canManage,
  teamId,
}: {
  s: ReviewSession;
  canManage: boolean;
  teamId: string;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["team", "review", teamId] });
    void qc.invalidateQueries({ queryKey: ["team", "actions", teamId] });
  };
  const done = (r: { ok: boolean; error?: TeamErrorCode }) =>
    r.ok ? (setError(null), refresh()) : setError(r.error ?? null);
  const add = useMutation({
    mutationFn: () => addReviewAction({ data: { reviewId: s.id, text } }),
    onSuccess: (r) => (done(r as never), setText("")),
  });
  const set = useMutation({
    mutationFn: (v: { id: string; status: "open" | "done" | "replaced" }) =>
      setReviewAction({ data: { actionId: v.id, status: v.status } }),
    onSuccess: (r) => done(r as never),
  });
  const close = useMutation({
    mutationFn: () => closeReview({ data: { reviewId: s.id } }),
    onSuccess: (r) => done(r as never),
  });
  const open = s.actions.filter((a) => a.status === "open").length;
  return (
    <li
      className="space-y-3 rounded-xl border border-border bg-card p-4"
      data-review-session={s.status}
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="font-display text-base font-bold text-foreground">{s.question}</h3>
        <span className="text-xs text-muted-foreground">
          {new Date(s.createdAt).toLocaleDateString(intlTag)}
        </span>
        <span className="ml-auto rounded-full border border-border px-2 py-0.5 text-xs uppercase">
          {t(`team.review.status.${s.status}` as TranslationKey)}
        </span>
      </div>
      {s.rounds.length ? (
        <p className="text-xs text-muted-foreground">
          {s.rounds.map((r, i) => (
            <a
              key={i}
              className="mr-2 text-primary"
              href={`/matches/${r.match_id}?tab=replay&round=${r.round}`}
            >
              R{r.round}
            </a>
          ))}
        </p>
      ) : null}
      <ul className="space-y-1">
        {s.actions.map((a) => (
          <li
            key={a.id}
            className="flex flex-wrap items-center gap-2 text-sm"
            data-review-action={a.status}
          >
            <span
              className={cn("text-foreground", a.status !== "open" && "line-through opacity-60")}
            >
              {a.text}
            </span>
            {canManage && a.status === "open" ? (
              <>
                <button
                  type="button"
                  className={cn(btn, "min-h-8 border-primary text-primary")}
                  onClick={() => set.mutate({ id: a.id, status: "done" })}
                >
                  {t("team.review.markDone")}
                </button>
                <button
                  type="button"
                  className={cn(btn, "min-h-8 border-border")}
                  onClick={() => set.mutate({ id: a.id, status: "replaced" })}
                >
                  {t("team.review.replace")}
                </button>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      {canManage && s.status === "open" ? (
        <div className="flex flex-wrap gap-2">
          <input
            className={cn(field, "flex-1")}
            value={text}
            maxLength={200}
            placeholder={t("team.review.actionPlaceholder")}
            aria-label={t("team.review.action")}
            onChange={(e) => setText(e.target.value)}
          />
          <button
            type="button"
            className={cn(btn, "border-primary text-primary")}
            disabled={open >= 2 || text.trim().length < 3 || add.isPending}
            onClick={() => add.mutate()}
          >
            {t("team.review.addAction")}
          </button>
          <button type="button" className={cn(btn, "border-border")} onClick={() => close.mutate()}>
            {t("team.review.close")}
          </button>
          {open >= 2 ? (
            <p className="w-full text-xs text-muted-foreground">{t("team.review.maxTwo")}</p>
          ) : null}
        </div>
      ) : null}
      <Err code={error} />
    </li>
  );
}

export function TeamReview({ teamId }: { teamId: string }) {
  const t = useT();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["team", "review", teamId],
    queryFn: () => getTeamReview({ data: { teamId } }),
  });
  const [question, setQuestion] = useState("");
  const [picked, setPicked] = useState<Array<{ match_id: string; round: number }>>([]);
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const create = useMutation({
    mutationFn: () => createReview({ data: { question, rounds: picked } }),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.error);
      setError(null);
      setQuestion("");
      setPicked([]);
      void qc.invalidateQueries({ queryKey: ["team", "review", teamId] });
    },
  });
  if (q.isLoading)
    return <div className="h-64 animate-pulse rounded-xl border border-border bg-card" />;
  if (!q.data?.ok) return <Err code={q.data && !q.data.ok ? q.data.error : "TEAM_UNKNOWN"} />;
  const d = q.data.data;
  const toggle = (e: { matchId: string; round: number }) =>
    setPicked((p) =>
      p.some((x) => x.match_id === e.matchId && x.round === e.round)
        ? p.filter((x) => !(x.match_id === e.matchId && x.round === e.round))
        : [...p, { match_id: e.matchId, round: e.round }].slice(0, 30),
    );
  return (
    <div className="space-y-6">
      <section className="space-y-3" data-review-findings>
        <h2 className="font-display text-lg font-bold text-foreground">
          {t("team.review.findings")}
        </h2>
        <p className="text-xs text-muted-foreground">
          {t("team.review.analyzed").replace("{n}", String(d.findings.analyzedRounds))}{" "}
          {t("team.review.ecoUnavailable")}
        </p>
        {d.findings.findings.length ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {d.findings.findings.map((f) => (
              <li
                key={f.kind}
                className={cn(
                  "rounded-xl border p-4",
                  f.type === "error" ? "border-destructive/50" : "border-primary/50",
                )}
                data-finding={f.kind}
              >
                <span className="text-xs uppercase tracking-wide text-muted-foreground">
                  {t(`team.review.type.${f.type}` as TranslationKey)}
                </span>
                <h3 className="font-semibold text-foreground">
                  {t(`team.finding.${f.kind}` as TranslationKey)}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {t("team.review.sample")
                    .replace("{n}", String(f.rounds.length))
                    .replace("{s}", String(f.sample))}
                </p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {f.rounds.slice(0, 12).map((e) => {
                    const on = picked.some((x) => x.match_id === e.matchId && x.round === e.round);
                    return (
                      <span
                        key={`${e.matchId}:${e.round}`}
                        className="inline-flex items-center gap-1"
                      >
                        <a
                          href={replayLink(e)}
                          className="rounded border border-border px-2 py-0.5 text-xs text-primary"
                        >
                          {(d.matchMaps[e.matchId] ?? "").replace(/^de_/, "")} R{e.round}
                        </a>
                        {d.canManage ? (
                          <button
                            type="button"
                            aria-pressed={on}
                            className={cn(
                              "rounded border px-1 text-xs",
                              on
                                ? "border-primary text-primary"
                                : "border-border text-muted-foreground",
                            )}
                            onClick={() => toggle(e)}
                          >
                            +
                          </button>
                        ) : null}
                      </span>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("team.review.noFindings")}</p>
        )}
      </section>

      {d.canManage ? (
        <section
          className="space-y-2 rounded-xl border border-border bg-card p-4"
          data-review-create
        >
          <h2 className="font-display text-lg font-bold text-foreground">
            {t("team.review.newSession")}
          </h2>
          <input
            className={field}
            value={question}
            maxLength={300}
            placeholder={t("team.review.questionPlaceholder")}
            aria-label={t("team.review.question")}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {t("team.review.roundsPicked").replace("{n}", String(picked.length))}
          </p>
          <button
            type="button"
            className={cn(btn, "border-primary bg-primary text-primary-foreground")}
            disabled={question.trim().length < 5 || create.isPending}
            onClick={() => create.mutate()}
          >
            {t("team.review.create")}
          </button>
          <Err code={error} />
        </section>
      ) : null}

      <section className="space-y-3" data-review-sessions>
        <h2 className="font-display text-lg font-bold text-foreground">
          {t("team.review.sessions")}
        </h2>
        {d.sessions.length ? (
          <ul className="space-y-2">
            {d.sessions.map((s) => (
              <Session key={s.id} s={s} canManage={d.canManage} teamId={teamId} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("team.review.noSessions")}</p>
        )}
      </section>
    </div>
  );
}

/** Open actions, shown on the team overview until done or replaced. */
export function OpenTeamActions({ teamId }: { teamId: string }) {
  const t = useT();
  const q = useQuery({
    queryKey: ["team", "actions", teamId],
    queryFn: () => listOpenTeamActions({ data: { teamId } }),
  });
  if (!q.data?.length) return null;
  return (
    <section className="rounded-xl border border-primary/40 bg-card p-4" data-open-actions>
      <h2 className="font-display text-base font-bold text-foreground">
        {t("team.review.openActions")}
      </h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-foreground">
        {q.data.map((a) => (
          <li key={a.id}>{a.text}</li>
        ))}
      </ul>
      <a href="/team/review" className="mt-2 inline-block text-sm font-semibold text-primary">
        {t("team.nav.review")}
      </a>
    </section>
  );
}
