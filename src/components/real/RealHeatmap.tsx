/**
 * PM1 / 4.2.2 — spatial heatmap page. Renders `spatial-heatmap-v1` and nothing else: the layer's
 * documented position, plotted counts with coverage, exclusions by reason, layers not measured,
 * and a drill-down to round/tick. Absence is a state, never a zero; an unvalidated map draws
 * nothing. The background is a neutral grid in the radar's coordinate space (radar art is
 * Valve's; not embedded pending an owner decision).
 */
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AskCoachButton } from "@/components/coach/AskCoachButton";
import { MapTierBadge, useOverviewMapRanking } from "@/components/cs2/BestMap";
import { usePlayerOverview } from "@/components/real/RealData";
import { MapIdentityPanel } from "@/components/cs2/MapIdentity";
import { CircleDashed, MapPinned } from "lucide-react";
import { useId, useMemo, useState, type CSSProperties, type ReactNode } from "react";

import { ChartCard } from "@/components/common/ChartCard";
import { GameIcon } from "@/components/common/GameIcon";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { SaveMomentButton } from "@/components/moments/SaveMoment";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/States";
import { MatchSelectSlot, MaybePageHeader, MaybeShell } from "@/components/real/MatchScope";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { NOT_AVAILABLE_MARK, fill, formatDate, formatNumber } from "@/lib/format";
import {
  HEATMAP_MAX_POINTS,
  HEATMAP_MIN_EVENTS,
  type ExclusionReason,
  type HeatmapLayer,
  type HeatmapResult,
  type SideFilter,
} from "@/lib/spatial/heatmap";
import { mapDisplayName, normalizeMapCode } from "@/lib/cs2/maps";
import { tierOf, type MapRanking } from "@/lib/maps/mapRanking";
import { MapTile } from "@/components/common/GameVisuals";
import { MapArt, MapEmblem } from "@/components/cs2/Cs2Art";
import { cn } from "@/lib/utils";
import { MAP_OVERVIEWS, RADAR_SIZE, mapSupport, type MapLevel } from "@/lib/spatial/maps";
import { sectorName } from "@/lib/spatial/sectors";
import { radarAsset } from "@/lib/spatial/radarAssets";
import {
  getSpatialHeatmap,
  type SpatialHeatmapResponse,
  type SpatialMapOption,
  type SpatialMatchOption,
} from "@/lib/spatial.functions";
import { CoachWordCard } from "@/components/coachWord/CoachWordCard";

export interface HeatmapSearch {
  map?: string | undefined;
  layer?: HeatmapLayer | undefined;
  side?: SideFilter | undefined;
  level?: MapLevel | undefined;
  matchId?: string | undefined;
  weapon?: string | undefined;
}

export const spatialQueryKey = (s: HeatmapSearch) => ["player", "spatial", s] as const;

const HEATMAP_SEARCH_KEYS = ["map", "layer", "side", "level", "matchId", "weapon"] as const;

/**
 * Only the documented filters reach the server function (its input is strict): an unrelated URL
 * parameter (e.g. `?utm_source=` or a cache-buster) must never turn the page into an error.
 */
export const clean = (s: HeatmapSearch) =>
  Object.fromEntries(
    HEATMAP_SEARCH_KEYS.flatMap((k) => (s[k] === undefined ? [] : [[k, s[k]]])),
  ) as HeatmapSearch;

export function RealHeatmapPage({
  search,
  onSearch,
  explorer = false,
}: {
  search: HeatmapSearch;
  onSearch: (next: HeatmapSearch) => void;
  /** VGL 7.0.1: inside the Tactical Map Explorer the mode bar owns the layer control. */
  explorer?: boolean | undefined;
}) {
  const t = useT();
  // VGL 7.0.1: on /maps with no map in the URL, open the player's BEST map (map-rank-v1), the
  // same one the identity panel presents — never a different default under it.
  const overview = usePlayerOverview();
  const ranking = useOverviewMapRanking();
  const arriving = !search.matchId && !search.map;
  const overviewMatches = overview.data?.state === "READY" ? overview.data.matches : [];
  const bestMap = arriving ? initialMapFor(ranking, overviewMatches) : null;
  const waitingForBest = arriving && overview.isPending;
  // Default map view is the player's eliminations; an explicit URL/filter choice always wins.
  const effectiveSearch: HeatmapSearch = {
    ...clean(search),
    layer: search.layer ?? "KILLS",
    ...(bestMap ? { map: bestMap } : {}),
  };
  const query = useQuery({
    queryKey: spatialQueryKey(effectiveSearch),
    queryFn: () => getSpatialHeatmap({ data: clean(effectiveSearch) }),
    enabled: !waitingForBest,
  });
  return (
    <MaybeShell>
      <div className="space-y-6">
        <MaybePageHeader
          eyebrow={t("spatial.eyebrow")}
          title={t("spatial.title")}
          description={t("spatial.description")}
        />
        {/* Standalone /maps only (inside the Match Room the match summary has its own). With
            map data, VGL 5.2 (9) puts "Seu melhor mapa" first and this card right after it
            (rendered by HeatmapBody); in every other state it stays here. */}
        {query.data?.heatmap && query.data.maps.length ? null : (
          <MatchSelectSlot>
            <CoachWordCard section="maps" />
          </MatchSelectSlot>
        )}
        {waitingForBest || query.isPending ? (
          <LoadingState />
        ) : query.isError || !query.data ? (
          <ErrorState
            title={t("real.error.title")}
            description={t("real.error.description")}
            onRetry={() => void query.refetch()}
          />
        ) : (
          <HeatmapBody
            r={query.data}
            search={effectiveSearch}
            onSearch={onSearch}
            explorer={explorer}
          />
        )}
      </div>
    </MaybeShell>
  );
}

