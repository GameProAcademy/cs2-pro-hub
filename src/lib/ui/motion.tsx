/**
 * VGLX motion system — one place for entrance timing, in-view detection and count-ups.
 *
 * Rules (presentation only):
 *  - a count-up ends EXACTLY on the real value, formatted by the caller's own formatter, so the
 *    final text is byte-identical to the static rendering (same decimals, separators, units);
 *  - the server and the first client render show the final value (no hydration mismatch, no
 *    "0" for crawlers or screen readers); the run-up starts after mount, before paint, only once
 *    the element is in view, and only once per mount;
 *  - `prefers-reduced-motion: reduce` → no motion at all, the final value is shown immediately;
 *  - only transform/opacity/text change: no layout shift.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** Motion tokens (ms). Keep entrances short: navigation must never feel slow. */
export const MOTION = {
  countUp: 900,
  bar: 700,
  stagger: 45,
  chart: 900,
} as const;

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** True once the element has entered the viewport (never flips back). SSR/no-IO: true. */
export function useInViewOnce<T extends Element>(
  ref: RefObject<T | null>,
  rootMargin = "0px 0px -8% 0px",
): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, rootMargin, seen]);
  return seen;
}

const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);

/**
 * Animated number from 0 to `target` when `active` turns true. Returns the number to display;
 * after the run (or with reduced motion / no target) it is exactly `target`.
 */
export function useCountUp(
  target: number | null,
  active: boolean,
  duration: number = MOTION.countUp,
) {
  const [value, setValue] = useState<number | null>(target);
  const done = useRef(false);
  const armed = useRef(false);

  // Before the first paint on the client: park at 0 so the run-up starts from zero.
  useIsoLayoutEffect(() => {
    if (target === null || done.current || prefersReducedMotion()) return;
    armed.current = true;
    setValue(0);
  }, []);

  useEffect(() => {
    if (target === null) {
      setValue(null);
      return;
    }
    if (done.current || !armed.current) {
      setValue(target);
      return;
    }
    if (!active) {
      // Never stay parked at 0 (e.g. content in a hidden tab): show the real value.
      const id = window.setTimeout(() => {
        done.current = true;
        setValue(target);
      }, 2500);
      return () => window.clearTimeout(id);
    }
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      if (p >= 1) {
        done.current = true;
        setValue(target);
        return;
      }
      setValue(target * easeOut(p));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, active, duration]);

  return value;
}

/**
 * Count-up text. `format` is the SAME formatter the static UI uses; the final text equals
 * `format(value)`. Screen readers get the final value only (the moving digits are aria-hidden).
 */
export function CountUp({
  value,
  format,
  className,
  duration,
}: {
  value: number | null;
  format: (n: number) => string;
  className?: string | undefined;
  duration?: number | undefined;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInViewOnce(ref);
  const shown = useCountUp(value, inView, duration);
  if (value === null) return null;
  const final = format(value);
  const text = shown === null || shown === value ? final : format(shown);
  return (
    <span ref={ref} className={className} data-count-up={text === final ? "done" : "running"}>
      <span aria-hidden>{text}</span>
      <span className="sr-only">{final}</span>
    </span>
  );
}

/**
 * Scroll reveal for cards: returns the `data-reveal` value to put on the card. Content above the
 * fold (and SSR, and reduced motion) is never hidden; a card below the fold is parked before
 * paint and fades/rises in once when it enters the viewport (CSS in styles.css).
 */
export function useReveal<T extends HTMLElement>(ref: RefObject<T | null>): "in" | "wait" | "run" {
  const [state, setState] = useState<"in" | "wait" | "run">("in");
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion() || typeof IntersectionObserver === "undefined") return;
    const r = el.getBoundingClientRect();
    if (r.top < window.innerHeight * 0.92) return; // already visible: no hiding, no flash
    setState("wait");
  }, []);
  useEffect(() => {
    if (state !== "wait") return;
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setState("run");
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -6% 0px" },
    );
    io.observe(el);
    const id = window.setTimeout(() => setState("run"), 6000);
    return () => {
      io.disconnect();
      window.clearTimeout(id);
    };
  }, [state, ref]);
  return state;
}

/**
 * Parses an already formatted figure ("1,13", "87,8", "1.372", "42") with the locale's own
 * separators. Returns null when the text is not a plain number (then nothing is animated).
 */
export function parseFormatted(
  text: string,
  intlTag: string,
): { value: number; decimals: number; grouped: boolean } | null {
  const parts = new Intl.NumberFormat(intlTag).formatToParts(12345.6);
  const group = parts.find((p) => p.type === "group")?.value ?? ",";
  const decimal = parts.find((p) => p.type === "decimal")?.value ?? ".";
  // French/pt-PT group with (narrow) no-break spaces: any whitespace counts as the group.
  const ws = /\s/.test(group);
  const t = ws ? text.trim().replace(/\s/g, " ") : text.trim();
  const g = ws ? " " : group;
  const esc = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s/g, "\\s");
  const re = new RegExp(
    `^-?\\d{1,3}(?:${esc(g)}\\d{3})*(?:${esc(decimal)}\\d+)?$|^-?\\d+(?:${esc(decimal)}\\d+)?$`,
  );
  if (!re.test(t)) return null;
  const grouped = t.includes(g) && g !== decimal;
  const [int, frac = ""] = t.split(decimal);
  const value = Number(`${(int ?? "").split(g).join("")}.${frac || "0"}`);
  if (!Number.isFinite(value)) return null;
  return { value, decimals: frac.length, grouped };
}

/**
 * Count-up for a value that arrives already formatted (MetricCard, KPI tiles). The final text
 * is the original string, untouched; only the run-up is re-formatted with the same decimals.
 */
export function CountUpText({ text, intlTag }: { text: string; intlTag: string }) {
  const parsed = parseFormatted(text, intlTag);
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInViewOnce(ref);
  const shown = useCountUp(parsed ? parsed.value : null, inView);
  if (!parsed) return <>{text}</>;
  const running = shown !== null && shown !== parsed.value;
  const live = running
    ? new Intl.NumberFormat(intlTag, {
        minimumFractionDigits: parsed.decimals,
        maximumFractionDigits: parsed.decimals,
        useGrouping: parsed.grouped,
      }).format(shown)
    : text;
  return (
    <span ref={ref} data-count-up={running ? "running" : "done"}>
      <span aria-hidden>{live}</span>
      <span className="sr-only">{text}</span>
    </span>
  );
}
