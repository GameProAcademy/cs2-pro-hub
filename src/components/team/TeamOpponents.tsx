/**
 * CS2 PRO TIMES — opponents (T14). Name/TAG/notes, link matches the team already has, and the
 * observed report with the sample stated (no external sources).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useI18n, useT, type TranslationKey } from "@/i18n";
import type { TeamErrorCode } from "@/lib/team/teamCore";
import {
  deleteOpponent,
  getOpponentReport,
  linkOpponentMatch,
  listOpponents,
  saveOpponent,
  type OpponentRow,
  type TeamMatchOption,
} from "@/lib/team/teamOpponents.functions";
import { cn } from "@/lib/utils";

const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";
const btn =
  "inline-flex min-h-10 items-center justify-center rounded-md border px-3 text-sm font-semibold disabled:opacity-50";
const pct = (w: number, n: number) => (n ? `${Math.round((w / n) * 100)}% (${w}/${n})` : "—");

function Report({ id }: { id: string }) {
  const t = useT();
  const q = useQuery({
    queryKey: ["team", "opp-report", id],
    queryFn: () => getOpponentReport({ data: { opponentId: id } }),
  });
  if (!q.data?.ok) return null;
  const r = q.data.data;
  if (!r.matches) return <p className="text-sm text-muted-foreground">{t("team.opp.noMatches")}</p>;
  return (
    <div className="space-y-2 text-sm" data-opponent-report>
      <p className={cn("text-xs", r.smallSample ? "text-destructive" : "text-muted-foreground")}>
        {r.smallSample
          ? t("team.opp.smallSample")
          : t("team.opp.observed").replace("{n}", String(r.matches))}
      </p>
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
        <dt className="text-muted-foreground">{t("team.opp.maps")}</dt>
        <dd className="text-foreground">
          {r.maps.map((m) => `${m.map} (${m.matches})`).join(", ")}
        </dd>
        <dt className="text-muted-foreground">{t("team.opp.ct")}</dt>
        <dd className="text-foreground">{pct(r.sides.ct.won, r.sides.ct.played)}</dd>
        <dt className="text-muted-foreground">{t("team.opp.t")}</dt>
        <dd className="text-foreground">{pct(r.sides.t.won, r.sides.t.played)}</dd>
        <dt className="text-muted-foreground">{t("team.opp.pistol")}</dt>
        <dd className="text-foreground">{pct(r.pistol.won, r.pistol.played)}</dd>
        <dt className="text-muted-foreground">{t("team.opp.entries")}</dt>
        <dd className="text-foreground">{pct(r.entries.won, r.entries.duels)}</dd>
        <dt className="text-muted-foreground">{t("team.opp.retakes")}</dt>
        <dd className="text-foreground">{pct(r.retakes.won, r.retakes.played)}</dd>
        <dt className="text-muted-foreground">{t("team.opp.utility")}</dt>
        <dd className="text-foreground">
          {(["smoke", "flash", "he", "incendiary"] as const)
            .map((k) => `${k} ${r.utilityPerRound[k] ?? "—"}`)
            .join(" · ")}
        </dd>
      </dl>
      <p className="text-xs text-muted-foreground">{t("team.opp.unavailable")}</p>
    </div>
  );
}

function OpponentCard({
  o,
  matches,
  staff,
  teamId,
}: {
  o: OpponentRow;
  matches: TeamMatchOption[];
  staff: boolean;
  teamId: string;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["team", "opponents", teamId] });
    void qc.invalidateQueries({ queryKey: ["team", "opp-report", o.id] });
  };
  const link = useMutation({
    mutationFn: (v: { m: string; on: boolean }) =>
      linkOpponentMatch({ data: { opponentId: o.id, matchId: v.m, on: v.on } }),
    onSuccess: refresh,
  });
  const del = useMutation({
    mutationFn: () => deleteOpponent({ data: { id: o.id } }),
    onSuccess: refresh,
  });
  return (
    <li className="space-y-3 rounded-xl border border-border bg-card p-4" data-opponent>
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="font-display text-base font-bold text-foreground">
          {o.name}
          {o.tag ? <span className="ml-1 text-muted-foreground">[{o.tag}]</span> : null}
        </h3>
        <span className="text-xs text-muted-foreground">
          {t("team.opp.linked").replace("{n}", String(o.matchIds.length))}
        </span>
        <button
          type="button"
          className={cn(btn, "ml-auto min-h-8 border-border")}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? t("team.opp.hide") : t("team.opp.open")}
        </button>
      </div>
      {o.notes ? <p className="whitespace-pre-line text-sm text-foreground">{o.notes}</p> : null}
      {open ? (
        <>
          <Report id={o.id} />
          {staff ? (
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase text-muted-foreground">
                {t("team.opp.linkMatches")}
              </p>
              {matches.length ? (
                <ul className="max-h-48 space-y-1 overflow-auto">
                  {matches.map((m) => {
                    const on = o.matchIds.includes(m.matchId);
                    return (
                      <li key={m.matchId}>
                        <label className="flex items-center gap-2 text-sm text-foreground">
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() => link.mutate({ m: m.matchId, on: !on })}
                          />
                          {(m.map ?? "—").replace(/^de_/, "")} ·{" "}
                          {m.playedAt ? new Date(m.playedAt).toLocaleDateString(intlTag) : "—"}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">{t("team.opp.noTeamMatches")}</p>
              )}
              <button
                type="button"
                className={cn(btn, "min-h-8 border-destructive text-destructive")}
                onClick={() => del.mutate()}
              >
                {t("team.opp.delete")}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </li>
  );
}

export function TeamOpponents({ teamId }: { teamId: string }) {
  const t = useT();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["team", "opponents", teamId],
    queryFn: () => listOpponents({ data: { teamId } }),
  });
  const [name, setName] = useState("");
  const [tag, setTag] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const save = useMutation({
    mutationFn: () => saveOpponent({ data: { id: null, name, tag: tag || null, notes } }),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.error);
      setError(null);
      setName("");
      setTag("");
      setNotes("");
      void qc.invalidateQueries({ queryKey: ["team", "opponents", teamId] });
    },
  });
  const d = q.data;
  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground">{t("team.opp.sourceRule")}</p>
      {d?.staff ? (
        <form
          className="grid gap-2 rounded-xl border border-border bg-card p-4 sm:grid-cols-4"
          onSubmit={(e) => (e.preventDefault(), save.mutate())}
          data-opponent-create
        >
          <input
            className={cn(field, "sm:col-span-2")}
            value={name}
            maxLength={40}
            placeholder={t("team.opp.name")}
            aria-label={t("team.opp.name")}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            className={field}
            value={tag}
            maxLength={6}
            placeholder="TAG"
            aria-label="TAG"
            onChange={(e) => setTag(e.target.value.replace(/[^A-Za-z0-9]/g, ""))}
          />
          <button
            type="submit"
            className={cn(btn, "border-primary bg-primary text-primary-foreground")}
            disabled={name.trim().length < 2 || save.isPending}
          >
            {t("team.opp.add")}
          </button>
          <textarea
            className={cn(field, "h-20 py-2 sm:col-span-4")}
            value={notes}
            maxLength={2000}
            placeholder={t("team.opp.notes")}
            aria-label={t("team.opp.notes")}
            onChange={(e) => setNotes(e.target.value)}
          />
          {error ? (
            <p role="alert" className="text-sm text-destructive sm:col-span-4">
              {t(`team.err.${error}` as TranslationKey)}
            </p>
          ) : null}
        </form>
      ) : null}
      {d?.opponents.length ? (
        <ul className="space-y-2" data-opponent-list>
          {d.opponents.map((o) => (
            <OpponentCard key={o.id} o={o} matches={d.matches} staff={d.staff} teamId={teamId} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t("team.opp.empty")}</p>
      )}
    </div>
  );
}
