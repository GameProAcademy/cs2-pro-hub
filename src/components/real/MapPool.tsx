/**
 * Visual Game Language: the player's map pool — the maps of the matches already listed for them,
 * with how many matches each has. A plain count of existing rows: no rate, no score, no ranking.
 * Matches without an identified map are reported apart and never assigned to a map.
 */
import { Link } from "@tanstack/react-router";
import type { CSSProperties } from "react";

import { ChartCard } from "@/components/common/ChartCard";
import { MapTile } from "@/components/common/GameVisuals";
import { MapArt } from "@/components/cs2/Cs2Art";
import { useT } from "@/i18n";
import { fill } from "@/lib/format";

export interface MapPoolEntry {
  map: string;
  matches: number;
}

export function mapPool(rows: ReadonlyArray<{ map: string | null }>): {
  entries: MapPoolEntry[];
  unknown: number;
} {
  const counts = new Map<string, number>();
  let unknown = 0;
  for (const r of rows) {
    if (!r.map) {
      unknown += 1;
      continue;
    }
    counts.set(r.map, (counts.get(r.map) ?? 0) + 1);
  }
  const entries = [...counts.entries()]
    .map(([map, matches]) => ({ map, matches }))
    .sort((a, b) => b.matches - a.matches || a.map.localeCompare(b.map));
  return { entries, unknown };
}

export function MapPoolCard({
  rows,
  compact = false,
  className,
}: {
  rows: ReadonlyArray<{ map: string | null }>;
  /** VGL 5.3: half-width placement (profile) — two map tiles per row. */
  compact?: boolean;
  className?: string;
}) {
  const t = useT();
  const { entries, unknown } = mapPool(rows);
  if (entries.length === 0) return null;
  return (
    <ChartCard
      showDemoTag={false}
      icon="map"
      title={t("vgl.mapPool.title")}
      subtitle={t("vgl.mapPool.subtitle")}
      className={className}
    >
      <ul
        className={
          compact
            ? "grid gap-3 sm:grid-cols-2"
            : "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        }
        data-map-pool
      >
        {entries.map((e, i) => (
          <li key={e.map} className="vgl-rise" style={{ "--vgl-i": i } as CSSProperties}>
            <Link
              to="/maps"
              className="vgl-lift block overflow-hidden rounded-xl border border-border hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-map-pool-entry={e.map}
            >
              <MapArt
                map={e.map}
                className="flex min-h-16 items-center justify-between gap-3 px-3 py-2.5"
              >
                <MapTile map={e.map} size="md" showName />
                <span className="shrink-0 rounded-md bg-background/80 px-2 py-0.5 font-mono text-sm tabular-nums text-foreground">
                  {fill(t("vgl.mapPool.matches"), { n: e.matches })}
                </span>
              </MapArt>
            </Link>
          </li>
        ))}
      </ul>
      {unknown > 0 ? (
        <p className="mt-3 text-xs text-muted-foreground" data-map-pool-unknown={unknown}>
          {fill(t("vgl.mapPool.unknown"), { n: unknown })}
        </p>
      ) : null}
    </ChartCard>
  );
}
