/**
 * UX-1.6 / R-14 — Player DNA radar, alternative A (Doc. 5, round-2 composition; Doc. 2 §14).
 *
 * - Every dimension is always an axis (fixed, documented order: the catalogue order), so the
 *   area never changes because a dimension went missing.
 * - An axis with a value has a vertex; an axis without one (no sample / not measured) is dashed,
 *   has no vertex, and the lime fill only covers the sectors between two axes with a value.
 * - Grid at 25 / 50 / 75 / 100, one polygon (the player), no colour of good or bad.
 * - Selecting an axis (pointer, keyboard) is the same selection as the dimension chips.
 *
 * Pure SVG (no chart library): the geometry is explicit and testable.
 */
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useI18n } from "@/i18n";
import { dnaLabelKey } from "@/lib/dna";
import { splitAxisLabel } from "@/lib/dnaAxisLabel";
import { cn } from "@/lib/utils";
import type { DnaDimension } from "@/types";

export interface RadarAxis {
  dimension: DnaDimension;
  /** 0–100 index, or null (no sample / not measured / in formation). */
  value: number | null;
  status: "MEASURED" | "NO_SAMPLE" | "NOT_MEASURED";
}

// Labels sit at R + 26 with up to ~12 characters on a line: 520 keeps them inside the box.
// VGL 5.2 (6): a larger web (R 140 → 172) so the radar fills its column instead of floating in
// empty space. Mission 2: R 172 → 196 and no width cap — the radar may reach the full column
// width; the bottom label still ends inside the 520 box (C + 222 + 2 lines + value ≈ 505).
const SIZE = 520;
const C = SIZE / 2;
const R = 196;
/** Side margin so left/right axis labels are never clipped by the viewBox (VGL 5.1). */
const PAD_X = 72;
const GRID = [25, 50, 75, 100];

export function axisPoint(i: number, n: number, radius: number): [number, number] {
  const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
  return [C + radius * Math.cos(a), C + radius * Math.sin(a)];
}

/** Sectors filled: consecutive axes that both carry a value (indices i, i+1 mod n). */
export function filledSectors(axes: Pick<RadarAxis, "value">[]): Array<[number, number]> {
  const n = axes.length;
  const out: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (axes[i]!.value !== null && axes[j]!.value !== null) out.push([i, j]);
  }
  return out;
}

/**
 * VGL 5.2 (6): "assemble" animation the first time the radar scrolls into view — the grid rings
 * expand, the axes extend from the centre, a radar sweep passes once, the lime area grows and
 * the vertices lock in. Off by default, skipped with prefers-reduced-motion and when the browser
 * has no IntersectionObserver; the radar is fully drawn in every other case.
 */
