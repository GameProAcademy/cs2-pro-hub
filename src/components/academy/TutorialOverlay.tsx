/**
 * GUIDED ACADEMY — the spotlight overlay. Finds the step's first VISIBLE target, cuts it out of
 * a dimmed layer (box-shadow), pulses a ring around it and places the instruction card next to
 * it (a bottom sheet on narrow screens). Missing target = centred card with a note; the tour
 * never blocks the page. Keyboard: → next, ← back, Esc closes the tutorial (the activation gate
 * is not here — closing a tutorial releases nothing).
 */
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { TutorialDefinition, TutorialStep } from "@/lib/academy/registry";
import { fill } from "@/lib/format";
import { cn } from "@/lib/utils";
import { isVisibleRect, placeCard, type Box } from "@/lib/academy/geometry";

export function findTarget(selectors: ReadonlyArray<string>): HTMLElement | null {
  for (const sel of selectors) {
    let nodes: NodeListOf<HTMLElement>;
    try {
      nodes = document.querySelectorAll<HTMLElement>(sel);
    } catch {
      continue;
    }
    for (const el of Array.from(nodes)) {
      if (el.closest("[data-tutorial-overlay]")) continue;
      const style = window.getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none") continue;
      if (isVisibleRect(el.getBoundingClientRect())) return el;
    }
  }
  return null;
}

const PAD = 6;

