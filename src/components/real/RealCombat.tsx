/**
 * PM3 / 4.2.5 — duels & aim page (module C). Renders `cs2.duels.v1` and nothing else. Every metric
 * shows what it measures, value, sample (N) and status in words; NOT_MEASURED and
 * INSUFFICIENT_SAMPLE never show a number; each duel links to the 2D replay on its first tick.
 */
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { CircleDashed, Info, UserX } from "lucide-react";
import { useState, type ReactNode } from "react";

import { LimitsDisclosure } from "@/components/common/LimitsDisclosure";
import { ChartCard } from "@/components/common/ChartCard";
import { GameIcon, type GameIconName } from "@/components/common/GameIcon";
import { WeaponLabel, weaponClassIcon } from "@/components/common/GameVisuals";
import { SaveMomentButton } from "@/components/moments/SaveMoment";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/States";
import { MatchSelectSlot, MaybePageHeader, MaybeShell } from "@/components/real/MatchScope";
import { MiniReplay } from "@/components/real/RealReplay";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { mapDisplayName } from "@/lib/cs2/maps";
import { getMatchCombat, type CombatResponse } from "@/lib/combat.functions";
import { DUEL_GAP_SECONDS, BURST_GAP_SECONDS, type Duel } from "@/lib/combat/duels";
import { NOT_AVAILABLE_MARK, fill, formatDate, formatNumber } from "@/lib/format";
import type { MetricEnvelope } from "@/lib/metrics/metricContract";
import { DataStateText } from "@/components/common/DataState";
import { cn } from "@/lib/utils";

export interface CombatSearch {
  matchId?: string | undefined;
}
export const combatQueryKey = (s: CombatSearch) => ["player", "combat", s] as const;

const VALUED = new Set(["OBSERVED", "DERIVED", "INFERRED", "PARTIAL"]);
/** Sample units emitted by cs2.duels.v1, translated for display (the envelope keeps the English). */
const UNIT_KEYS: Record<string, TranslationKey> = {
  "resolved duels": "combat.unit.resolvedDuels",
  "opening duels": "combat.unit.openingDuels",
  "kills with a headshot flag": "combat.unit.kills",
  "kills + deaths in the band": "combat.unit.killsDeaths",
  shots: "combat.unit.shots",
  bursts: "combat.unit.bursts",
  "bullet hits with a hit group": "combat.unit.hits",
};

export function RealCombatPage({
  search,
  onSearch,
}: {
  search: CombatSearch;
  onSearch: (next: CombatSearch) => void;
}) {
  const t = useT();
  const clean = search.matchId ? { matchId: search.matchId } : {};
  const query = useQuery({
    queryKey: combatQueryKey(clean),
    queryFn: () => getMatchCombat({ data: clean }),
  });
  return (
    <MaybeShell>
      <div className="space-y-6">
        <MaybePageHeader
          eyebrow={t("combat.eyebrow")}
          title={t("combat.title")}
          description={t("combat.description")}
        />
        {query.isPending ? (
          <LoadingState />
        ) : query.isError || !query.data ? (
          <ErrorState
            title={t("real.error.title")}
            description={t("real.error.description")}
            onRetry={() => void query.refetch()}
          />
        ) : (
          <CombatBody r={query.data} onSearch={onSearch} />
        )}
      </div>
    </MaybeShell>
  );
}

