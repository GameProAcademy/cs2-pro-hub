/**
 * VGL 6.0 finishing — Meu Raio-X: CT vs TR face-off (replaces the "Lados CT e TR" card).
 *
 * Same numbers, same sources as the card it replaces — nothing is recomputed here:
 *   - rounds per side and the side rating: `x.sides[side]` (xray-v1 observations);
 *   - rounds won / lost (+ without a recorded winner), kills, deaths, round win rate, kills per
 *     round and damage per round (+ partial-damage warning): `x.roundContext[side]`
 *     (round-context-v2), rates only when `rateStatus` is DERIVED, otherwise the
 *     insufficient-sample message; the version note below.
 *
 * Motion: the CT agent enters from the left and the TR agent from the right, a short impact
 * glow marks the meeting, then connector lines run from each agent to EACH of its indicators
 * (measured from the real layout) and the values appear. It plays once, when the card enters
 * the viewport; with prefers-reduced-motion everything is shown at once, statically.
 * Lines are drawn only where they cannot cross text: per indicator in the 3-column layout (xl),
 * to each panel header in the 2-column layout (sm–lg), none in the single column.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { SideLogo } from "@/components/cs2/Cs2Art";
import { GameIcon } from "@/components/common/GameIcon";
import { SideBadge } from "@/components/common/VisualBadges";
import { useI18n, type TranslationKey } from "@/i18n";
import type { XRayDiagnosis, XRayObservation } from "@/lib/diagnostics/xray";
import { NOT_AVAILABLE_MARK, fill, formatNumber } from "@/lib/format";
import type { SideSummary } from "@/lib/roundContext";
import { cn } from "@/lib/utils";

import { AgentSilhouette } from "./AgentSilhouette";

type SideKey = "ct" | "t";
interface Row {
  key: string;
  label: string;
  value: ReactNode;
  note?: ReactNode;
}

function useSideRows(
  x: XRayDiagnosis,
  side: SideKey,
  renderRating: (o: XRayObservation) => ReactNode,
): { rows: Row[]; message: string | null } {
  const { t, intlTag } = useI18n();
  const n = (v: number, d = 0) => formatNumber(v, intlTag, d);
  const rows: Row[] = [
    {
      key: "rounds",
      label: t("vgl6f.faceoff.rounds"),
      value:
        x.sides[side].rounds === null
          ? NOT_AVAILABLE_MARK
          : fill(t("xray.sides.rounds"), { n: n(x.sides[side].rounds as number) }),
    },
    {
      key: "rating",
      label: t(`xray.metric.${side === "ct" ? "ctRating" : "tRating"}` as TranslationKey),
      value: renderRating(x.sides[side].rating),
    },
  ];
  const rc = x.roundContext && x.roundContext.status === "OBSERVED" ? x.roundContext : null;
  if (!rc) return { rows, message: null };
  const s: SideSummary = rc[side];
  rows.push(
    {
      key: "won",
      label: t("vgl6f.faceoff.won"),
      value: n(s.roundsWon),
      note: s.roundsOutcomeUnknown
        ? fill(t("xray.roundContext.outcomeUnknown"), { n: n(s.roundsOutcomeUnknown) })
        : null,
    },
    { key: "lost", label: t("vgl6f.faceoff.lost"), value: n(s.roundsLost) },
  );
  const rates = s.rateStatus === "DERIVED";
  if (rates)
    rows.push({
      key: "winRate",
      label: t("xray.roundContext.winRate"),
      value: s.roundWinRate === null ? NOT_AVAILABLE_MARK : `${n(s.roundWinRate, 1)}%`,
    });
  rows.push(
    { key: "kills", label: t("vgl6f.faceoff.kills"), value: n(s.kills) },
    { key: "deaths", label: t("vgl6f.faceoff.deaths"), value: n(s.deaths) },
  );
  if (rates)
    rows.push(
      {
        key: "kpr",
        label: t("xray.roundContext.kpr"),
        value: s.killsPerRound === null ? NOT_AVAILABLE_MARK : n(s.killsPerRound, 2),
      },
      {
        key: "adr",
        label: t("xray.roundContext.adr"),
        value: s.damagePerRound === null ? NOT_AVAILABLE_MARK : n(s.damagePerRound, 1),
        note:
          s.damagePerRound !== null && s.damagePartialRounds > 0 ? (
            <span className="text-warning" data-adr-partial="true">
              {fill(t("adr.partialRounds"), { n: s.damagePartialRounds })}
            </span>
          ) : null,
      },
    );
  return {
    rows,
    message: rates
      ? null
      : fill(t("xray.roundContext.insufficient"), { n: n(s.rounds), min: n(rc.minRoundsForRates) }),
  };
}

type Phase = "idle" | "enter" | "lines" | "done";

function usePlayOnce(ref: React.RefObject<HTMLElement | null>) {
  const [phase, setPhase] = useState<Phase>("idle");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || typeof IntersectionObserver === "undefined") {
      setPhase("done");
      return;
    }
    const timers: number[] = [];
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect(); // plays once: scrolling back and forth never restarts it
        setPhase("enter");
        timers.push(window.setTimeout(() => setPhase("lines"), 750));
        timers.push(window.setTimeout(() => setPhase("done"), 1500));
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    // Safety: the values must never stay hidden (e.g. an observer that never reports in a
    // background tab): once the page is visible, play after a short delay regardless.
    const fallback = () => {
      if (document.visibilityState !== "visible") return;
      timers.push(
        window.setTimeout(() => {
          io.disconnect();
          setPhase((p) => (p === "idle" ? "done" : p));
        }, 2500),
      );
    };
    fallback();
    document.addEventListener("visibilitychange", fallback);
    return () => {
      document.removeEventListener("visibilitychange", fallback);
      io.disconnect();
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [ref]);
  return phase;
}

interface Link {
  id: string;
  side: SideKey;
  d: string;
  end: { x: number; y: number };
  i: number;
}

/** Paths from each agent to each of its indicators (or panel headers), from real positions. */
function useLinks(wrap: React.RefObject<HTMLDivElement | null>, deps: unknown[]) {
  const [links, setLinks] = useState<{ w: number; h: number; items: Link[] }>({
    w: 0,
    h: 0,
    items: [],
  });
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const compute = () => {
      const box = el.getBoundingClientRect();
      // The layout the CSS actually produced decides where lines may go (never a guessed width):
      // 3 columns → one line per indicator; 2 columns → one line per panel header; 1 → none.
      const columns = getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length;
      const wide = columns >= 3;
      const medium = columns === 2;
      const items: Link[] = [];
      if (wide || medium) {
        for (const side of ["ct", "t"] as const) {
          const anchor = el.querySelector<HTMLElement>(`[data-faceoff-anchor="${side}"]`);
          if (!anchor) continue;
          const a = anchor.getBoundingClientRect();
          const sx = a.left + a.width / 2 - box.left;
          const sy = a.top + a.height / 2 - box.top;
          const targets = wide
            ? [...el.querySelectorAll<HTMLElement>(`[data-faceoff-port="${side}"]`)]
            : [...el.querySelectorAll<HTMLElement>(`[data-faceoff-head="${side}"]`)];
          targets.forEach((tEl, i) => {
            const r = tEl.getBoundingClientRect();
            const ex = wide
              ? (side === "ct" ? r.right : r.left) - box.left
              : r.left + r.width / 2 - box.left;
            const ey = wide ? r.top + r.height / 2 - box.top : r.top - box.top;
            const d = wide
              ? `M${sx},${sy} C${(sx + ex) / 2},${sy} ${(sx + ex) / 2},${ey} ${ex},${ey}`
              : `M${sx},${sy} C${sx},${(sy + ey) / 2} ${ex},${(sy + ey) / 2} ${ex},${ey}`;
            items.push({ id: `${side}-${i}`, side, d, end: { x: ex, y: ey }, i });
          });
        }
      }
      setLinks({ w: box.width, h: box.height, items });
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return links;
}

function SidePanel({
  side,
  rows,
  message,
  phase,
}: {
  side: SideKey;
  rows: Row[];
  message: string | null;
  phase: Phase;
}) {
  const { t } = useI18n();
  const S = side === "ct" ? "CT" : "T";
  const shown = phase === "done";
  return (
    <div
      className={cn(
        "relative rounded-lg border bg-background/60 p-3 backdrop-blur-sm sm:p-4",
        side === "ct" ? "border-side-ct/35" : "border-side-t/35",
      )}
      data-xray-side-panel={side}
    >
      <div
        className={cn(
          "absolute inset-x-0 top-0 h-0.5 rounded-t-lg",
          side === "ct" ? "bg-side-ct" : "bg-side-t",
        )}
        data-faceoff-head={side}
        aria-hidden
      />
      <h3 className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
        <SideBadge side={S} />
        <span>{t(side === "ct" ? "vgl6f.faceoff.ctName" : "vgl6f.faceoff.tName")}</span>
      </h3>
      <dl className="mt-3 space-y-1.5" data-xray-side-context={S}>
        {rows.map((r, i) => (
          <div
            key={r.key}
            className="relative flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-sm px-1.5 py-1 text-sm"
            data-faceoff-row={r.key}
          >
            <span
              className={cn(
                "absolute top-1/2 size-1.5 -translate-y-1/2 rounded-full",
                side === "ct" ? "-right-[3px] bg-side-ct" : "-left-[3px] bg-side-t",
              )}
              data-faceoff-port={side}
              aria-hidden
            />
            <dt className="text-xs text-muted-foreground">{r.label}</dt>
            <dd
              className={cn(
                "font-mono text-foreground transition-[opacity,transform] duration-500 ease-out motion-reduce:transition-none",
                shown ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
              )}
              style={{ transitionDelay: shown ? `${i * 55}ms` : "0ms" }}
            >
              {r.value}
            </dd>
            {r.note ? (
              <dd className="w-full text-right text-xs text-muted-foreground">{r.note}</dd>
            ) : null}
          </div>
        ))}
      </dl>
      {message ? (
        <p className="mt-2 text-xs text-muted-foreground" data-xray-side-insufficient={S}>
          {message}
        </p>
      ) : null}
    </div>
  );
}

export function SidesFaceoff({
  x,
  renderRating,
}: {
  x: XRayDiagnosis;
  renderRating: (o: XRayObservation) => ReactNode;
}) {
  const { t } = useI18n();
  const section = useRef<HTMLElement | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const phase = usePlayOnce(section);
  const ct = useSideRows(x, "ct", renderRating);
  const tr = useSideRows(x, "t", renderRating);
  const links = useLinks(wrap, [ct.rows.length, tr.rows.length]);
  const entered = phase !== "idle";
  const lines = phase === "lines" || phase === "done";
  const rc = x.roundContext && x.roundContext.status === "OBSERVED" ? x.roundContext : null;

  return (
    <section
      ref={section}
      aria-labelledby="xray-faceoff-title"
      className="surface-panel vgl-grid relative isolate overflow-hidden rounded-2xl border border-border p-4 sm:p-6"
      data-xray-sides
      data-faceoff-phase={phase}
    >
      {/* Side-coloured atmosphere: CT light from the left, TR light from the right. */}
      <div
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_80%_at_0%_40%,color-mix(in_oklch,var(--side-ct)_16%,transparent),transparent_70%),radial-gradient(60%_80%_at_100%_40%,color-mix(in_oklch,var(--side-t)_14%,transparent),transparent_70%)]"
        aria-hidden
      />
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2
            id="xray-faceoff-title"
            className="flex items-center gap-2 font-display text-xl font-semibold uppercase tracking-wide sm:text-2xl"
          >
            <span className="text-side-ct">CT</span>
            <span className="font-mono text-sm text-muted-foreground">vs</span>
            <span className="text-side-t">TR</span>
            <span className="sr-only">— {t("xray.sides.title")}</span>
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            {t("xray.sides.description")}
          </p>
        </div>
        <p
          className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground"
          data-faceoff-base
        >
          <GameIcon name="rounds" className="size-3.5 text-context" />
          {fill(t("vgl6f.faceoff.base"), { n: x.sample.matches })}
        </p>
      </header>

      <div
        ref={wrap}
        className="relative mt-5 grid items-center gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(15rem,20rem)_minmax(0,1fr)]"
        data-faceoff-grid
      >
        {/* Stage: on top on small screens, in the middle on wide ones. */}
        <div
          className="relative flex h-44 w-full max-w-xs items-end justify-center justify-self-center sm:col-span-2 sm:h-52 xl:col-span-1 xl:col-start-2 xl:row-start-1 xl:h-72 xl:max-w-none"
          data-faceoff-stage
          aria-hidden
        >
          <SideLogo side="CT" className="absolute left-0 top-2 size-16 opacity-20 sm:size-20" />
          <SideLogo side="T" className="absolute right-0 top-2 size-16 opacity-20 sm:size-20" />
          <div
            className={cn(
              "relative h-full w-1/2 transition-[transform,opacity] duration-700 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none",
              entered ? "translate-x-[8%] opacity-100" : "-translate-x-[70%] opacity-0",
            )}
            data-faceoff-agent="ct"
          >
            <AgentSilhouette
              side="CT"
              className="absolute bottom-0 right-0 h-full w-auto drop-shadow-[0_0_18px_color-mix(in_oklch,var(--side-ct)_45%,transparent)]"
            />
          </div>
          <div
            className={cn(
              "relative h-full w-1/2 transition-[transform,opacity] duration-700 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none",
              entered ? "-translate-x-[8%] opacity-100" : "translate-x-[70%] opacity-0",
            )}
            data-faceoff-agent="t"
          >
            <AgentSilhouette
              side="T"
              className="absolute bottom-0 left-0 h-full w-auto -scale-x-100 drop-shadow-[0_0_18px_color-mix(in_oklch,var(--side-t)_40%,transparent)]"
            />
          </div>
          {/* Line origins at the agents' final chest position (the stage itself never moves). */}
          <span data-faceoff-anchor="ct" className="absolute left-[30%] top-[62%] size-0" />
          <span data-faceoff-anchor="t" className="absolute right-[30%] top-[62%] size-0" />
          {/* Impact: a short glow where the two meet. */}
          <span
            className={cn(
              "pointer-events-none absolute left-1/2 top-1/2 size-28 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,color-mix(in_oklch,var(--primary)_55%,transparent),transparent_65%)] transition-[opacity,transform] duration-500 motion-reduce:transition-none",
              phase === "lines" ? "scale-110 opacity-90" : "scale-50 opacity-0",
            )}
          />
          <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-sm border border-border bg-background/80 px-2 py-0.5 font-mono text-xs uppercase tracking-[0.3em] text-muted-foreground">
            vs
          </span>
        </div>

        <div className="xl:col-start-1 xl:row-start-1">
          <SidePanel side="ct" rows={ct.rows} message={ct.message} phase={phase} />
        </div>
        <div className="xl:col-start-3 xl:row-start-1">
          <SidePanel side="t" rows={tr.rows} message={tr.message} phase={phase} />
        </div>

        {/* Connectors: measured from the agents to the indicators; drawn once. */}
        {links.items.length ? (
          <svg
            className="pointer-events-none absolute inset-0 overflow-visible"
            width={links.w}
            height={links.h}
            viewBox={`0 0 ${links.w} ${links.h}`}
            aria-hidden
            data-faceoff-lines={links.items.length}
          >
            {links.items.map((l) => (
              <g key={l.id} className={l.side === "ct" ? "text-side-ct" : "text-side-t"}>
                <path
                  d={l.d}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.25}
                  strokeOpacity={0.55}
                  pathLength={1}
                  strokeDasharray={1}
                  strokeDashoffset={lines ? 0 : 1}
                  style={{
                    transition: "stroke-dashoffset 650ms cubic-bezier(.4,0,.2,1)",
                    transitionDelay: lines ? `${l.i * 45}ms` : "0ms",
                  }}
                  className="motion-reduce:!transition-none"
                />
              </g>
            ))}
          </svg>
        ) : null}
      </div>

      {rc ? (
        <p className="mt-4 text-xs text-muted-foreground" data-xray-round-context-note>
          {fill(t("xray.roundContext.note"), { version: rc.version })}
        </p>
      ) : null}
    </section>
  );
}
