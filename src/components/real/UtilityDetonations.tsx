/**
 * VGL 7.0 — Utility Intelligence: the caller's own grenade DETONATION points in one match
 * (`cs2.utility-detonations.v1`). Points only — the data has no flight path, so none is drawn.
 * Each point opens the 2D replay at its round and tick.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { ChartCard } from "@/components/common/ChartCard";
import { ErrorState, LoadingState } from "@/components/common/States";
import { useT, type TranslationKey } from "@/i18n";
import { fill } from "@/lib/format";
import { getMatchDetonations, type DetonationsResponse } from "@/lib/replay.functions";
import { RADAR_SIZE, type MapLevel } from "@/lib/spatial/maps";
import type { DetonationPoint, DetonationType } from "@/lib/spatial/movement";
import { radarAsset } from "@/lib/spatial/radarAssets";

const COLOR: Record<DetonationType, string> = {
  flash: "#f5f5f4",
  smoke: "#a8a29e",
  he: "#ef4444",
  incendiary: "#f97316",
};

export function UtilityDetonationsPanel({ matchId }: { matchId: string }) {
  const t = useT();
  const q = useQuery<DetonationsResponse>({
    queryKey: ["player", "detonations", matchId],
    queryFn: () => getMatchDetonations({ data: { matchId } }),
  });
  const [type, setType] = useState<DetonationType | "ALL">("ALL");
  const [side, setSide] = useState<"ALL" | "T" | "CT">("ALL");
  const [level, setLevel] = useState<MapLevel>("default");
  const [picked, setPicked] = useState<DetonationPoint | null>(null);
  const d = q.data?.status === "OK" ? q.data.detonations : null;
  const levels = useMemo(() => [...new Set((d?.points ?? []).map((p) => p.level))].sort(), [d]);
  if (q.isPending) return <LoadingState />;
  if (q.isError || !q.data)
    return (
      <ErrorState
        title={t("real.error.title")}
        description={t("real.error.description")}
        onRetry={() => void q.refetch()}
      />
    );
  if (!d)
    return (
      <p className="text-sm text-muted-foreground" data-detonations-status={q.data.status}>
        {t(`replay.state.${q.data.status}.title` as TranslationKey)}
      </p>
    );
  const lvl = levels.includes(level) ? level : (levels[0] ?? "default");
  const pts = d.points.filter(
    (p) =>
      p.level === lvl && (type === "ALL" || p.type === type) && (side === "ALL" || p.side === side),
  );
  const bg = radarAsset(d.map, lvl);
  const selectClass =
    "h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground";
  return (
    <ChartCard
      title={t("ud.title")}
      subtitle={fill(t("ud.coverage"), {
        drawn: d.points.length,
        thrown: d.coverage.thrown,
        missing: d.coverage.thrown - d.coverage.withPosition,
      })}
      showDemoTag={false}
    >
      <div className="space-y-3" data-utility-detonations>
        <p className="text-sm text-muted-foreground">{t("ud.subtitle")}</p>
        <div className="flex flex-wrap items-end gap-3 text-xs text-muted-foreground">
          <label className="flex flex-col gap-1">
            <span className="font-mono uppercase tracking-[0.12em]">{t("ud.type")}</span>
            <select
              className={selectClass}
              value={type}
              onChange={(e) => setType(e.target.value as DetonationType | "ALL")}
            >
              <option value="ALL">{t("ud.type.all")}</option>
              {(["flash", "smoke", "he", "incendiary"] as const).map((k) => (
                <option key={k} value={k}>
                  {t(`tr.marker.${k}` as TranslationKey)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-mono uppercase tracking-[0.12em]">{t("mv.side")}</span>
            <select
              className={selectClass}
              value={side}
              onChange={(e) => setSide(e.target.value as "ALL" | "T" | "CT")}
            >
              <option value="ALL">{t("mv.side.all")}</option>
              <option value="CT">{t("tr.side.CT")}</option>
              <option value="T">{t("tr.side.T")}</option>
            </select>
          </label>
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
        </div>
        <svg
          viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}
          className="mx-auto aspect-square w-full max-w-[720px] rounded-lg border border-border bg-secondary/40"
          role="img"
          aria-label={t("ud.title")}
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
          {pts.map((p) => (
            <circle
              key={p.id}
              cx={p.x}
              cy={p.y}
              r={picked?.id === p.id ? 16 : 11}
              fill={COLOR[p.type]}
              fillOpacity={0.85}
              stroke={
                p.side === "CT" ? "var(--side-ct)" : p.side === "T" ? "var(--side-t)" : "black"
              }
              strokeWidth={4}
              className="cursor-pointer"
              onClick={() => setPicked(p)}
              data-detonation={p.type}
            >
              <title>{`${t(`tr.marker.${p.type}` as TranslationKey)} · ${fill(t("rounds.roundN"), { n: p.round })} · tick ${p.tick}`}</title>
            </circle>
          ))}
        </svg>
        {pts.length === 0 ? <p className="text-sm text-muted-foreground">{t("ud.empty")}</p> : null}
        {picked ? (
          <Link
            to="/replay"
            search={{ matchId, round: picked.round, tick: picked.tick }}
            className="inline-flex min-h-9 items-center text-sm font-medium text-primary hover:underline"
            data-detonation-open
          >
            {`${t(`tr.marker.${picked.type}` as TranslationKey)} · ${fill(t("ud.open"), { n: picked.round })}`}
          </Link>
        ) : pts.length ? (
          <p className="text-xs text-muted-foreground">{t("ud.pick")}</p>
        ) : null}
      </div>
    </ChartCard>
  );
}