/** Ratio envelope as a percentage; anything without a value is a state, never 0. */
export function MetricTile({
  m,
  label,
  icon,
}: {
  m: MetricEnvelope;
  label: string;
  /** VGLX: decorative icon beside the label. */
  icon?: GameIconName | undefined;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  const valued = VALUED.has(m.status) && m.value !== null;
  return (
    <div
      className="surface-panel relative overflow-hidden rounded-lg border border-border p-4"
      data-metric={m.metric_key}
      data-metric-status={m.status}
      data-provenance-method={m.provenance_method}
    >
      <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {icon ? <GameIcon name={icon} className="size-4 shrink-0 text-primary" /> : null}
        {label}
      </p>
      <p className="mt-2 font-mono text-2xl font-semibold text-foreground">
        {valued ? `${formatNumber(m.value! * 100, intlTag, 1)}%` : NOT_AVAILABLE_MARK}
      </p>
      {/* VGLX: the rate as a meter (same value); absent values get a dashed empty track. */}
      <span
        aria-hidden
        className={cn(
          "mt-2 block h-1.5 overflow-hidden rounded-full",
          valued ? "bg-muted" : "border border-dashed border-border-strong",
        )}
      >
        {valued ? (
          <span
            className="vgl-grow block h-full rounded-full bg-primary shadow-[0_0_8px_-2px_var(--primary)]"
            style={{ width: `${Math.max(0, Math.min(1, m.value!)) * 100}%` }}
          />
        ) : null}
      </span>
      <p className="mt-1 text-xs text-muted-foreground">
        <DataStateText status={m.status} coverage={m.coverage} />
        {m.sample_size
          ? ` · ${fill(t("combat.sample"), {
              n: m.sample_size.n,
              unit: UNIT_KEYS[m.sample_size.unit]
                ? t(UNIT_KEYS[m.sample_size.unit]!)
                : m.sample_size.unit,
            })}`
          : ""}
      </p>
      <details className="mt-2 text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none">{t("combat.method")}</summary>
        <p className="mt-1 leading-relaxed">
          {t(`combat.methodText.${m.metric_key.split(".")[0]}` as TranslationKey)}
        </p>
      </details>
    </div>
  );
}

function Rate({ m }: { m: MetricEnvelope }) {
  const t = useT();
  const { intlTag } = useI18n();
  return (
    <span data-metric-status={m.status}>
      {VALUED.has(m.status) && m.value !== null ? (
        `${formatNumber(m.value * 100, intlTag, 1)}%`
      ) : (
        <DataStateText status={m.status} coverage={m.coverage} />
      )}
    </span>
  );
}

export function CombatBody({
  r,
  onSearch,
}: {
  r: CombatResponse;
  onSearch: (next: CombatSearch) => void;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  if (r.status === "EMPTY")
    return (
      <div data-combat-status="EMPTY">
        <EmptyState
          icon={<CircleDashed className="size-5" aria-hidden />}
          title={t("combat.empty.title")}
          description={t("combat.empty.description")}
        />
      </div>
    );
  const current = r.status === "OK" || r.status === "NO_PARTICIPANT" ? r.matchId : "";
  return (
    <div className="space-y-6" data-combat-status={r.status}>
      <MatchSelectSlot>
        <label className="flex max-w-md flex-col gap-1 text-xs text-muted-foreground">
          <span className="font-mono uppercase tracking-[0.12em]">{t("combat.filter.match")}</span>
          <select
            name="match"
            className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground"
            value={current}
            onChange={(e) => onSearch({ matchId: e.target.value || undefined })}
          >
            {current ? null : <option value="">{NOT_AVAILABLE_MARK}</option>}
            {r.matches.map((m) => (
              <option key={m.matchId} value={m.matchId}>
                {`${formatDate(m.playedAt, intlTag)} · ${m.map ? mapDisplayName(m.map) : NOT_AVAILABLE_MARK}`}
              </option>
            ))}
          </select>
        </label>
      </MatchSelectSlot>
      {r.status === "NOT_FOUND" ? (
        <EmptyState
          icon={<UserX className="size-5" aria-hidden />}
          title={t("combat.notFound.title")}
          description={t("combat.notFound.description")}
        />
      ) : r.status === "NO_PARTICIPANT" ? (
        <EmptyState
          icon={<UserX className="size-5" aria-hidden />}
          title={t("combat.noParticipant.title")}
          description={t("combat.noParticipant.description")}
        />
      ) : (
        <CombatReportView r={r} />
      )}
    </div>
  );
}

function CombatReportView({ r }: { r: Extract<CombatResponse, { status: "OK" }> }) {
  const t = useT();
  const { intlTag } = useI18n();
  const rep = r.report;
  const m = rep.metrics;
  return (
    <div className="space-y-6">
      {!r.telemetry.shotsAttributed ? (
        <p
          role="note"
          className="flex items-start gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground"
          data-telemetry="LEGACY"
        >
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t("combat.legacyTelemetry")}
        </p>
      ) : null}
      <ChartCard
        title={t("combat.section.duels")}
        icon="crosshair"
        subtitle={fill(t("combat.section.duels.subtitle"), { gap: DUEL_GAP_SECONDS })}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <MetricTile
            icon="crosshair"
            m={m["duel_win_rate"]!}
            label={t("combat.metric.duel_win_rate")}
          />
          <MetricTile
            icon="opening"
            m={m["opening_duel_win_rate"]!}
            label={t("combat.metric.opening_duel_win_rate")}
          />
          <MetricTile
            icon="headshot"
            m={m["headshot_kill_rate"]!}
            label={t("combat.metric.headshot_kill_rate")}
          />
        </div>
        <DuelBalance
          won={rep.duels.filter((d) => d.outcome === "WON").length}
          lost={rep.duels.filter((d) => d.outcome === "LOST").length}
          unresolved={rep.duels.filter((d) => d.outcome === "UNRESOLVED").length}
        />
        <p className="mt-3 text-xs text-muted-foreground" data-duel-counts>
          {fill(t("combat.duelCounts"), {
            total: rep.duels.length,
            won: rep.duels.filter((d) => d.outcome === "WON").length,
            lost: rep.duels.filter((d) => d.outcome === "LOST").length,
            unresolved: rep.duels.filter((d) => d.outcome === "UNRESOLVED").length,
          })}
        </p>
      </ChartCard>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartCard
          title={t("combat.section.weaponClass")}
          icon="rifle"
          subtitle={t("combat.section.weaponClass.subtitle")}
        >
          {rep.byWeaponClass.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("combat.none")}</p>
          ) : (
            <ul className="space-y-3" data-weapon-class-list>
              {rep.byWeaponClass.map((c) => (
                <SplitRow
                  key={c.cls}
                  data={{ "data-weapon-class": c.cls }}
                  icon={weaponClassIcon(c.cls)}
                  label={t(`combat.class.${c.cls}` as TranslationKey)}
                  good={c.won}
                  bad={c.lost}
                  goodLabel={t("vglx.duel.won")}
                  badLabel={t("vglx.duel.lost")}
                  rate={<Rate m={c.metric} />}
                />
              ))}
            </ul>
          )}
        </ChartCard>
        <ChartCard
          title={t("combat.section.distance")}
          icon="sniper"
          subtitle={t("combat.section.distance.subtitle")}
        >
          <ul className="space-y-3" data-distance-list>
            {rep.byDistance.map((b) => (
              <SplitRow
                key={b.band}
                data={{ "data-distance-band": b.band }}
                label={t(`combat.band.${b.band}` as TranslationKey)}
                good={b.kills}
                bad={b.deaths}
                goodLabel={t("vglx.duel.kills")}
                badLabel={t("vglx.duel.deaths")}
                rate={<Rate m={b.metric} />}
              />
            ))}
          </ul>
        </ChartCard>
      </div>

      <ChartCard
        title={t("combat.section.shooting")}
        icon="target"
        subtitle={fill(t("combat.section.shooting.subtitle"), { gap: BURST_GAP_SECONDS })}
      >
        <div className="grid gap-3 sm:grid-cols-3" data-shooting-status={rep.shooting.status}>
          <MetricTile
            icon="target"
            m={m["shot_hit_rate"]!}
            label={t("combat.metric.shot_hit_rate")}
          />
          <MetricTile
            icon="crosshair"
            m={m["first_shot_hit_rate"]!}
            label={t("combat.metric.first_shot_hit_rate")}
          />
          <MetricTile
            icon="headshot"
            m={m["head_hit_share"]!}
            label={t("combat.metric.head_hit_share")}
          />
        </div>
        {rep.shooting.status === "MEASURED" ? (
          <div className="mt-4 grid gap-6 lg:grid-cols-3">
            <div className="overflow-x-auto" data-table-scroll>
              <table className="w-full text-sm">
                <caption className="pb-1 text-left text-xs font-medium text-muted-foreground">
                  {t("combat.byWeapon")}
                </caption>
                <tbody>
                  {rep.shooting.byWeapon.slice(0, 8).map((w) => (
                    <tr key={w.weapon} className="border-t border-border">
                      <td className="py-1">
                        <WeaponLabel weapon={w.weapon} />
                      </td>
                      <td className="py-1 font-mono">{`${w.hits} / ${w.shots}`}</td>
                      <td className="py-1 font-mono">
                        <Rate m={w.metric} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="overflow-x-auto" data-table-scroll>
              <table className="w-full text-sm">
                <caption className="pb-1 text-left text-xs font-medium text-muted-foreground">
                  {t("combat.spray")}
                </caption>
                <tbody>
                  {rep.shooting.spray.map((s) => (
                    <tr key={s.bucket} className="border-t border-border">
                      <td className="py-1">{fill(t("combat.spray.bullet"), { n: s.bucket })}</td>
                      <td className="py-1 font-mono">{`${s.hits} / ${s.shots}`}</td>
                      <td className="py-1 font-mono">
                        <Rate m={s.metric} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="overflow-x-auto" data-table-scroll>
              <table className="w-full text-sm">
                <caption className="pb-1 text-left text-xs font-medium text-muted-foreground">
                  {t("combat.hitGroups")}
                </caption>
                <tbody>
                  {rep.shooting.hitGroups.map((h) => (
                    <tr key={h.group} className="border-t border-border">
                      <td className="py-1">{t(`combat.hitGroup.${h.group}` as TranslationKey)}</td>
                      <td className="py-1 font-mono">{h.hits}</td>
                      <td className="py-1 font-mono">
                        <Rate m={h.metric} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          {t("combat.sprayNote")}
        </p>
      </ChartCard>

      <ChartCard
        title={t("combat.section.list")}
        subtitle={t("combat.section.list.subtitle")}
        icon="kill"
      >
        {rep.duels.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("combat.noDuels")}</p>
        ) : (
          // UX-1.0 M-1: below 640 px every row becomes a two-column card (no horizontal overflow,
          // no hidden control); from 640 px it is the original table.
          <table className="w-full text-sm max-sm:block" data-duel-list>
            <thead className="text-left text-xs text-muted-foreground max-sm:sr-only">
              <tr>
                <th className="py-1 font-medium">{t("combat.col.round")}</th>
                <th className="py-1 font-medium">{t("combat.col.outcome")}</th>
                <th className="py-1 font-medium">{t("combat.col.weapon")}</th>
                <th className="py-1 font-medium">{t("combat.col.distance")}</th>
                <th className="py-1 font-medium">{t("combat.col.damage")}</th>
                <th className="py-1 font-medium">
                  <span className="sr-only">{t("combat.col.replay")}</span>
                </th>
              </tr>
            </thead>
            <tbody className="max-sm:block">
              {rep.duels.map((d) => (
                <DuelRow
                  key={`${d.ref.round}:${d.ref.tick}:${d.endTick}`}
                  d={d}
                  matchId={r.matchId}
                  intlTag={intlTag}
                />
              ))}
            </tbody>
          </table>
        )}
      </ChartCard>

      {/* VGLX: technical limits last and closed; the player opens it only if curious. */}
      <LimitsDisclosure
        title={t("combat.section.notMeasured")}
        subtitle={t("combat.section.notMeasured.subtitle")}
        data={{ "data-not-measured-panel": "" }}
      >
        <ul className="space-y-2 text-sm" data-not-measured>
          {rep.notMeasured.map((n) => (
            <li key={n.metric_key} data-metric={n.metric_key} data-metric-status="NOT_MEASURED">
              <span className="font-medium text-foreground">
                {t(`combat.metric.${n.metric_key}` as TranslationKey)}
              </span>
              <span className="text-muted-foreground">
                {" "}
                — {t(`combat.needs.${n.metric_key}` as TranslationKey)}
              </span>
            </li>
          ))}
        </ul>
      </LimitsDisclosure>
    </div>
  );
}

/**
 * VGLX: won/lost (or kills/deaths) as one split bar — lime for the player's side, red for the
 * opponent's — with both counts and the rate printed. The bar is the same two counts, nothing
 * derived; with no event at all the track is dashed.
 */
function SplitRow({
  label,
  icon,
  good,
  bad,
  goodLabel,
  badLabel,
  rate,
  data,
}: {
  label: string;
  icon?: GameIconName | null | undefined;
  good: number;
  bad: number;
  goodLabel: string;
  badLabel: string;
  rate: ReactNode;
  data?: Record<string, string> | undefined;
}) {
  const total = good + bad;
  return (
    <li className="rounded-lg border border-border bg-background/40 px-3 py-2.5" {...data}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium text-foreground">
          {icon ? <GameIcon name={icon} className="size-4 shrink-0 text-primary" /> : null}
          {label}
        </span>
        <span className="font-mono text-sm font-semibold tabular-nums text-foreground">{rate}</span>
      </div>
      <span
        aria-hidden
        className={cn(
          "mt-2 flex h-2 overflow-hidden rounded-full",
          total ? "bg-muted" : "border border-dashed border-border-strong",
        )}
      >
        {total ? (
          <>
            <span
              className="vgl-grow block h-full bg-primary"
              style={{ width: `${(good / total) * 100}%` }}
            />
            <span className="block h-full flex-1 bg-destructive/70" />
          </>
        ) : null}
      </span>
      <p className="mt-1.5 flex justify-between gap-2 font-mono text-xs text-muted-foreground">
        <span>
          <span className="text-primary">{good}</span> {goodLabel}
        </span>
        <span>
          <span className="text-destructive">{bad}</span> {badLabel}
        </span>
      </p>
    </li>
  );
}

/** VGLX: the duel balance of the match — won vs lost, unresolved shown apart, never mixed in. */
function DuelBalance({ won, lost, unresolved }: { won: number; lost: number; unresolved: number }) {
  const t = useT();
  const decided = won + lost;
  if (!decided) return null;
  return (
    <div className="mt-4" data-duel-balance>
      <div className="flex items-center justify-between font-mono text-xs uppercase tracking-wider">
        <span className="text-primary">{`${won} ${t("vglx.duel.won")}`}</span>
        <span className="text-muted-foreground">{`${unresolved} ${t("vglx.duel.unresolved")}`}</span>
        <span className="text-destructive">{`${lost} ${t("vglx.duel.lost")}`}</span>
      </div>
      <span aria-hidden className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-muted">
        <span
          className="vgl-grow block h-full bg-primary shadow-[0_0_10px_-2px_var(--primary)]"
          style={{ width: `${(won / decided) * 100}%` }}
        />
        <span className="block h-full flex-1 bg-destructive/70" />
      </span>
    </div>
  );
}

function DuelRow({ d, matchId, intlTag }: { d: Duel; matchId: string; intlTag: string }) {
  const t = useT();
  const [mini, setMini] = useState(false);
  const navigate = useNavigate();
  // Mobile-only inline label (the header row is visually hidden below 640 px).
  const label = (key: TranslationKey) => (
    <span className="text-xs text-muted-foreground sm:hidden">{`${t(key)}: `}</span>
  );
  return (
    <>
      <tr
        className="border-t border-border max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:gap-y-1 max-sm:py-2"
        data-duel-outcome={d.outcome}
        data-duel-opening={d.opening ? "true" : "false"}
      >
        <td className="py-1 font-mono max-sm:py-0">
          <span className="sm:hidden">{`${fill(t("rounds.roundN"), { n: d.ref.round })}`}</span>
          <span className="max-sm:hidden">{d.ref.round}</span>
        </td>
        <td className="py-1 max-sm:py-0">
          {t(`combat.outcome.${d.outcome}` as TranslationKey)}
          {d.opening ? ` · ${t("combat.opening")}` : ""}
        </td>
        <td className="py-1 max-sm:py-0">
          {label("combat.col.weapon")}
          {d.weapon ? <WeaponLabel weapon={d.weapon} /> : NOT_AVAILABLE_MARK}
        </td>
        <td className="py-1 font-mono max-sm:py-0">
          {label("combat.col.distance")}
          {d.distanceMeters === null
            ? NOT_AVAILABLE_MARK
            : `${formatNumber(d.distanceMeters, intlTag, 1)} m`}
        </td>
        <td className="py-1 font-mono max-sm:col-span-2 max-sm:py-0">
          {label("combat.col.damage")}
          {`${formatNumber(d.damageDealt, intlTag)} / ${formatNumber(d.damageTaken, intlTag)}`}
        </td>
        <td className="py-1 text-right max-sm:col-span-2 max-sm:flex max-sm:items-center max-sm:gap-2 max-sm:py-0 max-sm:text-left">
          <Link
            to="/replay"
            search={{ matchId, round: d.ref.round, tick: d.ref.tick }}
            // UX-1.0 M-1/M-5: a real touch target (≥ 44 px tall on mobile, ≥ 28 px on desktop).
            className="inline-flex min-h-7 items-center rounded-md px-2 text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-11 max-sm:border max-sm:border-primary/40 max-sm:px-3"
            data-replay-link
          >
            {t("combat.openReplay")}
          </Link>
          <button
            type="button"
            aria-expanded={mini}
            onClick={() => setMini((o) => !o)}
            className="inline-flex min-h-7 items-center rounded-md px-2 text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-11"
            data-duel-mini
          >
            {mini ? t("tr.mini.hide") : t("tr.mini.show")}
          </button>
          <SaveMomentButton
            compact
            matchId={matchId}
            round={d.ref.round}
            tick={d.ref.tick}
            kind={d.opening ? "OPENING" : d.outcome === "WON" ? "KILL" : "DEATH"}
            source="DUELS"
            defaultTitle={`${fill(t("rounds.roundN"), { n: d.ref.round })} · ${t(`combat.outcome.${d.outcome}` as TranslationKey)}`}
          />
        </td>
      </tr>
      {mini ? (
        <tr className="border-t border-border/40 max-sm:block">
          <td colSpan={6} className="py-3 max-sm:block">
            <MiniReplay
              matchId={matchId}
              round={d.ref.round}
              tick={d.ref.tick}
              onOpenFull={() =>
                void navigate({
                  to: "/replay",
                  search: { matchId, round: d.ref.round, tick: d.ref.tick },
                })
              }
            />
          </td>
        </tr>
      ) : null}
    </>
  );
}