export function TutorialOverlay({
  tutorial,
  index,
  step,
  mandatory = false,
  onNext,
  onPrev,
  onClose,
}: {
  tutorial: TutorialDefinition;
  index: number;
  step: TutorialStep;
  /** Mission 2: first run of a new account — no close, no Esc, the page outside is blocked. */
  mandatory?: boolean;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [searching, setSearching] = useState(step.target.length > 0);
  const [box, setBox] = useState<Box | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [narrow, setNarrow] = useState(false);
  const card = useRef<HTMLDivElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  const last = index === tutorial.steps.length - 1;
  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  // Find the target (it may appear after a navigation / data load).
  useEffect(() => {
    if (!step.target.length) {
      setSearching(false);
      return;
    }
    const until = Date.now() + (step.waitFor ?? 2500);
    let timer = 0;
    const look = () => {
      const el = findTarget(step.target);
      if (el) {
        el.scrollIntoView({
          block: "center",
          inline: "nearest",
          behavior: reduced ? "auto" : "smooth",
        });
        setTarget(el);
        setSearching(false);
      } else if (Date.now() < until) timer = window.setTimeout(look, 150);
      else setSearching(false);
    };
    look();
    return () => window.clearTimeout(timer);
  }, [step, reduced]);

  // Follow the target through scroll / resize.
  useLayoutEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      setNarrow(window.innerWidth < 640);
      if ((!target || !target.isConnected) && step.target.length) {
        // Every page renders its own AppShell: after a navigation the anchored element is
        // replaced by an identical one (and late data can add it). Follow it, don't report it
        // missing.
        const again = findTarget(step.target);
        if (again) {
          setTarget(again);
          return;
        }
      }
      if (!target || !target.isConnected) {
        setBox(null);
        return;
      }
      const r = target.getBoundingClientRect();
      setBox({
        top: r.top - PAD,
        left: r.left - PAD,
        width: r.width + PAD * 2,
        height: r.height + PAD * 2,
      });
    };
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    const id = window.setInterval(schedule, 400); // layout shifts from data loading
    return () => {
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.clearInterval(id);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [target, step.target]);

  useLayoutEffect(() => {
    if (narrow || !card.current) return setPos(null);
    const c = card.current.getBoundingClientRect();
    const vp = { width: window.innerWidth, height: window.innerHeight };
    setPos(
      box
        ? placeCard(box, c, vp)
        : { top: (vp.height - c.height) / 2, left: (vp.width - c.width) / 2 },
    );
  }, [box, narrow, searching]);

  // "click" steps: using the highlighted element is the way forward.
  useEffect(() => {
    if (!target || step.interaction !== "click") return;
    const h = () => window.setTimeout(onNext, 50);
    target.addEventListener("click", h, { once: true });
    return () => target.removeEventListener("click", h);
  }, [target, step.interaction, onNext]);

  useEffect(() => {
    if (!searching) heading.current?.focus({ preventScroll: true });
  }, [searching]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (!mandatory) onClose();
      } else if (e.key === "ArrowRight" && !(e.target instanceof HTMLInputElement)) onNext();
      else if (e.key === "ArrowLeft" && !(e.target instanceof HTMLInputElement) && index > 0)
        onPrev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNext, onPrev, onClose, index, mandatory]);

  const missing = !searching && step.target.length > 0 && !box;

  return (
    <div
      data-tutorial-overlay={tutorial.id}
      data-tutorial-step={step.id}
      className="pointer-events-none fixed inset-0 z-[80]"
    >
      {mandatory ? <BlockingLayer box={box} /> : null}
      {box ? (
        <>
          <div
            aria-hidden
            className={cn("fixed rounded-lg", !reduced && "transition-all duration-300")}
            style={{
              ...box,
              boxShadow: "0 0 0 9999px color-mix(in oklab, var(--background) 72%, transparent)",
            }}
          />
          <div
            aria-hidden
            data-tutorial-spotlight
            className="tut-ring fixed rounded-lg border-2 border-primary"
            style={box}
          />
        </>
      ) : (
        <div aria-hidden className="fixed inset-0 bg-background/70" />
      )}
      <div
        ref={card}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tut-title"
        aria-describedby="tut-body"
        data-tutorial-card
        className={cn(
          "pointer-events-auto fixed rounded-xl border border-primary/50 bg-card/95 p-4 shadow-[0_20px_60px_-20px_var(--primary)] backdrop-blur-xl",
          narrow
            ? "inset-x-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] max-h-[55vh] overflow-y-auto"
            : "w-[min(22rem,calc(100vw-1rem))]",
          searching && "invisible",
        )}
        style={!narrow && pos ? { top: pos.top, left: pos.left } : undefined}
      >
        <div className="flex items-start gap-2">
          <p
            className="flex-1 font-mono text-xs uppercase tracking-[0.2em] text-primary"
            aria-live="polite"
          >
            {fill(t("acad.stepOf"), { n: index + 1, total: tutorial.steps.length })} ·{" "}
            {t(tutorial.titleKey)}
          </p>
          {mandatory ? null : (
            <button
              type="button"
              onClick={onClose}
              aria-label={t("acad.close")}
              className="-m-1 flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-tutorial-close
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
        <h2
          id="tut-title"
          ref={heading}
          tabIndex={-1}
          className="mt-1 font-display text-base font-semibold uppercase tracking-wide text-foreground outline-none"
        >
          {t(step.titleKey)}
        </h2>
        <p id="tut-body" className="mt-1.5 text-sm text-muted-foreground">
          {t(step.descriptionKey)}
        </p>
        {missing ? <p className="mt-2 text-xs text-warning">{t("acad.targetMissing")}</p> : null}
        {step.interaction === "click" && box ? (
          <p className="mt-2 text-xs text-primary">{t("acad.clickHint")}</p>
        ) : null}
        <span aria-hidden className="mt-3 flex gap-1">
          {tutorial.steps.map((s, i) => (
            <span
              key={s.id}
              className={cn("h-1 flex-1 rounded-full", i <= index ? "bg-primary" : "bg-muted")}
            />
          ))}
        </span>
        <div className="mt-3 flex items-center gap-2">
          {index > 0 ? (
            <Button variant="ghost" size="sm" className="gap-1" onClick={onPrev} data-tutorial-prev>
              <ArrowLeft className="size-4" aria-hidden />
              {t("onb.back")}
            </Button>
          ) : null}
          <Button size="sm" className="ml-auto gap-1" onClick={onNext} data-tutorial-next>
            {last ? t("acad.finish") : t("onb.next")}
            {last ? null : <ArrowRight className="size-4" aria-hidden />}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Mission 2 — a mandatory tour blocks the page outside the spotlight (four panes around the
 * target; the whole screen when there is no target). The highlighted element stays usable.
 */
function BlockingLayer({ box }: { box: Box | null }) {
  const cls = "pointer-events-auto fixed";
  if (!box) return <div aria-hidden className={cn(cls, "inset-0")} data-tutorial-block />;
  const right = box.left + box.width;
  const bottom = box.top + box.height;
  return (
    <div aria-hidden data-tutorial-block>
      <div className={cls} style={{ left: 0, top: 0, right: 0, height: Math.max(0, box.top) }} />
      <div className={cls} style={{ left: 0, top: bottom, right: 0, bottom: 0 }} />
      <div
        className={cls}
        style={{ left: 0, top: box.top, width: Math.max(0, box.left), height: box.height }}
      />
      <div className={cls} style={{ left: right, top: box.top, right: 0, height: box.height }} />
    </div>
  );
}