export function HeatmapBody({
  r,
  search,
  onSearch,
  explorer = false,
}: {
  r: SpatialHeatmapResponse;
  search: HeatmapSearch;
  onSearch: (next: HeatmapSearch) => void;
  explorer?: boolean | undefined;
}) {
  const t = useT();
  // VGL 5.0: one ranking (map-rank-v1) for the identity panel and the gallery labels.
  const ranking = useOverviewMapRanking();
  if (!r.heatmap || !r.maps.length)
    return (
      <EmptyState
        icon={<CircleDashed className="size-5" aria-hidden />}
        title={t("spatial.empty.title")}
        description={t("spatial.empty.description")}
      />
    );
  const h = r.heatmap;
  return (
    <div className="space-y-6" data-heatmap-status={h.events.status} data-map-support={h.support}>
      <MatchSelectSlot>
        {/* VGL 5.2 (9): "Seu melhor mapa" is the first card of the page. */}
        <SelectedMapIdentity
          ranking={ranking}
          h={h}
          action={
            <div className="flex lg:justify-stretch [&>*]:w-full" data-map-coach>
              <AskCoachButton
                label={t("vgl71.ask.map")}
                draft={fill(t("vgl71.ask.map.draft"), { map: mapDisplayName(h.map) })}
                focus={{ map: normalizeMapCode(h.map) ?? undefined }}
              />
            </div>
          }
        />
        <CoachWordCard section="maps" />
        <MapGallery
          maps={r.maps}
          current={h.map}
          // Compatible filters (layer, side, weapon) are kept; the level belongs to one map.
          onPick={(map) => onSearch({ ...search, map, level: undefined })}
          ranking={ranking}
        />
      </MatchSelectSlot>
      <Filters r={r} h={h} search={search} onSearch={onSearch} hideLayer={explorer} />
      {h.support !== "SUPPORTED" ? (
        <EmptyState
          icon={<MapPinned className="size-5" aria-hidden />}
          title={t("spatial.unsupported.title")}
          description={t(`spatial.unsupported.${h.support}` as TranslationKey)}
        />
      ) : (
        <SupportedHeatmap h={h} matches={r.matches} />
      )}
      <SecondaryInfo h={h} />
    </div>
  );
}

/**
 * VGL 5.1 (Frente 11) — the secondary information of every map view (Maps page and the Match
 * Room "Map" tab), at the end, as three cards of one pattern: Legend · Off the map · Not measured
 * in this version. Each card is an accordion, closed by default (Radix: aria-expanded, keyboard).
 */
function SecondaryInfo({ h }: { h: HeatmapResult }) {
  const t = useT();
  const supported = h.support === "SUPPORTED";
  const max = h.cells.reduce((m, c) => Math.max(m, c.count), 0);
  const cards: Array<{
    id: string;
    icon: Parameters<typeof GameIcon>[0]["name"];
    title: string;
    body: React.ReactNode;
  }> = [
    ...(supported
      ? [
          {
            id: "legend",
            icon: "map" as const,
            title: t("spatial.legend.title"),
            body: <LegendBody h={h} max={max} />,
          },
          {
            id: "excluded",
            icon: "alert" as const,
            title: t("spatial.excluded.title"),
            body: <ExcludedBody h={h} />,
          },
        ]
      : []),
    {
      id: "not-measured",
      icon: "clock" as const,
      title: t("spatial.notMeasured.title"),
      body: <NotMeasuredBody h={h} />,
    },
  ];
  return (
    <div className="grid items-start gap-4 lg:grid-cols-3" data-map-secondary>
      {cards.map((c) => (
        <Accordion
          key={c.id}
          type="single"
          collapsible
          className="surface-panel rounded-xl border border-border px-4"
          data-map-secondary-card={c.id}
        >
          <AccordionItem value={c.id} className="border-b-0">
            <AccordionTrigger className="min-h-12 gap-3 py-3 font-display text-sm font-semibold uppercase tracking-wide text-foreground hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="flex items-center gap-2.5">
                <span className="flex size-7 items-center justify-center rounded-md border border-border bg-background/60 text-muted-foreground">
                  <GameIcon name={c.icon} className="size-4" />
                </span>
                {c.title}
              </span>
            </AccordionTrigger>
            <AccordionContent forceMount className="pb-4 [[data-state=closed]>&]:hidden">
              {c.body}
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      ))}
    </div>
  );
}

