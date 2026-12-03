import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useRef } from "react";

import { MOTION, prefersReducedMotion, useInViewOnce } from "@/lib/ui/motion";
import type { TimeSeriesPoint } from "@/types";

export interface SeriesConfig {
  key: string;
  label: string;
  color?: string | undefined;
}

const PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];

const axisProps = {
  stroke: "var(--muted-foreground)",
  tick: { fill: "var(--muted-foreground)", fontSize: 12 },
  tickLine: false,
  axisLine: false,
} as const;

const tooltipStyle = {
  contentStyle: {
    background: "var(--popover)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    fontSize: 12,
    color: "var(--popover-foreground)",
  },
  labelStyle: { color: "var(--muted-foreground)", fontSize: 12 },
} as const;

/**
 * Reusable time-series chart. Data-source agnostic: pass any array of
 * `{ label, ...series }` points — mock now, database rows later.
 */
export function TrendChart({
  data,
  series,
  variant = "area",
  height = 240,
  domain,
  unit,
}: {
  data: TimeSeriesPoint[];
  series: SeriesConfig[];
  variant?: "area" | "line" | undefined;
  height?: number | undefined;
  domain?: [number | "auto", number | "auto"] | undefined;
  unit?: string | undefined;
}) {
  const showLegend = series.length > 1;
  // VGLX: one visual language for every trend — a single series is always the lime line with
  // a glow and a lime gradient under it; several series keep distinct lines (a legend names
  // them). The chart mounts when it scrolls into view, so its draw-in animation (left → right)
  // is actually seen; until then a placeholder of the same height holds the space.
  const area = variant === "area" || series.length === 1;
  const ref = useRef<HTMLDivElement | null>(null);
  const inView = useInViewOnce(ref, "0px 0px -10% 0px");
  const animate = !prefersReducedMotion();
  const anim = {
    isAnimationActive: animate,
    animationDuration: MOTION.chart,
    animationEasing: "ease-out" as const,
  };
  const color = (s: SeriesConfig, i: number) =>
    s.color ?? (series.length === 1 ? "var(--primary)" : PALETTE[i % PALETTE.length]);

  return (
    <div ref={ref} style={{ height }} className="vglx-glow w-full" data-trend-chart>
      {!inView ? (
        <div
          aria-hidden
          className="h-full w-full animate-pulse rounded-md bg-[linear-gradient(180deg,transparent,color-mix(in_oklab,var(--primary)_6%,transparent))] motion-reduce:animate-none"
          data-chart-placeholder
        />
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          {area ? (
            <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <defs>
                {series.map((s, i) => (
                  <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={color(s, i)} stopOpacity={0.42} />
                    <stop offset="65%" stopColor={color(s, i)} stopOpacity={0.1} />
                    <stop offset="100%" stopColor={color(s, i)} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid
                stroke="var(--border)"
                strokeOpacity={0.6}
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis
                {...axisProps}
                domain={domain ?? ["auto", "auto"]}
                {...(unit ? { unit } : {})}
                width={44}
              />
              <Tooltip
                {...tooltipStyle}
                cursor={{ stroke: "var(--primary)", strokeOpacity: 0.35, strokeDasharray: "3 3" }}
              />
              {showLegend ? <Legend wrapperStyle={{ fontSize: 12 }} /> : null}
              {series.map((s, i) => (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={color(s, i)}
                  strokeWidth={2.25}
                  fill={`url(#grad-${s.key})`}
                  dot={false}
                  activeDot={{
                    r: 5,
                    strokeWidth: 2,
                    stroke: "var(--background)",
                    fill: color(s, i),
                  }}
                  {...anim}
                />
              ))}
            </AreaChart>
          ) : (
            <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid
                stroke="var(--border)"
                strokeOpacity={0.6}
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis
                {...axisProps}
                domain={domain ?? ["auto", "auto"]}
                {...(unit ? { unit } : {})}
                width={44}
              />
              <Tooltip
                {...tooltipStyle}
                cursor={{ stroke: "var(--primary)", strokeOpacity: 0.35, strokeDasharray: "3 3" }}
              />
              {showLegend ? <Legend wrapperStyle={{ fontSize: 12 }} /> : null}
              {series.map((s, i) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={color(s, i)}
                  strokeWidth={2.25}
                  dot={false}
                  activeDot={{
                    r: 5,
                    strokeWidth: 2,
                    stroke: "var(--background)",
                    fill: color(s, i),
                  }}
                  {...anim}
                />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      )}
    </div>
  );
}
