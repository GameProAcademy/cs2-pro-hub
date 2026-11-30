/**
 * cs2.match-result.v1 — how a match result is shown. The origin is always explicit: a result
 * reconstructed from the rounds is labelled "reconstructed" (never "official"), an unverified end
 * or a conflict shows its own state instead of a win or a loss. Text + icon, never colour alone.
 */
import { GameIcon } from "@/components/common/GameIcon";
import { InfoTip } from "@/components/common/InfoTip";
import { ToneBadge, type BadgeTone } from "@/components/common/VisualBadges";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { fill } from "@/lib/format";
import type { ResultReason } from "@/lib/matchResult/matchResult";
import type { OverviewMatch } from "@/lib/playerOverview";
import { cn } from "@/lib/utils";

type M = Pick<OverviewMatch, "result" | "resultStatus" | "scorePlayer" | "scoreOpponent"> & {
  matchResult?: OverviewMatch["matchResult"];
};

const RESULT_TONE: Record<"win" | "loss" | "draw", BadgeTone> = {
  win: "brand",
  loss: "critical",
  draw: "context",
};

/** "Reconstructed" / "Official" origin chip. Compact screens show only the reconstructed one. */
export function ResultOriginTag({
  m,
  compact = false,
  className,
}: {
  m: M;
  compact?: boolean;
  className?: string;
}) {
  const t = useT();
  if (!m.result) return null;
  // Adjustment 2026-11-29: no visible "Reconstruído" seal. The origin stays in the data (this
  // hidden marker, OverviewMatch.resultStatus / matchResult.source) and is explained in words on
  // the match page (MatchResultPanel) — never presented as official.
  if (m.resultStatus === "DERIVED")
    return <span hidden data-result-origin="ROUND_DERIVED" className={className} />;
  if (compact || m.resultStatus !== "KNOWN") return null;
  const source = m.matchResult?.source === "DEMO_OFFICIAL" ? "demo" : "source";
  return (
    <span title={t(`mr.origin.official.${source}Tip`)} className={cn("inline-flex", className)}>
      <ToneBadge
        tone="neutral"
        icon="shield"
        data-result-origin={m.matchResult?.source ?? "OFFICIAL"}
      >
        {t("mr.origin.official")}
      </ToneBadge>
    </span>
  );
}

/** The state shown in place of a result: not verified, conflict, or not determined. */
export function ResultPendingTag({ m, className }: { m: M; className?: string }) {
  const t = useT();
  if (m.result) return null;
  if (m.resultStatus === "INCOMPLETE")
    return (
      <span title={t("mr.status.incompleteTip")} className={cn("inline-flex", className)}>
        <ToneBadge tone="attention" icon="clock" data-result-pending="INCOMPLETE">
          {t("mr.status.incomplete")}
        </ToneBadge>
      </span>
    );
  if (m.resultStatus === "CONFLICT")
    return (
      <span title={t("mr.status.conflictTip")} className={cn("inline-flex", className)}>
        <ToneBadge tone="critical" icon="alert" data-result-pending="CONFLICT">
          {t("mr.status.conflict")}
        </ToneBadge>
      </span>
    );
  return null;
}

/** Result badge + origin (used in lists). Nothing when no result and no special state. */
export function ResultWithOrigin({ m, compact = true }: { m: M; compact?: boolean }) {
  const t = useT();
  if (!m.result) return <ResultPendingTag m={m} />;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <ToneBadge tone={RESULT_TONE[m.result]} data-result={m.result}>
        {t(`matches.result.${m.result}` as TranslationKey)}
      </ToneBadge>
      <ResultOriginTag m={m} compact={compact} />
    </span>
  );
}

const REASONS: Partial<Record<ResultReason, TranslationKey>> = {
  no_rounds: "mr.reason.no_rounds",
  player_not_in_rounds: "mr.reason.player_not_in_rounds",
  player_in_both_teams: "mr.reason.player_in_both_teams",
  roster_inconsistent: "mr.reason.roster_inconsistent",
  end_not_verified: "mr.reason.end_not_verified",
  integrity_not_eligible: "mr.reason.integrity_not_eligible",
  round_count_mismatch: "mr.reason.round_count_mismatch",
  unresolved_rounds_could_change_result: "mr.reason.unresolved_rounds_could_change_result",
  partial_score: "mr.reason.partial_score",
  legacy_winner_records: "mr.reason.legacy_winner_records",
  surrender_winner_unknown: "mr.reason.surrender_winner_unknown",
  surrender_reason_contradicts_winner: "mr.reason.surrender_reason_contradicts_winner",
  official_differs_from_rounds: "mr.reason.official_differs_from_rounds",
};

