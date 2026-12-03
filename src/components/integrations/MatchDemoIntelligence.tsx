/**
 * FACEIT MATCH INTELLIGENCE — Match Room card.
 *
 *  - FACEIT-only match where a demo would add measured data → "Complete this match's data" with
 *    the list of what the demo adds and "Send this match's demo" (EXISTING upload pipeline);
 *  - a demo in flight → real progress (upload %, then the job state);
 *  - a refused demo → the reason and a new attempt;
 *  - a match already complete, or nothing a demo can add → no invite;
 *  - FACEIT + validated demo → sources and the field-level result (which value won and why).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileUp, GitMerge, Loader2, TriangleAlert } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useI18n, type TranslationKey } from "@/i18n";
import { fill, formatNumber, NOT_AVAILABLE_MARK } from "@/lib/format";
import {
  getMatchIntelligence,
  linkMatchDemoJob,
  requestMatchDemo,
  type MatchIntelligenceView,
} from "@/lib/matchIntelligence.functions";
import { submitDemo, sha256Hex, DemoUploadError } from "@/lib/pipeline/client";

const FIELD_LABEL: Record<string, TranslationKey> = {
  kills: "msi.field.kills",
  deaths: "msi.field.deaths",
  assists: "msi.field.assists",
  adr: "msi.field.adr",
  kast: "msi.field.kast",
  hs_percent: "msi.field.hs_percent",
  multi_kills: "msi.field.multi_kills",
  rounds_played: "msi.field.rounds_played",
  first_kills: "msi.field.first_kills",
  first_deaths: "msi.field.first_deaths",
  trade_kills: "msi.field.trade_kills",
  clutch_wins: "msi.field.clutch_wins",
  flash_assists: "msi.field.flash_assists",
  utility_damage: "msi.field.utility_damage",
  grenade_damage: "msi.field.grenade_damage",
  damage_taken: "msi.field.damage_taken",
  round_timeline: "msi.field.round_timeline",
  round_events: "msi.field.round_events",
};

type Phase =
  | { kind: "idle" }
  | { kind: "hashing" }
  | { kind: "uploading"; percent: number }
  | { kind: "error"; code: string };

export function MatchDemoIntelligence({ matchId }: { matchId: string }) {
  const { t, intlTag } = useI18n();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const q = useQuery<MatchIntelligenceView>({
    queryKey: ["match-intelligence", matchId],
    queryFn: () => getMatchIntelligence({ data: { matchId } }),
    refetchInterval: (query) => {
      const s = query.state.data?.request?.state;
      return s === "requested" || s === "queued" || s === "processing" ? 5000 : false;
    },
  });

  const send = useMutation({
    mutationFn: async (file: File) => {
      setPhase({ kind: "hashing" });
      const sha = await sha256Hex(file);
      const reg = await requestMatchDemo({ data: { matchId, demoSha256: sha } });
      if (!reg.ok) throw new DemoUploadError("PROCESSING_ERROR", reg.reason);
      setPhase({ kind: "uploading", percent: 0 });
      const r = await submitDemo(file, {
        onProgress: (p) => {
          if (p.state === "uploading") setPhase({ kind: "uploading", percent: p.percent });
        },
      });
      await linkMatchDemoJob({
        data: {
          demoSha256: sha,
          jobId: r.jobId,
          duplicate: r.duplicate && r.duplicateStatus === "processed",
        },
      });
    },
    onSuccess: () => setPhase({ kind: "idle" }),
    onError: (e) =>
      setPhase({
        kind: "error",
        code: e instanceof DemoUploadError ? (e.detail ?? e.code) : "UPLOAD_FAILED",
      }),
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: ["match-intelligence", matchId] }),
  });

  const v = q.data;
  if (!v || v.state !== "OK" || !v.hasFaceit) return null;
  const cov = v.coverage;
  const req = v.request;
  const busy = send.isPending || phase.kind === "hashing" || phase.kind === "uploading";
  const inFlight =
    req && (req.state === "requested" || req.state === "queued" || req.state === "processing");

  const picker = (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".dem"
        className="sr-only"
        aria-hidden
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) send.mutate(f);
        }}
      />
      <Button
        size="lg"
        className="min-h-11"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        data-msi-send
      >
        {busy ? (
          <Loader2 className="size-4 animate-spin" aria-hidden />
        ) : (
          <FileUp className="size-4" aria-hidden />
        )}
        {t("msi.send")}
      </Button>
    </>
  );

  return (
    <section
      className="surface-panel vgl-grid relative isolate overflow-hidden rounded-xl border border-border p-4 sm:p-5"
      data-match-intelligence={cov?.case ?? (v.hasDemo ? "demo_processed" : "none")}
    >
      <span aria-hidden className="absolute left-0 top-0 h-0.5 w-14 bg-context" />
      <p className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-context">
        <GitMerge className="size-4" aria-hidden /> {t("msi.eyebrow")}
      </p>
      <ul className="mt-2 flex flex-wrap gap-2" aria-label={t("msi.sources")}>
        {v.sources.map((s) => (
          <li
            key={s.source}
            className="rounded-md border border-border bg-background/40 px-2 py-0.5 font-mono text-xs uppercase tracking-wider text-muted-foreground"
            data-msi-source={s.source}
          >
            {t(
              `msi.source.${s.source === "faceit" ? "faceit" : s.source === "demo" ? "demo" : "other"}` as TranslationKey,
            )}
          </li>
        ))}
      </ul>

      {phase.kind === "hashing" || phase.kind === "uploading" ? (
        <p
          className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"
          role="status"
          data-msi-progress
        >
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {phase.kind === "hashing"
            ? t("msi.progress.hashing")
            : fill(t("msi.progress.uploading"), { percent: String(phase.percent) })}
        </p>
      ) : inFlight ? (
        <p
          className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"
          role="status"
          data-msi-request={req.state}
        >
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {t(`msi.request.${req.state}` as TranslationKey)}
        </p>
      ) : null}

      {phase.kind === "error" ? (
        <p
          className="mt-3 flex items-start gap-2 text-sm text-destructive"
          role="alert"
          data-msi-error={phase.code}
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {fill(t("msi.error.upload"), { code: phase.code })}
        </p>
      ) : null}

      {cov && cov.invite && !inFlight && !busy ? (
        <div className="mt-3 space-y-3" data-msi-invite>
          <h3 className="font-display text-base font-semibold text-foreground">
            {cov.case === "demo_failed" ? t("msi.retry.title") : t("msi.invite.title")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {cov.case === "demo_failed" && req
              ? t(`msi.decision.${decisionKey(req.state, req.decision)}` as TranslationKey)
              : t("msi.invite.text")}
          </p>
          <p className="text-xs text-muted-foreground">
            {fill(t("msi.invite.gains"), {
              list: cov.gains
                .map((g) => (FIELD_LABEL[g] ? t(FIELD_LABEL[g]) : null))
                .filter(Boolean)
                .slice(0, 6)
                .join(" · "),
            })}
          </p>
          <div className="flex flex-wrap gap-2">{picker}</div>
          <p className="text-xs text-muted-foreground">{t("msi.invite.safety")}</p>
        </div>
      ) : null}

      {v.hasDemo && req?.state === "attached" ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-foreground" data-msi-attached>
          <CheckCircle2 className="size-4 text-primary" aria-hidden /> {t("msi.attached")}
        </p>
      ) : null}

      {v.consolidation ? (
        <div className="mt-4 overflow-x-auto" data-msi-consolidation>
          <p className="mb-2 text-sm text-muted-foreground">{t("msi.consolidation.text")}</p>
          <table className="w-full min-w-[28rem] text-sm">
            <thead>
              <tr className="text-left font-mono text-xs uppercase tracking-wider text-muted-foreground">
                <th className="py-1 pr-3 font-medium">{t("msi.col.field")}</th>
                <th className="py-1 pr-3 font-medium">FACEIT</th>
                <th className="py-1 pr-3 font-medium">{t("msi.source.demo")}</th>
                <th className="py-1 font-medium">{t("msi.col.final")}</th>
              </tr>
            </thead>
            <tbody>
              {v.consolidation
                .filter(
                  (f) =>
                    FIELD_LABEL[f.key] &&
                    (f.faceit.state === "MEASURED" || f.demo.state === "MEASURED"),
                )
                .map((f) => (
                  <tr
                    key={f.key}
                    className="border-t border-border"
                    data-msi-field={f.key}
                    data-msi-winner={f.winner ?? "none"}
                    data-msi-divergent={f.divergent ? "1" : "0"}
                  >
                    <td className="py-1.5 pr-3">{t(FIELD_LABEL[f.key]!)}</td>
                    <td className="py-1.5 pr-3 tabular-nums text-muted-foreground">
                      {show(f.faceit.value, intlTag)}
                    </td>
                    <td className="py-1.5 pr-3 tabular-nums text-muted-foreground">
                      {show(f.demo.value, intlTag)}
                    </td>
                    <td className="py-1.5 tabular-nums font-semibold text-foreground">
                      {show(f.final, intlTag)}
                      {f.divergent ? (
                        <span className="ml-2 text-xs font-normal text-warning">
                          {t("msi.divergent")}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

function show(v: unknown, intlTag: string): string {
  if (typeof v === "number") return formatNumber(v, intlTag, Number.isInteger(v) ? 0 : 1);
  if (typeof v === "string" && v) return v;
  return NOT_AVAILABLE_MARK;
}

function decisionKey(state: string, decision: string | null): string {
  if (state === "duplicate") return "DUPLICATE_DEMO";
  if (state === "failed") return "FAILED";
  const known = [
    "REJECT_MAP",
    "REJECT_TIME",
    "REJECT_PLAYER_ABSENT",
    "REJECT_SCORE",
    "REJECT_ROSTER",
    "UNVERIFIABLE",
  ];
  return decision && known.includes(decision) ? decision : "UNVERIFIABLE";
}
