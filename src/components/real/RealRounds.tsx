/**
 * PM4 / 4.2.7 — round review (modules E/F). Renders `cs2.rounds.v1` + `cs2.economy.v1` only.
 * Team facts and the player's own facts are separate sections; every rate is shown as
 * "numerator of denominator" with its N, and an empty denominator is "no eligible rounds", never
 * 0 %. Unknown buys are never shown as eco. Each round and each event opens the 2D replay.
 */
import { SideBadge, ToneBadge } from "@/components/common/VisualBadges";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CircleDashed, Info, UserX } from "lucide-react";
import type { ReactNode } from "react";

import { ChartCard } from "@/components/common/ChartCard";
import { GameIcon, type GameIconName } from "@/components/common/GameIcon";
import { HudIcon, SideLogo } from "@/components/cs2/Cs2Art";
import { KillFeedLine } from "@/components/cs2/MatchTimeline";
import { RoundFocus } from "@/components/cs2/RoundFocus";
import { cn } from "@/lib/utils";

import { SaveMomentButton } from "@/components/moments/SaveMoment";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/States";
import { MatchSelectSlot, MaybePageHeader, MaybeShell } from "@/components/real/MatchScope";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { mapDisplayName } from "@/lib/cs2/maps";
import { NOT_AVAILABLE_MARK, fill, formatDate, formatNumber } from "@/lib/format";
import { getMatchRounds, type RoundsResponse } from "@/lib/rounds.functions";
import {
  BUY_CATEGORIES,
  ECONOMY_SOURCE,
  type BuyCategory,
  type BuyLabel,
} from "@/lib/rounds/economy";
import type { Rate, RoundReport } from "@/lib/rounds/roundImpact";

export interface RoundsSearch {
  matchId?: string | undefined;
}
export const roundsQueryKey = (s: RoundsSearch) => ["player", "rounds", s] as const;

export function RealRoundsPage({
  search,
  onSearch,
}: {
  search: RoundsSearch;
  onSearch: (next: RoundsSearch) => void;
}) {
  const t = useT();
  const clean = search.matchId ? { matchId: search.matchId } : {};
  const query = useQuery({
    queryKey: roundsQueryKey(clean),
    queryFn: () => getMatchRounds({ data: clean }),
  });
  return (
    <MaybeShell>
      <div className="space-y-6">
        <MaybePageHeader
          eyebrow={t("rounds.eyebrow")}
          title={t("rounds.title")}
          description={t("rounds.description")}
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
          <RoundsBody r={query.data} onSearch={onSearch} />
        )}
      </div>
    </MaybeShell>
  );
}

/** "3 de 5 (60 %)" — or "no eligible rounds" when the denominator is 0. Never 0 % by default. */
export function RateText({ r, k }: { r: Rate; k: string }) {
  const t = useT();
  const { intlTag } = useI18n();
  if (r.denominator === 0)
    return (
      <span data-rate={k} data-rate-status="NO_SAMPLE" className="text-muted-foreground">
        {t("rounds.noEligible")}
      </span>
    );
  return (
    <span data-rate={k} data-rate-status="OK" className="font-mono">
      {fill(t("rounds.rateOf"), {
        n: r.numerator,
        d: r.denominator,
        p: formatNumber((r.numerator / r.denominator) * 100, intlTag, 0),
      })}
    </span>
  );
}

function buyText(t: ReturnType<typeof useT>, label: BuyLabel | undefined) {
  if (!label) return NOT_AVAILABLE_MARK;
  if (label.status === "UNKNOWN") return t(`rounds.unknown.${label.reason}` as TranslationKey);
  return t(`rounds.buy.${label.category}` as TranslationKey) + (label.scaled ? " *" : "");
}