function useAssemble(enabled: boolean) {
  const ref = useRef<SVGSVGElement>(null);
  const [state, setState] = useState<"static" | "wait" | "play">("static");
  useEffect(() => {
    if (!enabled || typeof window === "undefined" || !("IntersectionObserver" in window)) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const el = ref.current;
    if (!el) return;
    setState("wait");
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setState("play");
          io.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [enabled]);
  return { ref, state };
}

export function DnaRadarA({
  axes,
  selected,
  onSelect,
  animate = false,
  fill = false,
}: {
  axes: RadarAxis[];
  selected: DnaDimension | null;
  /** Omit for a read-only radar (e.g. the public profile): axes are then not interactive. */
  onSelect?: ((d: DnaDimension) => void) | undefined;
  /** VGL 5.2: play the assemble animation when the radar first comes into view. */
  animate?: boolean;
  /** Mission 2 (/player-dna): use the whole column width (never beyond it). */
  fill?: boolean;
}) {
  const { t } = useI18n();
  const { ref, state } = useAssemble(animate);
  const origin = { transformOrigin: `${C}px ${C}px` } as CSSProperties;
  const n = axes.length;
  const pt = (i: number) => axisPoint(i, n, (R * (axes[i]!.value ?? 0)) / 100);
  const uid = useId().replace(/:/g, "");
  return (
    <svg
      ref={ref}
      viewBox={`${-PAD_X} 0 ${SIZE + 2 * PAD_X} ${SIZE}`}
      className={cn(
        "mx-auto block h-auto w-full",
        fill ? "max-w-full" : "max-w-[760px]",
        state !== "static" && "dna-radar-anim",
        state === "wait" && "dna-radar-wait",
      )}
      role="group"
      aria-label={t("real.dna.select")}
      data-dna-radar-a
      data-radar-anim={state}
    >
      {/* V-4: depth for the protagonist radar; a soft lime glow under the filled sectors. */}
      <defs>
        <radialGradient id={`${uid}-bg`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.08} />
          <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
        </radialGradient>
        <filter id={`${uid}-glow`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <circle cx={C} cy={C} r={R} fill={`url(#${uid}-bg)`} />
      {GRID.map((g, gi) => (
        <polygon
          key={g}
          className="dna-ra-ring"
          style={{ ...origin, "--i": gi } as CSSProperties}
          points={axes.map((_, i) => axisPoint(i, n, (R * g) / 100).join(",")).join(" ")}
          fill="none"
          stroke="var(--border)"
          strokeWidth={g === 100 ? 1.2 : 0.8}
        />
      ))}
      {/* Radar sweep: one pass during the assemble animation (decorative, hidden otherwise). */}
      {state !== "static" ? (
        <g aria-hidden className="dna-ra-sweep" style={origin}>
          <path
            d={`M${C},${C} L${C},${C - R} A${R},${R} 0 0 1 ${axisPoint(1, 10, R)[0]},${axisPoint(1, 10, R)[1]} Z`}
            fill="var(--chart-1)"
            fillOpacity={0.18}
          />
          <line x1={C} y1={C} x2={C} y2={C - R} stroke="var(--chart-1)" strokeWidth={1.5} />
        </g>
      ) : null}
      <g filter={`url(#${uid}-glow)`} data-radar-fill className="dna-ra-fill" style={origin}>
        {filledSectors(axes).map(([i, j]) => {
          const [x1, y1] = pt(i);
          const [x2, y2] = pt(j);
          return (
            <g key={`s${i}`} data-sector={`${i}-${j}`}>
              <polygon
                points={`${C},${C} ${x1},${y1} ${x2},${y2}`}
                fill="var(--chart-1)"
                fillOpacity={0.28}
                stroke="none"
              />
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--chart-1)" strokeWidth={2} />
            </g>
          );
        })}
      </g>
      {axes.map((a, i) => {
        const [ex, ey] = axisPoint(i, n, R);
        const empty = a.value === null;
        const isSel = selected === a.dimension;
        const [lx, ly] = axisPoint(i, n, R + 26);
        const label = t(dnaLabelKey(a.dimension));
        const lines = splitAxisLabel(label);
        const anchor = Math.abs(lx - C) < 8 ? "middle" : lx > C ? "start" : "end";
        const statusKey = a.status === "MEASURED" ? "NO_SAMPLE" : a.status;
        const statusText = empty ? t(`real.dna.status.${statusKey}`) : null;
        // VGL 5.1: the axis shows the short status; the full sentence stays in the
        // accessible name and in the native tooltip (<title>).
        const statusShort = empty ? t(`real.dna.statusShort.${statusKey}`) : null;
        return (
          <g
            key={a.dimension}
            data-axis={a.dimension}
            data-axis-empty={empty ? a.status : undefined}
            aria-label={`${label}: ${empty ? statusText : `${a.value} / 100`}`}
            {...(onSelect
              ? {
                  role: "button",
                  tabIndex: 0,
                  "aria-pressed": isSel,
                  onClick: () => onSelect(a.dimension),
                  onKeyDown: (e: KeyboardEvent) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelect(a.dimension);
                    }
                  },
                }
              : { role: "img" })}
            className={cn(
              onSelect && "cursor-pointer",
              "outline-none [&:focus-visible>text]:underline",
            )}
          >
            <title>{`${label}: ${empty ? statusText : `${a.value} / 100`}`}</title>
            <line
              className="dna-ra-axis"
              style={{ ...origin, "--i": i } as CSSProperties}
              x1={C}
              y1={C}
              x2={ex}
              y2={ey}
              stroke={isSel ? "var(--chart-1)" : "var(--border)"}
              strokeWidth={isSel ? 1.6 : 1}
              strokeDasharray={empty ? "4 4" : undefined}
            />
            {empty ? null : (
              <circle
                className="dna-ra-dot"
                style={{ "--i": i } as CSSProperties}
                cx={pt(i)[0]}
                cy={pt(i)[1]}
                r={isSel ? 5 : 3.5}
                fill="var(--chart-1)"
                stroke="var(--background)"
                strokeWidth={1.5}
              />
            )}
            {/* Generous hit area around the label (≥ 44 px on a 375 px screen). */}
            <circle cx={lx} cy={ly} r={30} fill="transparent" />
            <text
              className="dna-ra-label"
              style={{ "--i": i } as CSSProperties}
              x={lx}
              y={ly - (lines.length - 1) * 7 - 4}
              textAnchor={anchor}
              fontSize={14}
              fill={isSel ? "var(--foreground)" : "var(--muted-foreground)"}
              fontWeight={isSel ? 600 : 400}
            >
              {lines.map((line, k) => (
                <tspan key={k} x={lx} dy={k === 0 ? 0 : 15}>
                  {line}
                </tspan>
              ))}
              <tspan x={lx} dy={15} fontSize={13} className={cn(empty && "italic")}>
                {empty ? statusShort : String(a.value)}
              </tspan>
            </text>
          </g>
        );
      })}
    </svg>
  );
}
