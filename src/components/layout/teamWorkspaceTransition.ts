/**
 * PX 2.0 fechamento — the animated hand-over between the player menu and the Times workspace.
 *
 * Every page renders its own <AppShell>, so the sidebar is remounted on each navigation. The
 * transition therefore runs in two halves joined by a short-lived, module-level hand-over:
 *
 *   enter: main menu items leave one by one → navigate("/team") → the workspace heading starts
 *          exactly where the "Times" link was and rises to its slot (FLIP) → mini-card, "Voltar"
 *          and groups 01–05 come in one by one.
 *   exit:  groups fold up toward the heading one by one, card and "Voltar" leave → navigate to
 *          /dashboard → the "Times" link starts where the heading was and descends to its slot →
 *          the other menu items come back one by one.
 *
 * Only a click sets the hand-over, so a refresh, a direct URL or navigation inside the workspace
 * never replays it. It decides nothing about access: the workspace still renders only when the
 * server says the user is a member. Web Animations API only (transform/opacity, no layout
 * shift, no dependency); skipped under prefers-reduced-motion.
 */

export type HandOver = {
  kind: "enter" | "exit";
  /** Viewport rect of the moving "Times" row when the first half ended. */
  from: { top: number; left: number };
  /** Which sidebar instance plays the second half (desktop aside vs mobile drawer). */
  drawer: boolean;
  at: number;
};

const MAX_AGE_MS = 4000;
let pending: HandOver | null = null;

export function setHandOver(h: Omit<HandOver, "at">): void {
  pending = { ...h, at: Date.now() };
}

/** One use: the matching sidebar instance takes it; anything older than a few seconds is dropped. */
export function takeHandOver(kind: HandOver["kind"], drawer: boolean): HandOver | null {
  const h = pending;
  if (!h || h.kind !== kind || h.drawer !== drawer) return null;
  pending = null;
  return Date.now() - h.at < MAX_AGE_MS ? h : null;
}

/** The mobile drawer must reopen on the next page to play the second half there. */
export function drawerHandOverPending(): boolean {
  return !!pending && pending.drawer && Date.now() - pending.at < MAX_AGE_MS;
}

export function reducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return true;
  }
}

export const EASE = "cubic-bezier(0.22, 0.9, 0.24, 1)";

/** Timing (ms). Whole hand-over ≈ 1.1–1.2 s plus the route change. */
export const T = {
  leaveStep: 22,
  leave: 200,
  move: 380,
  arriveDelay: 260,
  arriveStep: 45,
  arrive: 240,
} as const;

function canAnimate(el: Element): el is HTMLElement {
  return el instanceof HTMLElement && typeof el.animate === "function";
}

/** Items leave one after the other; resolves when the last one is gone. */
export function leaveInSequence(els: Element[], to: { x?: number; y?: number }): Promise<void> {
  const list = els.filter(canAnimate);
  const anims = list.map((el, i) =>
    el.animate(
      [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: `translate(${to.x ?? 0}px, ${to.y ?? 0}px)` },
      ],
      { duration: T.leave, delay: i * T.leaveStep, easing: EASE, fill: "forwards" },
    ),
  );
  return Promise.all(anims.map((a) => a.finished.catch(() => undefined))).then(() => undefined);
}

/** Items arrive one after the other (hidden until their turn). */
export function arriveInSequence(
  els: Element[],
  from: { x?: number; y?: number },
  delay: number,
): void {
  els.filter(canAnimate).forEach((el, i) => {
    el.animate(
      [
        { opacity: 0, transform: `translate(${from.x ?? 0}px, ${from.y ?? 0}px)` },
        { opacity: 1, transform: "none" },
      ],
      { duration: T.arrive, delay: delay + i * T.arriveStep, easing: EASE, fill: "backwards" },
    );
  });
}

/** FLIP: the element starts at `from` (viewport) and glides to where layout put it. */
export function glideFrom(el: Element | null, from: { top: number; left: number }): void {
  if (!el || !canAnimate(el)) return;
  const r = el.getBoundingClientRect();
  const dx = from.left - r.left;
  const dy = from.top - r.top;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
    duration: T.move,
    easing: EASE,
    fill: "backwards",
  });
}

export function rectOf(el: Element | null): { top: number; left: number } | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left };
}