function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  name,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  name: string;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
      <span className="font-mono uppercase tracking-[0.12em]">{label}</span>
      <select
        name={name}
        className="h-9 min-w-0 rounded-md border border-border bg-background px-2 text-sm text-foreground"
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * VGL 2.0: the player's maps as in-game scenes. Same choice as the map select (same handler);
 * each card shows the real number of matches and the support state the server returned.
 */
/**
 * VGL 7.0.1 — the identity panel follows the map being VIEWED (the URL's `map`, or the best map
 * on arrival): its place in map-rank-v1 (first, second, third, other, provisional), metrics,
 * matches and radar all belong to that map. VGL 5.0 always showed `ranking.best` here, so picking
 * another map left a stale card above a different heatmap.
 */
function SelectedMapIdentity({
  ranking,
  h,
  action,
}: {
  ranking: MapRanking | null;
  h: HeatmapResult;
  action?: ReactNode;
}) {
  const rank = ranking ? tierOf(ranking, h.map) : null;
  // A ranked tier presents the rank; otherwise the honest "waiting" state of the ranking.
  if (rank && rank.tier !== "NO_DATA")
    return (
      <MapIdentityPanel key={h.map} map={h.map} support={h.support} rank={rank} action={action} />
    );
  return (
    <MapIdentityPanel
      key={h.map}
      map={h.map}
      support={h.support}
      action={action}
      rankingState={ranking?.state === "READY" ? undefined : ranking?.state}
    />
  );
}

/**
 * The map to open when the URL names none: the best ranked map (map-rank-v1) among the player's
 * maps; null = let the server pick its default (supported first, then most matches).
 */
export function initialMapFor(
  ranking: MapRanking | null,
  maps: ReadonlyArray<{ map: string | null }>,
): string | null {
  const best = ranking?.best ?? null;
  if (!best) return null;
  return maps.find((m) => normalizeMapCode(m.map) === best.map)?.map ?? null;
}