/** Match room — the full decision: score, origin, rounds counted, end, reasons, method. */
export function MatchResultPanel({ m }: { m: OverviewMatch }) {
  const t = useT();
  const { intlTag } = useI18n();
  const r = m.matchResult ?? null;
  if (!r) return null;
  const n = (v: number) => new Intl.NumberFormat(intlTag).format(v);
  const headline = m.result
    ? t(`matches.result.${m.result}` as TranslationKey)
    : m.resultStatus === "INCOMPLETE"
      ? t("mr.status.incomplete")
      : m.resultStatus === "CONFLICT"
        ? t("mr.status.conflict")
        : t("room.result.unresolved");
  const tone =
    m.result === "win"
      ? "text-primary"
      : m.result === "loss"
        ? "text-destructive"
        : "text-foreground";
  const origin =
    m.resultStatus === "DERIVED"
      ? t("mr.origin.derivedTip")
      : m.resultStatus === "KNOWN"
        ? t(
            r.source === "DEMO_OFFICIAL"
              ? "mr.origin.official.demoTip"
              : "mr.origin.official.sourceTip",
          )
        : null;
  const end =
    r.endReason === "SURRENDER"
      ? t("mr.end.surrender")
      : r.endReason === "NORMAL"
        ? t("mr.end.normal")
        : t("mr.end.unverified");
  const reasons = r.reasons.flatMap((x) => (REASONS[x] ? [t(REASONS[x] as TranslationKey)] : []));
  return (
    <section
      aria-labelledby="mr-title"
      className="surface-panel vgl-grid relative isolate overflow-hidden rounded-xl border border-border p-4 sm:p-5"
      data-match-result={r.status}
      data-result-source={r.source}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="mr-title"
          className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-primary"
        >
          <GameIcon name="trend" className="size-4" />
          {t("mr.title")}
        </h2>
        <InfoTip label={t("mr.method.label")} title={t("mr.method.title")} id="mr-method">
          <p>{t("mr.method.body1")}</p>
          <p className="mt-2">{t("mr.method.body2")}</p>
          <p className="mt-2">{t("mr.method.body3")}</p>
        </InfoTip>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="min-w-0">
          <p
            className={cn("font-display text-2xl font-semibold uppercase sm:text-3xl", tone)}
            data-mr-headline
          >
            {headline}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <ResultOriginTag m={m} />
            <ResultPendingTag m={m} />
            {r.endReason === "SURRENDER" && m.result ? (
              <ToneBadge tone="attention" icon="alert" data-mr-surrender>
                {t("mr.end.surrender")}
              </ToneBadge>
            ) : null}
            {r.overtimeRounds ? (
              <ToneBadge tone="context" icon="clock" data-mr-overtime>
                {fill(t("mr.overtime"), { n: r.overtimeRounds })}
              </ToneBadge>
            ) : null}
          </div>
        </div>
        {m.scorePlayer !== null && m.scoreOpponent !== null ? (
          <div
            className="ml-auto grid grid-cols-[auto_auto_auto] items-end gap-x-3 text-center"
            data-mr-score
          >
            <span className="text-[0.7rem] uppercase tracking-wider text-muted-foreground">
              {t("mr.team")}
            </span>
            <span />
            <span className="text-[0.7rem] uppercase tracking-wider text-muted-foreground">
              {t("mr.opponent")}
            </span>
            <span className={cn("font-mono text-4xl font-semibold tabular-nums", tone)}>
              {n(m.scorePlayer)}
            </span>
            <span className="font-mono text-2xl text-muted-foreground">:</span>
            <span className="font-mono text-4xl font-semibold tabular-nums text-foreground">
              {n(m.scoreOpponent)}
            </span>
          </div>
        ) : null}
      </div>

      {origin ? (
        <p className="mt-3 text-sm text-muted-foreground" data-mr-origin>
          {origin}
        </p>
      ) : null}
      {r.scoreExact === false && m.scorePlayer !== null ? (
        <p className="mt-1 text-xs text-muted-foreground">{t("mr.partialScore")}</p>
      ) : null}

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
        {r.tally ? (
          <>
            <div>
              <dt className="text-xs text-muted-foreground">{t("mr.fact.rounds")}</dt>
              <dd className="font-mono" data-mr-rounds>
                {n(r.tally.total)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t("mr.fact.played")}</dt>
              <dd className="font-mono" data-mr-played>
                {n(r.tally.won)} : {n(r.tally.lost)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t("mr.fact.unresolved")}</dt>
              <dd className="font-mono" data-mr-unresolved>
                {n(r.tally.unresolved)}
              </dd>
            </div>
          </>
        ) : null}
        <div>
          <dt className="text-xs text-muted-foreground">{t("mr.fact.end")}</dt>
          <dd data-mr-end>{end}</dd>
        </div>
        {m.result ? (
          <div>
            <dt className="text-xs text-muted-foreground">{t("mr.fact.confidence")}</dt>
            <dd data-mr-confidence>{t(`mr.confidence.${r.confidence}` as TranslationKey)}</dd>
          </div>
        ) : null}
      </dl>
      {r.status === "CONFLICT" && r.derived && r.derived.teamScore !== null ? (
        <p className="mt-3 text-xs text-muted-foreground" data-mr-conflict>
          {fill(t("mr.conflictDetail"), {
            derived: `${r.derived.teamScore}:${r.derived.opponentScore}`,
          })}
        </p>
      ) : null}
      {reasons.length ? (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted-foreground" data-mr-reasons>
          {reasons.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
