/**
 * CS2 PRO TIMES — attach a board to one of the team's own matches (and optionally a round).
 * Everyone in the team sees the link; only `edit_board` members change it. The server checks
 * team, map and round (`link_team_board`) and broadcasts a `meta` event on the board channel,
 * so other open editors refresh at once; the 20 s refetch covers clients in polling mode.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useI18n, useT, type TranslationKey } from "@/i18n";
import type { TeamErrorCode } from "@/lib/team/teamCore";
import {
  getBoardLink,
  linkBoardToMatch,
  listLinkableMatches,
} from "@/lib/team/teamBoards.functions";

const boardLinkKey = (boardId: string) => ["team", "board-link", boardId] as const;

export function BoardMatchLink({ boardId, canEdit }: { boardId: string; canEdit: boolean }) {
  const t = useT();
  const { locale } = useI18n();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [matchId, setMatchId] = useState("");
  const [round, setRound] = useState("");
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const link = useQuery({
    queryKey: boardLinkKey(boardId),
    queryFn: () => getBoardLink({ data: { boardId } }),
    refetchInterval: 20_000,
  });
  const options = useQuery({
    queryKey: ["team", "board-linkable", boardId],
    queryFn: () => listLinkableMatches({ data: { boardId } }),
    enabled: editing,
  });
  const save = useMutation({
    mutationFn: (v: { matchId: string | null; round: number | null }) =>
      linkBoardToMatch({ data: { boardId, ...v } }),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.error);
      setError(null);
      setEditing(false);
      void qc.invalidateQueries({ queryKey: boardLinkKey(boardId) });
    },
  });
  const fmt = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat(locale, { dateStyle: "short" }).format(new Date(iso)) : "—";
  const current = link.data?.ok ? link.data.data : null;
  const list = options.data?.ok ? options.data.data : [];
  const chosen = list.find((m) => m.matchId === matchId);
  const roundNum = round.trim() ? Number(round) : null;
  const roundOk =
    roundNum === null ||
    (Number.isInteger(roundNum) && roundNum >= 1 && (!chosen || roundNum <= chosen.rounds));

  return (
    <div
      className="space-y-2 rounded-lg border border-border bg-card/60 p-3 text-sm"
      data-board-link
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground">{t("team.lab.link.label")}</span>
        {current ? (
          <span className="font-medium text-foreground" data-board-link-current>
            {(current.map ?? "—").replace(/^de_/, "")} · {fmt(current.playedAt)}
            {current.round ? ` · ${t("team.lab.link.round")} ${current.round}` : ""}
          </span>
        ) : (
          <span className="text-muted-foreground" data-board-link-current="none">
            {t("team.lab.link.none")}
          </span>
        )}
        {canEdit && !editing ? (
          <button
            type="button"
            className="ml-auto min-h-9 rounded-md border border-border px-3 font-semibold text-foreground hover:border-primary"
            onClick={() => {
              setMatchId(current?.matchId ?? "");
              setRound(current?.round ? String(current.round) : "");
              setEditing(true);
            }}
            data-board-link-edit
          >
            {current ? t("team.lab.link.change") : t("team.lab.link.add")}
          </button>
        ) : null}
        {canEdit && current && !editing ? (
          <button
            type="button"
            className="min-h-9 rounded-md border border-border px-3 text-muted-foreground hover:border-destructive"
            disabled={save.isPending}
            onClick={() => save.mutate({ matchId: null, round: null })}
            data-board-link-remove
          >
            {t("team.lab.link.remove")}
          </button>
        ) : null}
      </div>
      {editing ? (
        <div className="flex flex-wrap items-end gap-2">
          {options.isLoading ? (
            <span className="text-muted-foreground">…</span>
          ) : list.length ? (
            <>
              <label className="flex min-w-52 flex-1 flex-col gap-1">
                <span className="text-xs text-muted-foreground">{t("team.lab.link.match")}</span>
                <select
                  className="min-h-10 rounded-md border border-border bg-background px-2"
                  value={matchId}
                  onChange={(e) => setMatchId(e.target.value)}
                  data-board-link-select
                >
                  <option value="">—</option>
                  {list.map((m) => (
                    <option key={m.matchId} value={m.matchId}>
                      {(m.map ?? "—").replace(/^de_/, "")} · {fmt(m.playedAt)} · {m.rounds}{" "}
                      {t("team.lab.link.rounds")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex w-28 flex-col gap-1">
                <span className="text-xs text-muted-foreground">
                  {t("team.lab.link.roundOptional")}
                </span>
                <input
                  type="number"
                  min={1}
                  max={chosen?.rounds || 60}
                  inputMode="numeric"
                  className="min-h-10 rounded-md border border-border bg-background px-2"
                  value={round}
                  onChange={(e) => setRound(e.target.value)}
                  aria-invalid={!roundOk}
                  data-board-link-round
                />
              </label>
              <button
                type="button"
                className="min-h-10 rounded-md bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-50"
                disabled={!matchId || !roundOk || save.isPending}
                onClick={() => save.mutate({ matchId, round: roundNum })}
                data-board-link-save
              >
                {t("team.lab.link.save")}
              </button>
            </>
          ) : (
            <span className="text-muted-foreground" data-board-link-empty>
              {t("team.lab.link.noMatches")}
            </span>
          )}
          <button
            type="button"
            className="min-h-10 rounded-md border border-border px-3"
            onClick={() => {
              setEditing(false);
              setError(null);
            }}
          >
            {t("team.lab.link.cancel")}
          </button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive">
          {t(`team.err.${error}` as TranslationKey)}
        </p>
      ) : null}
    </div>
  );
}