function Note({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p
      role="note"
      className="flex items-start gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground"
      data-rounds-note={id}
    >
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

export function RoundsBody({
  r,
  onSearch,
}: {
  r: RoundsResponse;
  onSearch: (next: RoundsSearch) => void;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  if (r.status === "EMPTY")
    return (
      <div data-rounds-status="EMPTY">
        <EmptyState
          icon={<CircleDashed className="size-5" aria-hidden />}
          title={t("combat.empty.title")}
          description={t("rounds.empty.description")}
        />
      </div>
    );
  const current = r.status === "OK" || r.status === "NO_PARTICIPANT" ? r.matchId : "";
  return (
    <div className="space-y-6" data-rounds-status={r.status}>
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
          description={t("rounds.noParticipant.description")}
        />
      ) : (
        <RoundsReportView r={r} />
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-t border-border py-1.5 text-sm first:border-t-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right">{children}</span>
    </div>
  );
}

function RoundsReportView({ r }: { r: Extract<RoundsResponse, { status: "OK" }> }) {
  const t = useT();
  const { intlTag } = useI18n();
  const s = r.summary;
  const m = s.me;
  const perRound = (v: number) =>
    m.playedRounds ? formatNumber(v / m.playedRounds, intlTag, 1) : NOT_AVAILABLE_MARK;
  const excluded = r.rounds.filter((x) => !x.valid || !x.side);
  return (
    <div className="space-y-6">
      <RoundFocus
        rounds={r.rounds}
        matchId={r.matchId}
        map={r.map}
        describe={(e, side) => eventText(t, e, side)}
      />
      <EconomyFlow rounds={r.rounds} />

      <Note id="COVERAGE">
        {fill(t("rounds.coverage"), { used: m.playedRounds, total: s.rounds })}
        {excluded.length
          ? ` ${t("rounds.excluded")} ${excluded
              .map((x) =>
                fill(t("rounds.excludedItem"), {
                  n: x.roundNumber,
                  why: t(`rounds.invalid.${x.invalidReason ?? "NO_SIDE"}` as TranslationKey),
                }),
              )
              .join("; ")}.`
          : ""}
      </Note>
      {!r.spendRecorded ? <Note id="NO_SPEND">{t("rounds.note.noSpend")}</Note> : null}
      {s.disconnectRounds ? (
        <Note id="DISCONNECT">{fill(t("rounds.note.disconnect"), { n: s.disconnectRounds })}</Note>
      ) : null}

      {/* VGL 5.2 (4): the two summary cards as a CS2 HUD — tiles with icon, big number and a
          segmented meter. Same numbers and the same rate rules (n of d, "no eligible rounds"). */}
      <HudSection
        id="team"
        icon="rounds"
        title={t("rounds.section.team")}
        subtitle={t("rounds.section.team.subtitle")}
      >
        <div data-rounds-section="team" className="grid gap-6 xl:grid-cols-2">
          <div>
            <HudLabel>{t("rounds.byBuy")}</HudLabel>
            <div className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-2">
              {BUY_CATEGORIES.filter((c) => s.team.byBuy[c]).map((c) => (
                <RateTile
                  key={c}
                  icon={BUY_ICON[c]}
                  label={t(`rounds.buy.${c}` as TranslationKey)}
                  r={s.team.byBuy[c]!}
                  k={`buy.${c}`}
                />
              ))}
              {s.team.unknownBuyRounds ? (
                <StatTile
                  icon="alert"
                  label={t("rounds.unknownBuyRounds")}
                  value={String(s.team.unknownBuyRounds)}
                />
              ) : null}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              {fill(t("rounds.buyMethod"), { source: ECONOMY_SOURCE })}
            </p>
          </div>
          <div>
            <HudLabel>{t("rounds.situations")}</HudLabel>
            <div className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-2">
              <RateTile
                icon="opening"
                label={t("rounds.team.openingWon")}
                r={s.team.openingWon}
                k="openingWon"
              />
              <RateTile
                icon="skull"
                label={t("rounds.team.openingLost")}
                r={s.team.openingLost}
                k="openingLost"
              />
              <RateTile
                icon="trend"
                label={t("rounds.team.advantageHeld")}
                r={s.team.advantageHeld}
                k="advantageHeld"
              />
              <RateTile
                icon="shield"
                label={t("rounds.team.fromDisadvantage")}
                r={s.team.fromDisadvantage}
                k="fromDisadvantage"
              />
              <RateTile
                icon="defuse"
                label={t("rounds.team.retakeCt")}
                r={s.team.retakeCt}
                k="retakeCt"
                side="CT"
              />
              <RateTile
                icon="bomb"
                label={t("rounds.team.postPlantT")}
                r={s.team.postPlantT}
                k="postPlantT"
                side="T"
              />
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              {t("rounds.teamNotCausal")}
            </p>
          </div>
        </div>
      </HudSection>

      <HudSection
        id="me"
        icon="crosshair"
        title={t("rounds.section.me")}
        subtitle={t("rounds.section.me.subtitle")}
      >
        <div data-rounds-section="me" className="space-y-6">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <StatTile
              icon="kill"
              label={t("rounds.me.kda")}
              value={`${m.kills} / ${m.deaths} / ${m.assists}`}
              big
            />
            <StatTile
              icon="fire"
              label={t("rounds.me.adr")}
              value={perRound(m.damage)}
              big
              note={
                m.damagePartialRounds > 0 ? (
                  <span className="text-warning" data-adr-partial="true">
                    {fill(t("adr.partialRounds"), { n: m.damagePartialRounds })}
                  </span>
                ) : null
              }
            />
            <StatTile
              icon="trade"
              label={t("rounds.me.tradeKills")}
              value={String(m.tradeKills)}
              big
            />
            <StatTile
              icon="bomb"
              label={t("rounds.me.objective")}
              value={fill(t("rounds.me.objectiveValue"), { p: m.plants, d: m.defuses })}
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <StatTile
              icon="opening"
              label={t("rounds.me.opening")}
              value={
                <span data-rate="opening">
                  {fill(t("rounds.me.openingValue"), {
                    k: m.openingKills,
                    d: m.openingDeaths,
                    n: m.openingRounds,
                  })}
                </span>
              }
            />
            <RateTile
              icon="assist"
              label={t("rounds.me.deathsTraded")}
              r={m.deathsTraded}
              k="deathsTraded"
            />
            <RateTile icon="shield" label={t("rounds.me.survival")} r={m.survival} k="survival" />
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <div>
              <HudLabel>{t("rounds.me.clutches")}</HudLabel>
              {Object.keys(m.clutches).length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("rounds.me.noClutch")}</p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {Object.entries(m.clutches)
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([size, rate]) => (
                      <RateTile
                        key={size}
                        icon="clutch"
                        label={size}
                        r={rate}
                        k={`clutch.${size}`}
                      />
                    ))}
                </div>
              )}
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                {t("rounds.me.clutchNote")}
              </p>
            </div>
            <div>
              <HudLabel>{t("rounds.me.byOwnBuy")}</HudLabel>
              <ul className="space-y-1.5">
                {BUY_CATEGORIES.filter((c) => m.byOwnBuy[c]).map((c) => {
                  const b = m.byOwnBuy[c]!;
                  return (
                    <li
                      key={c}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-background/50 px-3 py-2 text-sm"
                    >
                      <GameIcon name={BUY_ICON[c]} className="size-4 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1 font-medium">
                        {t(`rounds.buy.${c}` as TranslationKey)}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground" data-own-buy={c}>
                        {fill(t("rounds.me.byOwnBuyValue"), {
                          r: b.rounds,
                          k: b.kills,
                          d: b.deaths,
                          adr: formatNumber(b.damage / b.rounds, intlTag, 0),
                        })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      </HudSection>

      {/* VGLX: the per-round list is the last card of the tab (details after the summaries). */}
      <ChartCard
        icon="rounds"
        title={t("rounds.section.list")}
        subtitle={t("rounds.section.list.subtitle")}
      >
        <ol className="flex flex-col gap-2" data-round-list>
          {r.rounds.map((round) => (
            <RoundItem key={round.roundNumber} round={round} matchId={r.matchId} />
          ))}
        </ol>
      </ChartCard>
    </div>
  );
}

const BUY_ICON: Record<BuyCategory, GameIconName> = {
  pistol: "pistol",
  eco: "knife",
  low_buy: "smg",
  half_buy: "smg",
  hero_low_buy: "shield",
  hero_half_buy: "shield",
  full_buy: "rifle",
};

/** VGL 5.2 (4): a HUD panel — tactical grid, lime corner bracket, icon badge and title. */
function HudSection({
  id,
  icon,
  title,
  subtitle,
  children,
}: {
  id: string;
  icon: GameIconName;
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <section
      className="surface-panel vgl-grid relative isolate overflow-hidden rounded-xl border border-border p-4 sm:p-6"
      aria-labelledby={`rounds-hud-${id}`}
      data-rounds-hud={id}
    >
      <span aria-hidden className="absolute left-0 top-0 h-0.5 w-24 bg-primary" />
      <span aria-hidden className="absolute left-0 top-0 h-10 w-0.5 bg-primary" />
      <header className="mb-5 flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary shadow-[0_0_20px_-6px_var(--primary)]">
          <GameIcon name={icon} className="size-5" />
        </span>
        <div className="min-w-0">
          <h2
            id={`rounds-hud-${id}`}
            className="font-display text-base font-semibold uppercase tracking-[0.14em] text-foreground"
          >
            {title}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

function HudLabel({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-primary">
      <span aria-hidden className="h-3 w-1 -skew-x-12 rounded-sm bg-primary" />
      {children}
    </h3>
  );
}

/** A rate as a HUD tile: big percent, "n of d" and a 10-segment meter. No sample → muted. */
function RateTile({
  icon,
  label,
  r,
  k,
  side,
}: {
  icon: GameIconName;
  label: string;
  r: Rate;
  k: string;
  side?: "CT" | "T";
}) {
  const { intlTag } = useI18n();
  const has = r.denominator > 0;
  const ratio = has ? r.numerator / r.denominator : 0;
  const lit = Math.round(ratio * 10);
  return (
    <div
      className={cn(
        "relative flex min-w-0 flex-col gap-2 rounded-lg border bg-background/55 p-3",
        has ? "border-border" : "border-dashed border-border/70",
      )}
      data-rate-tile={k}
    >
      <div className="flex min-w-0 items-start gap-2">
        <GameIcon
          name={icon}
          className={cn(
            "mt-0.5 size-4 shrink-0",
            side === "CT" ? "text-side-ct" : side === "T" ? "text-side-t" : "text-primary",
          )}
        />
        <span className="min-w-0 flex-1 break-words text-xs leading-snug text-muted-foreground">
          {label}
        </span>
        {has ? (
          <span className="font-display text-xl font-semibold leading-none tabular-nums text-foreground">
            {formatNumber(ratio * 100, intlTag, 0)}
            <span className="text-xs text-muted-foreground">%</span>
          </span>
        ) : null}
      </div>
      <div aria-hidden className="grid grid-cols-10 gap-0.5">
        {Array.from({ length: 10 }, (_, i) => (
          <span
            key={i}
            className={cn(
              "h-1.5 -skew-x-12 rounded-[1px]",
              has && i < lit ? "bg-primary shadow-[0_0_6px_var(--primary)]" : "bg-muted",
            )}
          />
        ))}
      </div>
      <span className="text-xs">
        <RateText r={r} k={k} />
      </span>
    </div>
  );
}

function StatTile({
  icon,
  label,
  value,
  note,
  big,
}: {
  icon: GameIconName;
  label: string;
  value: ReactNode;
  note?: ReactNode;
  big?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border bg-background/55 p-3">
      <span className="flex items-center gap-2 text-xs leading-snug text-muted-foreground">
        <GameIcon name={icon} className="size-4 shrink-0 text-primary" />
        <span className="min-w-0 break-words">{label}</span>
      </span>
      <span
        className={cn(
          "break-words font-mono tabular-nums text-foreground",
          big ? "font-display text-2xl font-semibold leading-tight" : "text-sm",
        )}
      >
        {value}
      </span>
      {note ? <span className="text-xs">{note}</span> : null}
    </div>
  );
}

function RoundItem({ round, matchId }: { round: RoundReport; matchId: string }) {
  const t = useT();
  const side = round.side;
  const own = side ? round.economy.teams[side]?.label : undefined;
  const enemy = side ? round.economy.teams[side === "T" ? "CT" : "T"]?.label : undefined;
  const result =
    round.won === null ? NOT_AVAILABLE_MARK : t(round.won ? "rounds.won" : "rounds.lost");
  return (
    <li
      className={cn(
        "vgl-rise rounded-lg border border-border border-l-4 bg-card/60 px-3 py-2.5",
        side === "CT"
          ? "border-l-side-ct"
          : side === "T"
            ? "border-l-side-t"
            : "border-l-border-strong",
        round.won === true && "bg-primary/[0.04]",
      )}
      id={`round-${round.roundNumber}`}
      data-round={round.roundNumber}
      data-round-valid={round.valid ? "true" : "false"}
      data-round-won={round.won === null ? "UNKNOWN" : String(round.won)}
      data-buy={own?.status === "CLASSIFIED" ? own.category : "UNKNOWN"}
    >
      <details>
        <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span
            className="flex h-9 min-w-9 items-center justify-center rounded-md border border-border-strong bg-elevated px-1.5 font-mono text-sm font-semibold tabular-nums text-foreground"
            aria-hidden
          >
            {round.roundNumber}
          </span>
          <span className="sr-only">{fill(t("rounds.roundN"), { n: round.roundNumber })}</span>
          {side ? (
            <span className="inline-flex items-center gap-1.5">
              <SideLogo side={side} className="size-6" />
              <SideBadge side={side} />
            </span>
          ) : (
            <span className="text-muted-foreground">{NOT_AVAILABLE_MARK}</span>
          )}
          {round.won === null ? (
            <span className="text-muted-foreground">{result}</span>
          ) : (
            <ToneBadge tone={round.won ? "brand" : "critical"}>{result}</ToneBadge>
          )}
          <span className="text-muted-foreground">
            {`${buyText(t, own)} × ${buyText(t, enemy)}`}
          </span>
          {round.me ? (
            <span
              className="inline-flex items-center gap-2 font-mono text-muted-foreground"
              data-round-me
            >
              <span className="inline-flex items-center gap-1">
                <GameIcon name="kill" className="size-3.5 text-primary" />
                {`${round.me.kills}K`}
              </span>
              <span className="inline-flex items-center gap-1">
                <HudIcon name="icon_skull_default" className="size-3.5" />
                {`${round.me.deaths}D`}
              </span>
            </span>
          ) : null}
          {round.opening.status === "OK" && (round.opening.byMe || round.opening.onMe) ? (
            <ToneBadge tone={round.opening.byMe ? "brand" : "attention"} icon="crosshair">
              {t(round.opening.byMe ? "rounds.tag.openingKill" : "rounds.tag.openingDeath")}
            </ToneBadge>
          ) : null}
          {round.clutch ? (
            <ToneBadge tone="context" icon="target" data-clutch={`1v${round.clutch.opponents}`}>
              {`1v${round.clutch.opponents}`}
            </ToneBadge>
          ) : null}
          {round.overtime ? <ToneBadge tone="neutral">OT</ToneBadge> : null}
          {!round.valid ? (
            <span className="text-xs text-muted-foreground">
              {t(`rounds.invalid.${round.invalidReason ?? "NO_SIDE"}` as TranslationKey)}
            </span>
          ) : null}
        </summary>
        <div className="mt-2 space-y-2 pl-2 text-sm">
          {round.economy.player ? (
            <p className="text-xs text-muted-foreground" data-player-buy>
              {fill(t("rounds.myEconomy"), {
                buy: buyText(t, round.economy.player.label),
                start: round.economy.player.moneyStart ?? NOT_AVAILABLE_MARK,
                spent: round.economy.player.moneySpent ?? NOT_AVAILABLE_MARK,
              })}
              {side && round.economy.teams[side]?.mixed ? ` · ${t("rounds.mixed")}` : ""}
            </p>
          ) : null}
          <ol className="space-y-1" data-timeline>
            {round.timeline.map((e, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 text-xs" data-feed-item>
                <KillFeedLine e={e} mySide={side} sentence={eventText(t, e, side)} index={i} />
                <span className="font-mono text-muted-foreground max-sm:hidden">{e.tick}</span>
                {e.alive ? (
                  <span className="font-mono text-muted-foreground">{`T ${e.alive.T} × CT ${e.alive.CT}`}</span>
                ) : null}
                <Link
                  to="/replay"
                  search={{ matchId, round: round.roundNumber, tick: e.tick }}
                  className="text-primary underline-offset-2 hover:underline"
                  data-replay-link
                >
                  {t("combat.openReplay")}
                </Link>
                {e.byMe || e.onMe || e.type !== "kill" ? (
                  <SaveMomentButton
                    compact
                    matchId={matchId}
                    round={round.roundNumber}
                    tick={e.tick}
                    kind={
                      e.type === "bomb_plant"
                        ? "PLANT"
                        : e.type === "bomb_defuse"
                          ? "DEFUSE"
                          : e.type === "kill"
                            ? e.onMe
                              ? "DEATH"
                              : "KILL"
                            : "ROUND"
                    }
                    source="ROUNDS"
                    defaultTitle={`${fill(t("rounds.roundN"), { n: round.roundNumber })} · ${eventText(t, e, side)}`}
                  />
                ) : null}
              </li>
            ))}
            {round.timeline.length === 0 ? (
              <li className="text-xs text-muted-foreground">{t("rounds.noEvents")}</li>
            ) : null}
          </ol>
        </div>
      </details>
    </li>
  );
}

function eventText(
  t: ReturnType<typeof useT>,
  e: RoundReport["timeline"][number],
  mySide: string | null,
): string {
  const who = (side: string | null, me: boolean) =>
    me
      ? t("rounds.who.me")
      : !side
        ? t("rounds.who.unknown")
        : side === mySide
          ? t("rounds.who.team")
          : t("rounds.who.enemy");
  if (e.type !== "kill")
    return fill(t(`rounds.event.${e.type}` as TranslationKey), { who: who(e.side, e.byMe) });
  if (e.kind === "WORLD" || e.kind === "SELF")
    return fill(t(`rounds.event.${e.kind.toLowerCase()}` as TranslationKey), {
      victim: who(e.victimSide, e.onMe),
    });
  return fill(t("rounds.event.kill"), {
    who: who(e.side, e.byMe),
    victim: who(e.victimSide, e.onMe),
    weapon: e.weapon ?? NOT_AVAILABLE_MARK,
  });
}

/**
 * VGL 7.0 — Economy flow: per round, the equipment value at round start of the caller's team and
 * of the opponents (both from `cs2.economy.v1`, by REAL side of the round), with the existing buy
 * classification. UNKNOWN stays a gap. Clicking a round opens its row below.
 */
function EconomyFlow({ rounds }: { rounds: RoundReport[] }) {
  const t = useT();
  const { intlTag } = useI18n();
  const rows = rounds.map((r) => {
    const own = r.side ? r.economy.teams[r.side] : undefined;
    const enemy = r.side ? r.economy.teams[r.side === "T" ? "CT" : "T"] : undefined;
    return { r, own, enemy };
  });
  const max = Math.max(
    1,
    ...rows.flatMap(({ own, enemy }) => [own?.equipmentStart ?? 0, enemy?.equipmentStart ?? 0]),
  );
  if (!rows.some(({ own, enemy }) => own?.equipmentStart != null || enemy?.equipmentStart != null))
    return null;
  const money = (v: number | null | undefined) =>
    v == null ? NOT_AVAILABLE_MARK : `$${formatNumber(v, intlTag)}`;
  const open = (n: number) => {
    const el = document.getElementById(`round-${n}`);
    const details = el?.querySelector("details");
    if (details) details.open = true;
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  return (
    <section
      className="surface-panel rounded-xl border border-border p-4 sm:p-5"
      aria-labelledby="eco-flow-title"
      data-economy-flow
    >
      <h3 id="eco-flow-title" className="font-display text-base font-semibold text-foreground">
        {t("eco.title")}
      </h3>
      <p className="mt-1 text-xs text-muted-foreground">{t("eco.subtitle")}</p>
      <div className="mt-3 overflow-x-auto">
        <ol className="flex min-w-max items-end gap-1 pb-1" style={{ height: 140 }}>
          {rows.map(({ r, own, enemy }) => {
            const h = (v: number | null | undefined) =>
              v == null ? 0 : Math.max(3, Math.round((v / max) * 110));
            const sideCls =
              r.side === "CT" ? "bg-side-ct" : r.side === "T" ? "bg-side-t" : "bg-muted";
            const enemyCls =
              r.side === "CT" ? "bg-side-t" : r.side === "T" ? "bg-side-ct" : "bg-muted";
            const label = fill(t("eco.round"), {
              n: r.roundNumber,
              side: r.side ? t(`tr.side.${r.side}` as TranslationKey) : NOT_AVAILABLE_MARK,
              own: money(own?.equipmentStart),
              ownBuy: buyText(t, own?.label),
              enemy: money(enemy?.equipmentStart),
              enemyBuy: buyText(t, enemy?.label),
            });
            return (
              <li key={r.roundNumber} className="flex flex-col items-center gap-1">
                <button
                  type="button"
                  onClick={() => open(r.roundNumber)}
                  title={label}
                  aria-label={label}
                  className="flex h-[112px] items-end gap-0.5 rounded px-0.5 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  data-eco-round={r.roundNumber}
                >
                  {own?.equipmentStart == null ? (
                    <span
                      className="h-[112px] w-2.5 rounded-sm border border-dashed border-border"
                      aria-hidden
                    />
                  ) : (
                    <span
                      className={cn("w-2.5 rounded-sm", sideCls)}
                      style={{ height: h(own.equipmentStart) }}
                      aria-hidden
                    />
                  )}
                  {enemy?.equipmentStart == null ? (
                    <span
                      className="h-[112px] w-2.5 rounded-sm border border-dashed border-border"
                      aria-hidden
                    />
                  ) : (
                    <span
                      className={cn("w-2.5 rounded-sm opacity-60", enemyCls)}
                      style={{ height: h(enemy.equipmentStart) }}
                      aria-hidden
                    />
                  )}
                </button>
                <span
                  className={cn(
                    "font-mono text-xs",
                    r.won === true ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  {r.roundNumber}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      <ul className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-2.5 rounded-sm bg-side-ct" aria-hidden />
          <span className="inline-block h-3 w-2.5 rounded-sm bg-side-t" aria-hidden />
          {t("eco.you")}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-2.5 rounded-sm bg-side-t opacity-60" aria-hidden />
          {t("eco.enemy")}
        </li>
        <li className="flex items-center gap-1.5">
          <span
            className="inline-block h-3 w-2.5 rounded-sm border border-dashed border-border"
            aria-hidden
          />
          {t("eco.unknown")}
        </li>
      </ul>
    </section>
  );
}
