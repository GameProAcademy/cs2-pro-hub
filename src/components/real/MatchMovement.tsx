/**
 * VGL 7.0 — the caller's observed movement in ONE match (`cs2.match-movement.v1`).
 *
 * VGL 7.0.1: rendered by the Tactical Map Explorer as the "Rotas" and "Presença" modes of the
 * Match Room map — same radar column and side panel as the kill/death modes, one radar at a time.
 * ROUTES: one polyline per unbroken run of observed alive samples; a gap is never bridged and a
 * route is never presented as continuous movement. SAMPLED PRESENCE: alive position samples per
 * cell, by real side — not time spent, not exposure, not occupancy probability. Multi-level maps
 * show one level at a time. Nothing here computes or calibrates a coordinate: the points are the
 * server's, in radar pixels.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { ChartCard } from "@/components/common/ChartCard";
import { ErrorState, LoadingState } from "@/components/common/States";
import { MAP_MAIN_COLUMNS, sectorName } from "@/components/real/RealHeatmap";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { fill, formatNumber } from "@/lib/format";
import { getMatchMovement, type MovementResponse } from "@/lib/replay.functions";
import { RADAR_SIZE, type MapLevel } from "@/lib/spatial/maps";
import type { MatchMovement, MovementRoute } from "@/lib/spatial/movement";
import { radarAsset } from "@/lib/spatial/radarAssets";
import { cn } from "@/lib/utils";

type Side = "ALL" | "T" | "CT";
export type MovementMode = "routes" | "presence";

export const movementQueryKey = (matchId: string) => ["player", "movement", matchId] as const;

/** Pure: the side totals and the busiest cells of the sampled presence on one level. */
export function presenceSummary(m: MatchMovement, level: MapLevel, side: Side) {
  const bySide = { CT: 0, T: 0 };
  const merged = new Map<string, { cx: number; cy: number; samples: number }>();
  for (const c of m.presence) {
    if (c.level !== level) continue;
    bySide[c.side] += c.samples;
    if (side !== "ALL" && c.side !== side) continue;
    const key = `${c.cx}|${c.cy}`;
    const cur = merged.get(key) ?? { cx: c.cx, cy: c.cy, samples: 0 };
    cur.samples += c.samples;
    merged.set(key, cur);
  }
  const cells = [...merged.values()].sort(
    (a, b) => b.samples - a.samples || a.cy - b.cy || a.cx - b.cx,
  );
  const total = cells.reduce((n, c) => n + c.samples, 0);
  return { cells, total, bySide, max: cells[0]?.samples ?? 0 };
}

/** Pure: what one route is made of, said honestly (runs, samples, gaps between runs). */
export function routeFacts(r: MovementRoute, level: MapLevel) {
  const runs = r.lines.filter((l) => l.level === level);
  return {
    runs: runs.length,
    plottedSamples: runs.reduce((n, l) => n + l.points.length, 0),
    aliveSamples: r.aliveSamples,
    possibleSamples: r.possibleSamples,
    otherLevelRuns: r.lines.length - runs.length,
  };
}

