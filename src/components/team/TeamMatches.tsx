/**
 * CS2 PRO TIMES — team matches (T9). A match counts for the team when at least 3 members with a
 * linked SteamID played on the same side while in the team (G5). Members can re-run detection
 * over their existing matches. Only whitelisted data is shown (map, date, score, nicknames).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useI18n, useT, type TranslationKey } from "@/i18n";
import type { TeamErrorCode } from "@/lib/team/teamCore";
import { detectTeamMatches, listTeamMatches } from "@/lib/team/teamMatches.functions";
import { cn } from "@/lib/utils";

const btn = "min-h-10 rounded-md border px-4 text-sm font-semibold disabled:opacity-50";

export function TeamMatches({ teamId }: { teamId: string }) {
  const t = useT();
  const { intlTag } = useI18n();
  const qc = useQueryClient();
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const [found, setFound] = useState<number | null>(null);
  const q = useQuery({
    queryKey: ["team", "matches", teamId],
    queryFn: () => listTeamMatches({ data: { teamId } }),
  });
  const detect = useMutation({
    mutationFn: () => detectTeamMatches({ data: { teamId } }),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.error);
      setError(null);
      setFound(r.data.found);
      void qc.invalidateQueries({ queryKey: ["team", "matches", teamId] });
    },
  });
  const rows = q.data?.ok ? q.data.data : [];
  return (
    <div className="space-y-4" data-team-matches>
      {/* UX mobile 1.0: text on top at full width, button below (full width) on phones; side by
          side from `sm` up. The old `flex-wrap` + `flex-1` (basis 0) squeezed the text into a
          narrow column next to the button instead of wrapping. */}
      <div
        className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center"
        data-team-matches-rule
      >
        <p className="text-sm text-muted-foreground sm:min-w-0 sm:flex-1">
          {t("team.matches.rule")}
        </p>
        <button
          type="button"
          className={cn(btn, "w-full shrink-0 border-primary text-primary sm:w-auto")}
          onClick={() => detect.mutate()}
          disabled={detect.isPending}
          data-detect-matches
        >
          {t("team.matches.detect")}
        </button>
      </div>
      {found !== null ? (
        <p className="text-sm text-primary" role="status">
          {t("team.matches.found").replace("{n}", String(found))}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t(`team.err.${error}` as TranslationKey)}
        </p>
      ) : null}
      {q.isLoading ? (
        <div className="h-40 animate-pulse rounded-xl border border-border bg-card" />
      ) : rows.length ? (
        <ul className="space-y-2" data-team-match-list>
          {rows.map((m) => {
            const win =
              m.roundsWon !== null && m.roundsLost !== null ? m.roundsWon > m.roundsLost : null;
            return (
              <li
                key={m.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4"
              >
                <span className="font-display text-base font-bold uppercase text-foreground">
                  {(m.map ?? "—").replace(/^de_/, "")}
                </span>
                <span className="text-sm text-muted-foreground">
                  {m.playedAt ? new Date(m.playedAt).toLocaleString(intlTag) : "—"}
                </span>
                <span
                  className={cn(
                    "rounded-md border px-2 py-0.5 text-sm font-bold",
                    win === true && "border-primary text-primary",
                    win === false && "border-destructive text-destructive",
                    win === null && "border-border text-muted-foreground",
                  )}
                >
                  {m.roundsWon !== null
                    ? `${m.roundsWon}–${m.roundsLost}`
                    : t("team.matches.noScore")}
                </span>
                <span className="text-xs uppercase tracking-wide text-muted-foreground">
                  {m.fullLineup
                    ? t("team.matches.full")
                    : t("team.matches.partial").replace("{n}", String(m.recognized))}
                </span>
                <span className="w-full text-sm text-foreground">{m.players.join(" · ")}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <div
          className="rounded-xl border border-border bg-card p-6 text-center"
          data-team-matches-empty
        >
          <h2 className="font-display text-lg font-bold text-foreground">
            {t("team.matches.empty")}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">{t("team.matches.emptyBody")}</p>
        </div>
      )}
    </div>
  );
}
