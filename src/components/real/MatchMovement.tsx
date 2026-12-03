/**
 * VGL 7.0 — Tactical Map: the caller's observed movement in ONE match (`cs2.match-movement.v1`).
 * Shown in the Match Room "Map" tab under the existing kill/death heatmap (which is unchanged).
 * Routes per round (side-coloured, gaps kept) or sampled presence (alive position reads per cell,
 * by real side). Multi-level maps show one level at a time.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { ChartCard } from "@/components/common/ChartCard";
import { ErrorState, LoadingState } from "@/components/common/States";
import { useT, type TranslationKey } from "@/i18n";
import { fill } from "@/lib/format";
import { getMatchMovement, type MovementResponse } from "@/lib/replay.functions";
import { RADAR_SIZE, type MapLevel } from "@/lib/spatial/maps";
import { radarAsset } from "@/lib/spatial/radarAssets";
import { cn } from "@/lib/utils";

type Side = "ALL" | "T" | "CT";

export function MatchMovementPanel({ matchId }: { matchId: string }) {
  const t = useT();
  const q = useQuery<MovementResponse>({
    queryKey: ["player", "movement", matchId],
    queryFn: () => getMatchMovement({ data: { matchId } }),
  });
  const [view, setView] = useState<"routes" | "presence">("routes");
  const [side, setSide] = useState<Side>("ALL");
  const [round, setRound] = useState<number | "ALL">("ALL");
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
      <p className="text-sm text-muted-foreground" data-movement-status={status}>
        {t(`replay.state.${status}.title` as TranslationKey)}
      </p>
    );
  }
  const lvl = levels.includes(level) ? level : (levels[0] ?? "default");
  const routes = m.routes.filter(
    (r) => (side === "ALL" || r.side === side) && (round === "ALL" || r.round === round),
  );
  const cells = m.presence.filter((c) => c.level === lvl && (side === "ALL" || c.side === side));
  const merged = new Map<string, number>();
  for (const c of cells)
    merged.set(`${c.cx}|${c.cy}`, (merged.get(`${c.cx}|${c.cy}`) ?? 0) + c.samples);
  const max = Math.max(0, ...merged.values());
  const cell = RADAR_SIZE / m.grid;
  const bg = radarAsset(m.map, lvl);
  const step = m.routes[0]?.stepTicks ?? null;
  const selectClass =
    "h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground";

  return (
    <ChartCard
      title={t("mv.title")}
      subtitle={fill(t("mv.coverage"), {
        alive: m.coverage.aliveSamples,
        rounds: m.coverage.roundsWithOwnTrajectory,
        offFrame: m.coverage.offFrameSamples,
      })}
      showDemoTag={false}
    >
      <div className="space-y-3" data-match-movement={view}>
        <p className="text-sm text-muted-foreground">{t("mv.subtitle")}</p>
        <div className="flex flex-wrap items-end gap-3 text-xs text-muted-foreground">
          <label className="flex flex-col gap-1">
            <span className="font-mono uppercase tracking-[0.12em]">{t("mv.view")}</span>
            <select
              className={selectClass}
              value={view}
              onChange={(e) => setView(e.target.value as "routes" | "presence")}
            >
              <option value="routes">{t("mv.view.routes")}</option>
              <option value="presence">{t("mv.view.presence")}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-mono uppercase tracking-[0.12em]">{t("mv.side")}</span>
            <select
              className={selectClass}
              value={side}
              onChange={(e) => setSide(e.target.value as Side)}
            >
              <option value="ALL">{t("mv.side.all")}</option>
              <option value="CT">{t("tr.side.CT")}</option>
              <option value="T">{t("tr.side.T")}</option>
            </select>
          </label>
          {view === "routes" ? (
            <label className="flex flex-col gap-1">
              <span className="font-mono uppercase tracking-[0.12em]">{t("mv.round")}</span>
              <select
                className={selectClass}
                value={round}
                onChange={(e) =>
                  setRound(e.target.value === "ALL" ? "ALL" : Number(e.target.value))
                }
              >
                <option value="ALL">{t("mv.round.all")}</option>
                {m.routes.map((r) => (
                  <option
                    key={r.round}
                    value={r.round}
                  >{`${r.round} · ${t(`tr.side.${r.side}` as TranslationKey)}`}</option>
                ))}
              </select>
            </label>
          ) : null}
          {levels.length > 1 ? (
            <label className="flex flex-col gap-1">
              <span className="font-mono uppercase tracking-[0.12em]">{t("mv.level")}</span>
              <select
                className={selectClass}
                value={lvl}
                onChange={(e) => setLevel(e.target.value as MapLevel)}
              >
                {levels.map((l) => (
                  <option key={l} value={l}>
                    {t(l === "lower" ? "mv.level.lower" : "mv.level.default")}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {view === "routes" && round !== "ALL" ? (
            <Link
              to="/replay"
              search={{ matchId, round }}
              className="inline-flex min-h-9 items-center text-sm font-medium text-primary hover:underline"
            >
              {t("mv.replay")}
            </Link>
          ) : null}
        </div>
        <svg
          viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}
          className="mx-auto aspect-square w-full max-w-[720px] rounded-lg border border-border bg-secondary/40"
          role="img"
          aria-label={t(view === "routes" ? "mv.view.routes" : "mv.view.presence")}
        >
          {bg ? (
            <image
              href={bg.src}
              x={0}
              y={0}
              width={RADAR_SIZE}
              height={RADAR_SIZE}
              preserveAspectRatio="none"
            />
          ) : null}
          {view === "routes"
            ? routes.flatMap((r) =>
                r.lines
                  .filter((l) => l.level === lvl)
                  .map((l, i) => (
                    <polyline
                      key={`${r.round}-${i}`}
                      points={l.points.map(([x, y]) => `${x},${y}`).join(" ")}
                      fill="none"
                      className={r.side === "CT" ? "stroke-side-ct" : "stroke-side-t"}
                      strokeWidth={round === "ALL" ? 3 : 6}
                      strokeOpacity={round === "ALL" ? 0.55 : 0.9}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      data-route-round={r.round}
                    />
                  )),
              )
            : [...merged.entries()].map(([key, n]) => {
                const [cx, cy] = key.split("|").map(Number) as [number, number];
                return (
                  <rect
                    key={key}
                    x={cx * cell}
                    y={cy * cell}
                    width={cell}
                    height={cell}
                    className="fill-primary"
                    fillOpacity={0.15 + 0.7 * (n / Math.max(1, max))}
                    data-presence-cell={n}
                  >
                    <title>{String(n)}</title>
                  </rect>
                );
              })}
        </svg>
        {view === "routes" && routes.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("mv.empty")}</p>
        ) : null}
        {view === "presence" ? (
          <p className={cn("text-xs text-muted-foreground")} data-presence-note>
            {fill(t("mv.presence.note"), { step: step ?? "—" })}
            {max ? ` · ${fill(t("mv.max"), { n: max })}` : ""}
          </p>
        ) : null}
      </div>
    </ChartCard>
  );
}