export function MovementView({
  matchId,
  mode,
  round,
  onRound,
}: {
  matchId: string;
  mode: MovementMode;
  /** The round in focus (URL `round`), shared with the replay link. */
  round: number | null;
  onRound: (round: number | null) => void;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  const q = useQuery<MovementResponse>({
    queryKey: movementQueryKey(matchId),
    queryFn: () => getMatchMovement({ data: { matchId } }),
  });
  const [side, setSide] = useState<Side>("ALL");
  const [level, setLevel] = useState<MapLevel>("default");

  const m = q.data?.status === "OK" ? q.data.movement : null;
  const levels = useMemo(() => {
    if (!m) return [] as MapLevel[];
    const set = new Set<MapLevel>();
    for (const r of m.routes) for (const l of r.lines) set.add(l.level);
    for (const c of m.presence) set.add(c.level);
    return [...set].sort();
  }, [m]);
  if (q.isPending) return <LoadingState />;
  if (q.isError || !q.data)
    return (
      <ErrorState
        title={t("real.error.title")}
        description={t("real.error.description")}
        onRetry={() => void q.refetch()}
      />
    );
  if (!m) {
    const status = q.data.status;
    // Same player-facing states as the replay (same source, same reasons).
    return (
      <p
        className="surface-panel rounded-lg border border-border p-4 text-sm text-muted-foreground"
        data-movement-status={status}
      >
        {t(`replay.state.${status}.title` as TranslationKey)}
      </p>
    );
  }
  const lvl = levels.includes(level) ? level : (levels[0] ?? "default");
  const sideRoutes = m.routes.filter((r) => side === "ALL" || r.side === side);
  const focus = round === null ? null : (m.routes.find((r) => r.round === round) ?? null);
  const shown = focus ? [focus] : sideRoutes;
  const presence = presenceSummary(m, lvl, side);
  const cell = RADAR_SIZE / m.grid;
  const bg = radarAsset(m.map, lvl);
  const step = m.routes[0]?.stepTicks ?? null;
  const selectClass =
    "h-9 min-w-0 rounded-md border border-border bg-background px-2 text-sm text-foreground";
  const label = "flex min-w-0 flex-col gap-1 text-xs text-muted-foreground";
  const cap = "font-mono uppercase tracking-[0.12em]";

  return (
    <div className="space-y-4" data-match-movement={mode}>
      {/* Only the controls this mode uses (VGL 7.0.1 §5.7). */}
      <div className="flex flex-wrap items-end gap-3" data-movement-controls={mode}>
        {mode === "routes" ? (
          <label className={label}>
            <span className={cap}>{t("mv.round")}</span>
            <select
              className={selectClass}
              value={round ?? "ALL"}
              onChange={(e) => onRound(e.target.value === "ALL" ? null : Number(e.target.value))}
              name="movement-round"
            >
              <option value="ALL">{t("mv.round.all")}</option>
              {sideRoutes.map((r) => (
                <option
                  key={r.round}
                  value={r.round}
                >{`${r.round} · ${t(`tr.side.${r.side}` as TranslationKey)}`}</option>
              ))}
            </select>
          </label>
        ) : null}
        <label className={label}>
          <span className={cap}>{t("mv.side")}</span>
          <select
            className={selectClass}
            value={side}
            onChange={(e) => {
              setSide(e.target.value as Side);
              onRound(null);
            }}
            name="movement-side"
          >
            <option value="ALL">{t("mv.side.all")}</option>
            <option value="CT">{t("tr.side.CT")}</option>
            <option value="T">{t("tr.side.T")}</option>
          </select>
        </label>
        {levels.length > 1 ? (
          <label className={label}>
            <span className={cap}>{t("mv.level")}</span>
            <select
              className={selectClass}
              value={lvl}
              onChange={(e) => setLevel(e.target.value as MapLevel)}
              name="movement-level"
            >
              {levels.map((l) => (
                <option key={l} value={l}>
                  {t(l === "lower" ? "mv.level.lower" : "mv.level.default")}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className={cn("grid gap-6 lg:items-start", MAP_MAIN_COLUMNS)} data-map-main>
        <ChartCard
          title={t(mode === "routes" ? "vgl71.mode.routes" : "vgl71.mode.presence")}
          subtitle={fill(t("mv.coverage"), {
            alive: m.coverage.aliveSamples,
            rounds: m.coverage.roundsWithOwnTrajectory,
            offFrame: m.coverage.offFrameSamples,
          })}
          icon="map"
          showDemoTag={false}
        >
          <p className="mb-3 text-sm text-muted-foreground">
            {t(mode === "routes" ? "vgl71.routes.semantics" : "vgl71.presence.semantics")}
          </p>
          <svg
            viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}
            className="aspect-square w-full min-w-0 max-w-none rounded-md border border-border bg-secondary/40"
            role="img"
            aria-label={t(mode === "routes" ? "vgl71.mode.routes" : "vgl71.mode.presence")}
            data-movement-svg={mode}
          >
            {bg ? (
              <image
                href={bg.src}
                x={0}
                y={0}
                width={RADAR_SIZE}
                height={RADAR_SIZE}
                preserveAspectRatio="none"
                data-radar-asset
              />
            ) : null}
            {mode === "routes"
              ? shown.flatMap((r) =>
                  r.lines
                    .filter((l) => l.level === lvl)
                    .map((l, i) => (
                      // One polyline per unbroken run: a gap between runs is never drawn.
                      <polyline
                        key={`${r.round}-${i}`}
                        points={l.points.map(([x, y]) => `${x},${y}`).join(" ")}
                        fill="none"
                        className={r.side === "CT" ? "stroke-side-ct" : "stroke-side-t"}
                        strokeWidth={focus ? 6 : 3}
                        strokeOpacity={focus ? 0.95 : 0.55}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        data-route-round={r.round}
                      />
                    )),
                )
              : presence.cells.map((c) => (
                  <rect
                    key={`${c.cx}|${c.cy}`}
                    x={c.cx * cell}
                    y={c.cy * cell}
                    width={cell}
                    height={cell}
                    className="fill-primary"
                    fillOpacity={0.15 + 0.7 * (c.samples / Math.max(1, presence.max))}
                    data-presence-cell={c.samples}
                  >
                    <title>{`${fill(t("vglx.map.sector"), { zone: sectorName(c.cx, c.cy) })}: ${c.samples}`}</title>
                  </rect>
                ))}
          </svg>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
            {mode === "routes" ? (
              <>
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="h-1 w-5 rounded-full bg-side-ct" />
                  {t("tr.side.CT")}
                </span>
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="h-1 w-5 rounded-full bg-side-t" />
                  {t("tr.side.T")}
                </span>
                <span>{t("vgl71.routes.gaps")}</span>
              </>
            ) : (
              <span data-presence-note>
                {fill(t("mv.presence.note"), { step: step ?? "—" })}
                {presence.max ? ` · ${fill(t("mv.max"), { n: presence.max })}` : ""}
              </span>
            )}
          </div>
        </ChartCard>

        {mode === "routes" ? (
          <ChartCard
            title={t("vgl71.routes.panel")}
            subtitle={fill(t("vgl71.routes.panel.subtitle"), { n: sideRoutes.length })}
            icon="rounds"
            className="lg:sticky lg:top-4"
            showDemoTag={false}
          >
            {sideRoutes.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("mv.empty")}</p>
            ) : (
              <ol className="max-h-[28rem] space-y-1.5 overflow-y-auto pr-1" data-route-list>
                {sideRoutes.map((r) => {
                  const f = routeFacts(r, lvl);
                  return (
                    <li key={r.round}>
                      <button
                        type="button"
                        aria-pressed={round === r.round}
                        onClick={() => onRound(round === r.round ? null : r.round)}
                        className="flex w-full items-center justify-between gap-3 rounded-md border border-transparent px-2 py-1.5 text-left text-sm transition-colors hover:border-border hover:bg-secondary aria-pressed:border-primary/50 aria-pressed:bg-secondary"
                        data-route-item={r.round}
                      >
                        <span className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                          <span
                            aria-hidden
                            className={cn(
                              "size-2 rounded-full",
                              r.side === "CT" ? "bg-side-ct" : "bg-side-t",
                            )}
                          />
                          <span className="font-mono font-semibold text-foreground">
                            {fill(t("rounds.roundN"), { n: r.round })}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {t(`tr.side.${r.side}` as TranslationKey)}
                          </span>
                        </span>
                        <span className="min-w-0 text-right font-mono text-xs text-muted-foreground">
                          {fill(t("vgl71.routes.samples"), {
                            n: r.aliveSamples,
                            of: r.possibleSamples,
                          })}
                          {f.runs > 1 ? ` · ${fill(t("vgl71.routes.runs"), { n: f.runs })}` : ""}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
            {focus ? (
              <div
                className="mt-4 space-y-2 border-t border-border pt-4 text-sm"
                data-route-focus={focus.round}
              >
                <p className="font-medium text-foreground">
                  {fill(t("rounds.roundN"), { n: focus.round })} ·{" "}
                  {t(`tr.side.${focus.side}` as TranslationKey)}
                </p>
                {(() => {
                  const f = routeFacts(focus, lvl);
                  return (
                    <ul className="space-y-1 text-xs text-muted-foreground">
                      <li>
                        {fill(t("vgl71.routes.coverage"), {
                          n: f.aliveSamples,
                          of: f.possibleSamples,
                          pct:
                            f.possibleSamples > 0
                              ? formatNumber((f.aliveSamples / f.possibleSamples) * 100, intlTag, 0)
                              : "—",
                        })}
                      </li>
                      <li>{fill(t("vgl71.routes.runsLong"), { n: f.runs })}</li>
                      {f.otherLevelRuns > 0 ? (
                        <li>{fill(t("vgl71.routes.otherLevel"), { n: f.otherLevelRuns })}</li>
                      ) : null}
                    </ul>
                  );
                })()}
                <Link
                  to="/matches/$matchId"
                  params={{ matchId }}
                  search={{ tab: "replay", round: focus.round }}
                  className="inline-flex min-h-9 items-center text-sm font-medium text-primary hover:underline"
                  data-route-replay
                >
                  {t("mv.replay")}
                </Link>
              </div>
            ) : null}
          </ChartCard>
        ) : (
          <ChartCard
            title={t("vgl71.presence.panel")}
            subtitle={fill(t("vgl71.presence.panel.subtitle"), { n: presence.total })}
            icon="target"
            className="lg:sticky lg:top-4"
            showDemoTag={false}
          >
            <div className="mb-4 space-y-1.5" data-presence-sides>
              {(["CT", "T"] as const).map((s) => {
                const all = presence.bySide.CT + presence.bySide.T;
                return (
                  <div key={s} className="text-xs">
                    <div className="flex justify-between font-mono">
                      <span className={s === "CT" ? "text-side-ct" : "text-side-t"}>
                        {t(`tr.side.${s}` as TranslationKey)}
                      </span>
                      <span className="text-muted-foreground">{presence.bySide[s]}</span>
                    </div>
                    <span
                      aria-hidden
                      className="mt-1 block h-1 overflow-hidden rounded-full bg-muted"
                    >
                      <span
                        className={cn(
                          "vgl-grow block h-full rounded-full",
                          s === "CT" ? "bg-side-ct" : "bg-side-t",
                        )}
                        style={{ width: `${all ? (presence.bySide[s] / all) * 100 : 0}%` }}
                      />
                    </span>
                  </div>
                );
              })}
            </div>
            {presence.cells.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("mv.empty")}</p>
            ) : (
              <ol className="space-y-1.5 text-sm" data-presence-list>
                {presence.cells.slice(0, 10).map((c) => (
                  <li
                    key={`${c.cx}|${c.cy}`}
                    className="rounded-md px-2 py-1.5"
                    data-presence-zone={sectorName(c.cx, c.cy)}
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="font-mono text-xs font-semibold text-foreground">
                        {fill(t("vglx.map.sector"), { zone: sectorName(c.cx, c.cy) })}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {fill(t("vgl71.presence.samples"), { n: c.samples })}
                      </span>
                    </span>
                    <span
                      aria-hidden
                      className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted"
                    >
                      <span
                        className="vgl-grow block h-full rounded-full bg-primary"
                        style={{ width: `${(c.samples / Math.max(1, presence.max)) * 100}%` }}
                      />
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </ChartCard>
        )}
      </div>
    </div>
  );
}