function MapGallery({
  maps,
  current,
  onPick,
  ranking,
}: {
  maps: SpatialMapOption[];
  current: string;
  onPick: (map: string) => void;
  ranking: MapRanking | null;
}) {
  const t = useT();
  return (
    // VGL 7.0.1: ONE row, whatever the number of maps — equal columns on desktop, an internal
    // horizontal scroll (snap) when they do not fit. The page itself never scrolls sideways.
    <ul
      className="grid min-w-0 snap-x snap-mandatory auto-cols-[minmax(8.5rem,1fr)] grid-flow-col gap-3 overflow-x-auto overscroll-x-contain pb-2 [scrollbar-width:thin]"
      data-map-gallery
      aria-label={t("vgl71.maps.gallery")}
    >
      {maps.map((m, i) => (
        <li
          key={m.map}
          className="vgl-rise min-w-0 snap-start"
          style={{ "--vgl-i": i } as CSSProperties}
        >
          <button
            type="button"
            onClick={() => onPick(m.map)}
            aria-pressed={m.map === current}
            className={cn(
              // VGL 7.0.1: every card the same height (the row stretches; the label area grows).
              "vgl-lift flex h-full w-full flex-col overflow-hidden rounded-xl border text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              m.map === current
                ? "border-primary shadow-[0_0_0_1px_var(--primary),0_12px_32px_-14px_var(--primary)]"
                : "border-border hover:border-primary/50",
            )}
            data-map-gallery-item={m.map}
          >
            <MapArt
              map={m.map}
              overlay="soft"
              className="flex h-24 items-end justify-between gap-2 px-3 pb-2"
            >
              <MapEmblem map={m.map} className="size-10" />
              {m.map === current ? (
                <span
                  className="absolute left-2 top-2 rounded-md bg-primary px-1.5 py-0.5 font-mono text-xs font-semibold uppercase tracking-wide text-primary-foreground"
                  data-map-selected
                >
                  {t("vgl3.maps.selected")}
                </span>
              ) : null}
              <span className="rounded-md bg-background/80 px-1.5 py-0.5 font-mono text-xs tabular-nums text-foreground">
                {m.matches}
              </span>
            </MapArt>
            <span className="block flex-1 truncate bg-card px-3 py-2 font-display text-sm font-semibold uppercase tracking-wide text-foreground">
              {mapDisplayName(m.map)}
              {(() => {
                const rank = ranking ? tierOf(ranking, m.map) : null;
                return rank ? (
                  <MapTierBadge rank={rank} className="mt-1 flex w-fit font-sans normal-case" />
                ) : null;
              })()}
              {m.support !== "SUPPORTED" ? (
                <span className="block font-sans text-xs font-normal normal-case tracking-normal text-muted-foreground">
                  {t(`spatial.support.${m.support}` as TranslationKey)}
                </span>
              ) : null}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Filters({
  r,
  h,
  search,
  onSearch,
  hideLayer = false,
}: {
  r: SpatialHeatmapResponse;
  h: HeatmapResult;
  search: HeatmapSearch;
  onSearch: (next: HeatmapSearch) => void;
  hideLayer?: boolean | undefined;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  const set = (patch: HeatmapSearch) => onSearch({ ...search, ...patch });
  const hasLower = MAP_OVERVIEWS[h.map]?.lowerLevelMaxZ != null;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {/* In the Match Room the map and the match are fixed by the room. */}
      <MatchSelectSlot>
        <Select<string>
          name="map"
          label={t("spatial.filter.map")}
          value={h.map}
          options={r.maps.map((m: SpatialMapOption) => ({
            value: m.map,
            label:
              m.support === "SUPPORTED"
                ? `${mapDisplayName(m.map)} (${m.matches})`
                : `${mapDisplayName(m.map)} (${m.matches}) · ${t(`spatial.support.${m.support}` as TranslationKey)}`,
          }))}
          onChange={(map) => onSearch({ ...search, map, level: undefined, matchId: undefined })}
        />
        <Select<string>
          name="match"
          label={t("spatial.filter.match")}
          value={search.matchId ?? ""}
          options={[
            { value: "", label: fill(t("spatial.filter.allMatches"), { n: r.matches.length }) },
            ...r.matches.map((m: SpatialMatchOption) => ({
              value: m.matchId,
              label: formatDate(m.playedAt, intlTag),
            })),
          ]}
          onChange={(matchId) => set({ matchId: matchId || undefined })}
        />
      </MatchSelectSlot>
      {hideLayer ? null : (
        <Segmented<HeatmapLayer>
          className="col-span-2"
          name="layer"
          label={t("spatial.filter.layer")}
          value={h.layer}
          options={(["DEATHS", "KILLS"] as const).map((l) => ({
            value: l,
            label: t(`spatial.layer.${l}`),
            tone: l === "DEATHS" ? "bg-destructive" : "bg-primary",
          }))}
          onChange={(layer) => set({ layer })}
        />
      )}
      <Segmented<SideFilter>
        className="col-span-2 md:col-span-1"
        name="side"
        label={t("spatial.filter.side")}
        value={h.filters.side}
        options={(["ALL", "CT", "T"] as const).map((s) => ({
          value: s,
          label: t(`spatial.side.${s}`),
          tone: s === "CT" ? "bg-side-ct" : s === "T" ? "bg-side-t" : undefined,
        }))}
        onChange={(side) => set({ side })}
      />
      {hasLower ? (
        <Select<MapLevel>
          name="level"
          label={t("spatial.filter.level")}
          value={h.filters.level}
          options={(["default", "lower"] as const).map((l) => ({
            value: l,
            label: t(`spatial.level.${l}`),
          }))}
          onChange={(level) => set({ level })}
        />
      ) : null}
      <Select<string>
        name="weapon"
        label={t("spatial.filter.weapon")}
        value={search.weapon ?? ""}
        options={[
          { value: "", label: t("spatial.filter.allWeapons") },
          ...h.weapons.map((w) => ({ value: w, label: w })),
        ]}
        onChange={(weapon) => set({ weapon: weapon || undefined })}
      />
    </div>
  );
}

/**
 * VGLX — Tactical Map Intelligence. Same `spatial-heatmap-v1` data, read the way players read
 * maps in established tools (zones shaded by how much happens there, a 2D view to inspect each
 * event, a jump to the round): a heat view (blurred density per cell) or a points view (each
 * plotted event), a legend on the map, sectors named on a chess-style grid instead of raw cell
 * coordinates, density said in words, and — when the events come from one match — a round
 * focus that lights only that round's events. Nothing spatial is computed or calibrated here:
 * cells, points and coordinates are the engine's, untouched.
 */
type MapView = "heat" | "points";

/**
 * VGL 7.0.1 — map | side panel. The side column is fluid (28 % of the row, between 16 rem and
 * 22 rem) so a 1024 px desktop keeps a usable radar, and the radar column always takes the rest.
 * `min-w-0` on the tracks (minmax(0, …)) stops the radar's intrinsic size from pushing the panel
 * out of the row. Exported: the Match Room explorer uses the same columns.
 */
export const MAP_MAIN_COLUMNS = "lg:grid-cols-[minmax(0,1fr)_clamp(16rem,28%,22rem)]";

export { sectorName } from "@/lib/spatial/sectors";

/** Density in words, relative to the busiest cell of the same view (never an absolute claim). */
export function densityBand(count: number, max: number): "high" | "mid" | "low" {
  if (!max) return "low";
  const r = count / max;
  return r >= 2 / 3 ? "high" : r >= 1 / 3 ? "mid" : "low";
}

function SupportedHeatmap({ h, matches }: { h: HeatmapResult; matches: SpatialMatchOption[] }) {
  const t = useT();
  const { intlTag } = useI18n();
  const [selected, setSelected] = useState<number | null>(null);
  const [view, setView] = useState<MapView>("heat");
  const [focusRound, setFocusRound] = useState<number | null>(null);
  const plotted = h.events.value ?? 0;
  const max = useMemo(() => h.cells.reduce((m, c) => Math.max(m, c.count), 0), [h.cells]);
  // Round focus only makes sense when every plotted event is from the same match (round
  // numbers repeat across matches).
  const singleMatch = useMemo(() => new Set(h.points.map((p) => p.matchId)).size === 1, [h.points]);
  const rounds = useMemo(
    () => [...new Set(h.points.map((p) => p.round))].sort((x, y) => x - y),
    [h.points],
  );
  // UX-1.9a: every map cell is also reachable from this list (WCAG 2.5.8 "equivalent"
  // control): the map's cells are smaller than 24 px on phones.
  const [showAll, setShowAll] = useState(false);
  const top = useMemo(
    () =>
      [...h.cells]
        .sort((a, b) => b.count - a.count || a.cell - b.cell)
        .slice(0, showAll ? undefined : 10),
    [h.cells, showAll],
  );
  const showShare =
    h.perRound.status !== "INSUFFICIENT_SAMPLE" && h.perRound.status !== "UNAVAILABLE";
  const tone = h.layer === "DEATHS" ? "bg-destructive" : "bg-primary";
  return (
    // VGL 5.1 (Frente 11): map | "cells with most events" side by side, the selected cell's
    // events right below across both columns.
    <div className={cn("grid gap-6 lg:items-start", MAP_MAIN_COLUMNS)} data-map-main>
      <ChartCard
        title={t(`spatial.layer.${h.layer}`)}
        subtitle={t(`spatial.layer.${h.layer}.semantics`)}
        icon="map"
        actions={<MapTile map={h.map} size="sm" showName />}
      >
        <StatusNote h={h} />
        {h.cells.length ? (
          <>
            <div className="mb-3 flex flex-wrap items-end gap-3" data-map-toolbar>
              <Segmented<MapView>
                name="view"
                label={t("vglx.map.view")}
                value={view}
                options={[
                  { value: "heat", label: t("vglx.map.view.heat") },
                  { value: "points", label: t("vglx.map.view.points") },
                ]}
                onChange={setView}
              />
              {singleMatch && rounds.length > 1 ? (
                <Select<string>
                  name="round"
                  label={t("vglx.map.round")}
                  value={focusRound === null ? "" : String(focusRound)}
                  options={[
                    { value: "", label: t("vglx.map.round.all") },
                    ...rounds.map((r) => ({
                      value: String(r),
                      label: fill(t("rounds.roundN"), { n: r }),
                    })),
                  ]}
                  onChange={(v) => setFocusRound(v ? Number(v) : null)}
                />
              ) : null}
            </div>
            <HeatmapSvg
              h={h}
              max={max}
              selected={selected}
              onSelect={setSelected}
              view={view}
              focusRound={focusRound}
            />
            {/* Legend on the map: what colour means, and the scale's top. */}
            <div
              className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground"
              data-map-inline-legend
            >
              <span className="flex items-center gap-1.5">
                <span aria-hidden className={cn("size-2.5 rounded-full", tone)} />
                {t(`spatial.layer.${h.layer}`)}
              </span>
              <span className="flex items-center gap-2">
                {t("vglx.map.less")}
                <span
                  aria-hidden
                  className={cn(
                    "h-2 w-24 rounded-full bg-gradient-to-r from-transparent",
                    h.layer === "DEATHS" ? "to-destructive" : "to-primary",
                  )}
                  style={{ boxShadow: "inset 0 0 0 1px var(--border)" }}
                />
                {fill(t("vglx.map.more"), { n: max })}
              </span>
              {focusRound !== null ? (
                <span className="font-mono text-foreground" data-map-round-focus={focusRound}>
                  {fill(t("rounds.roundN"), { n: focusRound })}
                </span>
              ) : null}
            </div>
          </>
        ) : null}
        <p className="mt-3 text-xs text-muted-foreground">
          {t(
            radarAsset(h.map, h.filters.level)
              ? "spatial.legend.background"
              : "spatial.legend.backgroundGrid",
          )}{" "}
          {t("spatial.legend.points")}
        </p>
      </ChartCard>
      {h.cells.length ? (
        <ChartCard
          title={t("vglx.map.zones")}
          subtitle={t("vglx.map.zones.subtitle")}
          icon="target"
          className="lg:sticky lg:top-4"
        >
          <ol className="space-y-1.5 text-sm" data-cells-list>
            {top.map((c) => {
              const band = densityBand(c.count, max);
              return (
                <li key={c.cell}>
                  <button
                    type="button"
                    className="w-full rounded-md border border-transparent px-2 py-1.5 text-left transition-colors hover:border-border hover:bg-secondary aria-pressed:border-primary/50 aria-pressed:bg-secondary"
                    aria-pressed={selected === c.cell}
                    onClick={() => setSelected(c.cell)}
                    data-zone={sectorName(c.col, c.row)}
                    data-density={band}
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-foreground">
                          {fill(t("vglx.map.sector"), { zone: sectorName(c.col, c.row) })}
                        </span>
                        <span
                          className={cn(
                            "rounded px-1.5 py-px font-mono text-xs uppercase tracking-wider",
                            band === "high"
                              ? h.layer === "DEATHS"
                                ? "bg-destructive/15 text-destructive"
                                : "bg-primary/15 text-primary"
                              : "bg-secondary text-muted-foreground",
                          )}
                        >
                          {t(`vglx.map.density.${band}` as TranslationKey)}
                        </span>
                      </span>
                      <span className="font-mono text-muted-foreground">
                        {c.count}
                        {showShare
                          ? ` · ${fill(t("spatial.cells.share"), { share: formatNumber((c.count / plotted) * 100, intlTag, 1) })}`
                          : ""}
                      </span>
                    </span>
                    <span
                      aria-hidden
                      className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted"
                    >
                      <span
                        className={cn("vgl-grow block h-full rounded-full", tone)}
                        style={{ width: `${max ? (c.count / max) * 100 : 0}%` }}
                      />
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          {h.cells.length > 10 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-2"
              aria-expanded={showAll}
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll
                ? t("spatial.cells.showTop")
                : fill(t("spatial.cells.showAll"), { n: h.cells.length })}
            </Button>
          ) : null}
        </ChartCard>
      ) : null}
      {h.cells.length ? (
        <DrillDown
          h={h}
          cell={selected}
          matches={matches}
          onFocusRound={singleMatch ? setFocusRound : undefined}
        />
      ) : null}
    </div>
  );
}

/** VGLX: a compact pill toggle (aria-pressed buttons) for 2–3 options. */
function Segmented<T extends string>({
  name,
  label,
  value,
  options,
  onChange,
  className,
}: {
  name: string;
  label: string;
  value: T;
  options: Array<{ value: T; label: string; tone?: string | undefined }>;
  onChange: (v: T) => void;
  className?: string | undefined;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      data-segmented={name}
      className={cn("flex min-w-0 flex-col gap-1 text-xs text-muted-foreground", className)}
    >
      <span className="font-mono uppercase tracking-[0.12em]">{label}</span>
      <div className="flex h-9 rounded-md border border-border bg-background p-0.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            data-value={o.value}
            className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded px-3 text-sm text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-secondary aria-pressed:font-medium aria-pressed:text-foreground"
          >
            {o.tone ? <span aria-hidden className={cn("size-2 rounded-full", o.tone)} /> : null}
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function StatusNote({ h }: { h: HeatmapResult }) {
  const t = useT();
  const cov = h.events.coverage;
  const text =
    h.events.status === "PARTIAL" && cov
      ? fill(t("spatial.status.PARTIAL"), { measured: cov.measured, eligible: cov.eligible })
      : h.events.status === "OBSERVED" && cov
        ? fill(t("spatial.status.OBSERVED"), { eligible: cov.eligible })
        : h.events.status === "NOT_OBSERVED" || h.events.status === "UNAVAILABLE"
          ? t(`spatial.status.${h.events.status}`)
          : null;
  if (!text) return null;
  return (
    <p className="mb-3 text-sm text-muted-foreground" data-status-note={h.events.status}>
      {text}
    </p>
  );
}

function HeatmapSvg({
  h,
  max,
  selected,
  onSelect,
  view = "heat",
  focusRound = null,
}: {
  h: HeatmapResult;
  max: number;
  selected: number | null;
  onSelect: (cell: number) => void;
  view?: MapView | undefined;
  focusRound?: number | null | undefined;
}) {
  const t = useT();
  const blurId = `vglx-heat-${useId().replace(/:/g, "")}`;
  const px = h.grid.cellPx;
  const gridLines = Array.from({ length: 9 }, (_, i) => i * (RADAR_SIZE / 8));
  // The background comes from the radar asset registry; the engine only knows radar coordinates.
  const background = radarAsset(h.map, h.filters.level);
  return (
    <svg
      viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}
      className="aspect-square w-full min-w-0 max-w-none rounded-md border border-border bg-secondary/40"
      role="group"
      aria-label={fill(t("spatial.map.aria"), {
        layer: t(`spatial.layer.${h.layer}`),
        map: mapDisplayName(h.map),
      })}
      data-heatmap-svg
      data-map-view={view}
    >
      <defs>
        <filter id={blurId} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation={px * 0.45} />
        </filter>
      </defs>
      {background ? (
        <image
          href={background.src}
          x={0}
          y={0}
          width={RADAR_SIZE}
          height={RADAR_SIZE}
          preserveAspectRatio="none"
          data-radar-asset={background.src}
        />
      ) : null}
      {(background ? [] : gridLines).map((v) => (
        <g key={v} className="stroke-border" strokeWidth={1}>
          <line x1={v} y1={0} x2={v} y2={RADAR_SIZE} />
          <line x1={0} y1={v} x2={RADAR_SIZE} y2={v} />
        </g>
      ))}
      {view === "heat" ? (
        // Density blobs: one soft disc per cell, opacity by its share of the busiest cell.
        <g filter={`url(#${blurId})`} pointerEvents="none" data-heat-layer>
          {h.cells.map((c) => (
            <circle
              key={c.cell}
              cx={(c.col + 0.5) * px}
              cy={(c.row + 0.5) * px}
              r={px * 0.75}
              className={h.layer === "DEATHS" ? "fill-destructive" : "fill-primary"}
              fillOpacity={0.25 + 0.65 * (c.count / max)}
            />
          ))}
        </g>
      ) : null}
      {h.cells.map((c) => (
        <rect
          key={c.cell}
          x={c.col * px}
          y={c.row * px}
          width={px}
          height={px}
          className={cn(
            h.layer === "DEATHS" ? "fill-destructive" : "fill-primary",
            "cursor-pointer text-foreground outline-none focus-visible:stroke-current",
          )}
          // The hit target is always the cell; it is drawn only in the points view, faintly.
          fillOpacity={view === "points" ? 0.08 + 0.2 * (c.count / max) : 0}
          stroke={selected === c.cell ? "currentColor" : "none"}
          strokeWidth={selected === c.cell ? 4 : 0}
          tabIndex={0}
          role="button"
          aria-pressed={selected === c.cell}
          aria-label={fill(t("vglx.map.sectorAria"), {
            zone: sectorName(c.col, c.row),
            n: c.count,
          })}
          onClick={() => onSelect(c.cell)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onSelect(c.cell);
            }
          }}
          data-cell={c.cell}
          data-count={c.count}
        />
      ))}
      {h.points.map((p) => {
        const dim = focusRound !== null && p.round !== focusRound;
        return (
          <circle
            key={p.id}
            cx={p.x}
            cy={p.y}
            r={view === "points" ? 9 : 5}
            className={h.layer === "DEATHS" ? "fill-destructive" : "fill-primary"}
            fillOpacity={dim ? 0.15 : 1}
            stroke="black"
            strokeOpacity={dim ? 0.2 : 1}
            strokeWidth={1.5}
            pointerEvents="none"
            data-point={p.id}
            data-point-round={p.round}
          />
        );
      })}
    </svg>
  );
}

function LegendBody({ h, max }: { h: HeatmapResult; max: number }) {
  const t = useT();
  const { intlTag } = useI18n();
  const cov = h.events.coverage;
  return (
    <div data-map-legend>
      <dl className="space-y-2 text-sm">
        <Row label={t("spatial.legend.events")}>
          {h.events.value === null ? (
            <span className="text-muted-foreground">{NOT_AVAILABLE_MARK}</span>
          ) : (
            <span className="font-mono">{h.events.value}</span>
          )}
        </Row>
        <Row label={t("spatial.legend.coverage")}>
          {cov ? (
            <span className="font-mono" data-coverage>
              {cov.measured}/{cov.eligible}
            </span>
          ) : (
            <span className="text-muted-foreground">{NOT_AVAILABLE_MARK}</span>
          )}
        </Row>
        <Row label={t("spatial.legend.perRound")}>
          {h.perRound.value !== null ? (
            <span className="font-mono">
              {fill(t("spatial.legend.perRoundValue"), {
                value: formatNumber(h.perRound.value, intlTag, 2),
                rounds: h.rounds,
              })}
            </span>
          ) : h.perRound.status === "INSUFFICIENT_SAMPLE" ? (
            <span className="text-muted-foreground" data-per-round="INSUFFICIENT_SAMPLE">
              {fill(t("spatial.legend.perRoundInsufficient"), {
                min: HEATMAP_MIN_EVENTS,
                n: h.events.value ?? 0,
              })}
            </span>
          ) : (
            <span className="text-muted-foreground">{t("spatial.legend.perRoundUnavailable")}</span>
          )}
        </Row>
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">
        {fill(t("spatial.legend.cell"), { px: h.grid.cellPx, grid: h.grid.size })}
        {max ? ` ${fill(t("spatial.legend.max"), { n: max })}` : ""}
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        {fill(t("spatial.version"), { version: h.version, transform: h.transformVersion })}
      </p>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

function ExcludedBody({ h }: { h: HeatmapResult }) {
  const t = useT();
  const entries = Object.entries(h.excluded) as Array<[ExclusionReason, number]>;
  return (
    <div>
      {entries.length ? (
        <ul className="space-y-1 text-sm" data-excluded>
          {entries.map(([reason, n]) => (
            <li key={reason} className="flex justify-between gap-3">
              <span className="text-muted-foreground">{t(`spatial.excluded.${reason}`)}</span>
              <span className="font-mono">{n}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t("spatial.excluded.none")}</p>
      )}
    </div>
  );
}

function NotMeasuredBody({ h }: { h: HeatmapResult }) {
  const t = useT();
  return (
    <div>
      <p className="mb-2 text-sm text-muted-foreground">{t("spatial.notMeasured.note")}</p>
      <ul className="grid gap-1 text-sm text-muted-foreground" data-not-measured>
        {h.notMeasured.map((l) => (
          <li key={l.layer}>
            <span aria-hidden>{NOT_AVAILABLE_MARK} </span>
            {t(`spatial.notMeasured.${l.layer}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DrillDown({
  h,
  cell,
  matches,
  onFocusRound,
}: {
  h: HeatmapResult;
  cell: number | null;
  matches: SpatialMatchOption[];
  /** VGLX: when set (single-match view), a round can be lit on the map from its row. */
  onFocusRound?: ((round: number) => void) | undefined;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  const dateOf = new Map(matches.map((m) => [m.matchId, formatDate(m.playedAt, intlTag)]));
  const events = cell === null ? [] : h.points.filter((p) => p.cell === cell);
  const cellInfo = cell === null ? null : (h.cells.find((c) => c.cell === cell) ?? null);
  return (
    <ChartCard title={t("spatial.drill.title")} icon="crosshair" className="lg:col-span-2">
      {cell === null ? (
        <p className="text-sm text-muted-foreground">{t("spatial.drill.hint")}</p>
      ) : (
        <div className="space-y-2" data-drill-cell={cell}>
          <p className="text-sm text-muted-foreground">
            {fill(t("spatial.drill.count"), { n: events.length })}
            {cellInfo
              ? ` · ${fill(t("vglx.map.sector"), { zone: sectorName(cellInfo.col, cellInfo.row) })}`
              : ""}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3">{t("spatial.drill.match")}</th>
                  <th className="py-1 pr-3">{t("spatial.drill.round")}</th>
                  <th className="py-1 pr-3">{t("spatial.drill.tick")}</th>
                  <th className="py-1 pr-3">{t("spatial.drill.side")}</th>
                  <th className="py-1 pr-3">{t("spatial.drill.weapon")}</th>
                  <th className="py-1">{t("spatial.drill.headshot")}</th>
                  <th className="py-1" />
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id} className="border-t border-border" data-event-round={e.round}>
                    <td className="py-1 pr-3">{dateOf.get(e.matchId) ?? NOT_AVAILABLE_MARK}</td>
                    <td className="py-1 pr-3 font-mono">
                      <span className="inline-flex items-center gap-2">
                        <Link
                          to="/matches/$matchId"
                          params={{ matchId: e.matchId }}
                          search={{ tab: "replay", round: e.round }}
                          className="text-primary underline-offset-2 hover:underline"
                          data-round-link
                        >
                          {e.round}
                        </Link>
                        {onFocusRound ? (
                          <button
                            type="button"
                            className="rounded border border-border px-1.5 text-xs uppercase tracking-wider text-muted-foreground hover:border-primary/60 hover:text-foreground"
                            onClick={() => onFocusRound(e.round)}
                            data-focus-round={e.round}
                          >
                            {t("vglx.map.focus")}
                          </button>
                        ) : null}
                      </span>
                    </td>
                    <td className="py-1 pr-3 font-mono">{e.tick ?? NOT_AVAILABLE_MARK}</td>
                    <td className="py-1 pr-3">{t(`spatial.side.${e.side}`)}</td>
                    <td className="py-1 pr-3">{e.weapon ?? NOT_AVAILABLE_MARK}</td>
                    <td className="py-1">
                      {e.headshot === null
                        ? NOT_AVAILABLE_MARK
                        : t(e.headshot ? "spatial.drill.yes" : "spatial.drill.no")}
                    </td>
                    <td className="py-1 text-right">
                      {e.tick !== null ? (
                        <span className="inline-flex items-center gap-2">
                          <Link
                            to="/replay"
                            search={{ matchId: e.matchId, round: e.round, tick: e.tick }}
                            className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                            data-replay-link
                          >
                            {t("combat.openReplay")}
                          </Link>
                          <SaveMomentButton
                            compact
                            matchId={e.matchId}
                            round={e.round}
                            tick={e.tick}
                            kind={h.layer === "DEATHS" ? "DEATH" : "KILL"}
                            source="MAPS"
                            defaultTitle={`${fill(t("rounds.roundN"), { n: e.round })} · ${h.map}`}
                          />
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {h.pointsTruncated ? (
            <p className="text-xs text-muted-foreground">
              {fill(t("spatial.drill.truncated"), { n: HEATMAP_MAX_POINTS })}
            </p>
          ) : null}
        </div>
      )}
    </ChartCard>
  );
}
