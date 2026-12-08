/**
 * Meu Raio-X — CT vs TR face-off (VGL 6.0 finishing; operators composition 2026-12-02).
 *
 * Same numbers, same sources as before — nothing is recomputed here:
 *   - rounds per side and the side rating: `x.sides[side]` (xray-v1 observations);
 *   - rounds won / lost (+ without a recorded winner), kills, deaths, round win rate, kills per
 *     round and damage per round (+ partial-damage warning): `x.roundContext[side]`
 *     (round-context-v2), rates only when `rateStatus` is DERIVED, otherwise the
 *     insufficient-sample message; the version note below.
 *
 * Composition (Mission 2: operators-v3, cut out with a real alpha channel and centred on the split):
 * two tactical operators back to back in the middle — CT on the left facing LEFT,
 * TR on the right facing RIGHT (the asset is drawn that way and is never mirrored) — over a
 * map scene lit blue on the CT side and amber on the TR side, between two neon panels with cut
 * corners. No centre title: "CT vs TR" is already the card title. On wide screens the panels
 * overlap the scene's outer edges; below xl the scene sits on top and the panels follow, so
 * the art never covers a number.
 *
 * Motion: the operators rise in and the values appear once, when the card enters the viewport;
 * with prefers-reduced-motion everything is shown at once, statically.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

import { SideLogo } from "@/components/cs2/Cs2Art";
import { AGENT_ART, MAP_ASSETS } from "@/lib/cs2/assets";
import { GameIcon } from "@/components/common/GameIcon";
import { useI18n, type TranslationKey } from "@/i18n";
import type { XRayDiagnosis, XRayObservation } from "@/lib/diagnostics/xray";
import { NOT_AVAILABLE_MARK, fill, formatNumber } from "@/lib/format";
import type { SideSummary } from "@/lib/roundContext";
import { cn } from "@/lib/utils";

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

/** Cut corners on the inner side (towards the operators), like a HUD plate. */
const PLATE = {
  ct: "polygon(0 0, calc(100% - 2rem) 0, 100% 2rem, 100% calc(100% - 2rem), calc(100% - 2rem) 100%, 0 100%)",
  t: "polygon(2rem 0, 100% 0, 100% 100%, 2rem 100%, 0 calc(100% - 2rem), 0 2rem)",
} as const;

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
  const ct = side === "ct";
  return (
    <div
      className={cn(
        "relative h-full",
        ct
          ? "drop-shadow-[0_0_14px_color-mix(in_oklch,var(--side-ct)_45%,transparent)]"
          : "drop-shadow-[0_0_14px_color-mix(in_oklch,var(--side-t)_40%,transparent)]",
      )}
      data-xray-side-panel={side}
    >
      {/* Neon edge: a side-coloured plate with a 1.5 px darker plate inside it. */}
      <div
        className={cn("absolute inset-0", ct ? "bg-side-ct/80" : "bg-side-t/80")}
        style={{ clipPath: PLATE[side] }}
        aria-hidden
      />
      <div
        className={cn(
          "absolute inset-[1.5px]",
          ct
            ? "bg-[linear-gradient(160deg,color-mix(in_oklch,var(--side-ct)_14%,var(--background))_0%,color-mix(in_oklch,var(--background)_82%,transparent)_55%)]"
            : "bg-[linear-gradient(200deg,color-mix(in_oklch,var(--side-t)_13%,var(--background))_0%,color-mix(in_oklch,var(--background)_82%,transparent)_55%)]",
        )}
        style={{ clipPath: PLATE[side] }}
        aria-hidden
      />
      <div className={cn("relative p-4 sm:p-5", ct ? "md:pr-8" : "md:pl-8")}>
        <h3
          className={cn(
            "flex items-center gap-2.5 font-display text-base font-semibold uppercase tracking-wide sm:text-lg",
            ct ? "text-side-ct" : "text-side-t",
          )}
          data-faceoff-head={side}
        >
          <SideLogo side={S} className="size-9 shrink-0 sm:size-10" />
          <span>{t(ct ? "vgl6f.faceoff.ctName" : "vgl6f.faceoff.tName")}</span>
        </h3>
        <dl className="mt-3 space-y-0.5" data-xray-side-context={S}>
          {rows.map((r, i) => (
            <div
              key={r.key}
              className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-border/40 py-1.5 last:border-b-0"
              data-faceoff-row={r.key}
            >
              <dt className="text-sm text-muted-foreground">{r.label}</dt>
              <dd
                className={cn(
                  "font-mono text-base font-semibold tabular-nums text-foreground transition-[opacity,transform] duration-500 ease-out motion-reduce:transition-none",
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
    </div>
  );
}

/** Scene behind the operators: a real map's art, CT-blue on the left, amber on the right. */
function Stage({ entered }: { entered: boolean }) {
  const scene = MAP_ASSETS["de_inferno"]!.art;
  return (
    <div
      className="relative isolate h-60 w-full overflow-hidden rounded-xl sm:h-72 md:col-span-2 xl:col-span-1 xl:col-start-2 xl:row-start-1 xl:-mx-14 xl:h-auto xl:min-h-[24rem] xl:w-auto xl:overflow-visible xl:rounded-none"
      data-faceoff-stage
      aria-hidden
    >
      <div className="absolute inset-0 -z-10 overflow-hidden rounded-xl bg-background xl:[mask-image:linear-gradient(90deg,transparent,#000_10%,#000_90%,transparent)]">
        <img
          src={scene}
          alt=""
          decoding="async"
          className="absolute inset-0 size-full object-cover opacity-70 [filter:grayscale(1)_brightness(.5)_contrast(1.2)]"
        />
        {/* Mission 2: two equal halves with a sharp centre split — CT blue on the left, TR
            amber on the right — plus the top gradient (all widths) and the bottom fade. */}
        <div
          className="absolute inset-0 opacity-75 mix-blend-color bg-[linear-gradient(90deg,var(--side-ct)_0%,var(--side-ct)_50%,oklch(0.74_0.17_60)_50%,oklch(0.74_0.17_60)_100%)]"
          data-agent-light="both"
        />
        <div className="absolute inset-0 bg-[radial-gradient(45%_70%_at_25%_55%,color-mix(in_oklch,var(--side-ct)_42%,transparent),transparent_70%),radial-gradient(45%_70%_at_75%_55%,color-mix(in_oklch,oklch(0.74_0.17_60)_40%,transparent),transparent_70%)]" />
        <div
          className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[linear-gradient(180deg,transparent,color-mix(in_oklch,var(--foreground)_35%,transparent)_30%,color-mix(in_oklch,var(--foreground)_35%,transparent)_70%,transparent)]"
          data-faceoff-split
        />
        <div
          className="absolute inset-x-0 top-0 h-2/5 bg-[linear-gradient(180deg,var(--background)_0%,color-mix(in_oklch,var(--background)_55%,transparent)_45%,transparent_100%)]"
          data-faceoff-top-gradient
        />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,transparent_45%,var(--background)_100%)]" />
        <div className="vgl-grid absolute inset-0 opacity-40" />
      </div>
      <span className="sr-only" data-agent="CT" />
      <span className="sr-only" data-agent="T" />
      <img
        src={AGENT_ART.operators}
        srcSet={`${AGENT_ART.operatorsSmall} 505w, ${AGENT_ART.operators} 1010w`}
        sizes="(min-width: 1280px) 40rem, 92vw"
        width={1010}
        height={672}
        alt=""
        decoding="async"
        data-faceoff-operators
        className={cn(
          "absolute inset-x-0 bottom-0 h-[96%] w-full object-contain object-bottom [mask-image:linear-gradient(180deg,#000_78%,transparent),linear-gradient(90deg,transparent,#000_4%,#000_96%,transparent)] [mask-composite:intersect] transition-[opacity,translate] duration-700 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none xl:h-[94%]",
          entered ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0",
        )}
      />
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
  const phase = usePlayOnce(section);
  const ct = useSideRows(x, "ct", renderRating);
  const tr = useSideRows(x, "t", renderRating);
  const entered = phase !== "idle";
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
          className="flex items-center gap-1.5 rounded-md border border-border bg-background/60 px-2.5 py-1 font-mono text-xs text-muted-foreground"
          data-faceoff-base
        >
          <GameIcon name="rounds" className="size-3.5 text-context" />
          {fill(t("vgl6f.faceoff.base"), { n: x.sample.matches })}
        </p>
      </header>

      <div
        className="relative mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-[minmax(16rem,22rem)_minmax(24rem,1fr)_minmax(16rem,22rem)] xl:gap-0"
        data-faceoff-grid
      >
        <Stage entered={entered} />
        <div className="relative z-10 xl:col-start-1 xl:row-start-1">
          <SidePanel side="ct" rows={ct.rows} message={ct.message} phase={phase} />
        </div>
        <div className="relative z-10 xl:col-start-3 xl:row-start-1">
          <SidePanel side="t" rows={tr.rows} message={tr.message} phase={phase} />
        </div>
      </div>

      {rc ? (
        <p className="mt-4 text-xs text-muted-foreground" data-xray-round-context-note>
          {fill(t("xray.roundContext.note"), { version: rc.version })}
        </p>
      ) : null}
    </section>
  );
}
