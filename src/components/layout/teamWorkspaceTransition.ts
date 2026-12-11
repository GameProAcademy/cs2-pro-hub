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
  /** Started from the keyboard: focus follows to the new title/link (never for mouse/touch). */
  keyboard: boolean;
  at: number;
};

const MAX_AGE_MS = 4000;
/** Longest second half (title glide + staggered arrivals), with margin. */
export const SECOND_HALF_MS = 1400;
let pending: HandOver | null = null;
/** The second half being played: a remount while it runs resumes it at the same point. */
let playing: (HandOver & { startedAt: number }) | null = null;
/** The drawer stays open on the hand-over's destination page (remounts included), once. */
let drawerTarget: { path: string; until: number } | null = null;

export function setHandOver(h: Omit<HandOver, "at">, destination: string): void {
  const at = Date.now();
  pending = { ...h, at };
  drawerTarget = h.drawer ? { path: destination, until: at + 8000 } : null;
}

/**
 * The matching sidebar instance takes the hand-over (one use; stale ones are dropped). While the
 * second half runs, a remount of the same instance (the router swaps the page's own <AppShell> in
 * after its code loads) gets it again with the time already elapsed, so the motion continues
 * instead of restarting or being cut.
 */
export function takeHandOver(
  kind: HandOver["kind"],
  drawer: boolean,
): (HandOver & { elapsed: number }) | null {
  const now = Date.now();
  const h = pending;
  if (h && h.kind === kind && h.drawer === drawer) {
    pending = null;
    if (now - h.at >= MAX_AGE_MS) return null;
    playing = { ...h, startedAt: now };
    return { ...h, elapsed: 0 };
  }
  const p = playing;
  if (p && p.kind === kind && p.drawer === drawer && now - p.startedAt < SECOND_HALF_MS)
    return { ...p, elapsed: now - p.startedAt };
  return null;
}

/** Read by a mounting <AppShell>: open the drawer when it is the hand-over's destination. */
export function drawerOpenOnMount(pathname: string): boolean {
  const d = drawerTarget;
  if (!d || Date.now() > d.until || d.path !== pathname) return false;
  return true;
}

/** The user closed the drawer (or moved on): later remounts must not reopen it. */
export function clearDrawerTarget(): void {
  drawerTarget = null;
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
  // A hidden tab freezes animations (their promises would wait for the user to come back):
  // after the expected time + a margin, jump them to the end so navigation is never held.
  const expected = list.length ? (list.length - 1) * T.leaveStep + T.leave : 0;
  const done = Promise.all(anims.map((a) => a.finished.catch(() => undefined)));
  const limit = new Promise<void>((resolve) =>
    setTimeout(() => {
      for (const a of anims) {
        try {
          a.finish();
        } catch {
          /* already gone */
        }
      }
      resolve();
    }, expected + LEAVE_MARGIN_MS),
  );
  return Promise.race([done, limit]).then(() => undefined);
}

/** Extra time a leave may take before it is forced to its end (hidden tab, slow device). */
export const LEAVE_MARGIN_MS = 250;

/** Items arrive one after the other (hidden until their turn). */
export function arriveInSequence(
  els: Element[],
  from: { x?: number; y?: number },
  delay: number,
  elapsed = 0,
): void {
  els.filter(canAnimate).forEach((el, i) => {
    const a = el.animate(
      [
        { opacity: 0, transform: `translate(${from.x ?? 0}px, ${from.y ?? 0}px)` },
        { opacity: 1, transform: "none" },
      ],
      { duration: T.arrive, delay: delay + i * T.arriveStep, easing: EASE, fill: "backwards" },
    );
    if (elapsed) a.currentTime = elapsed;
  });
}

/** FLIP: the element starts at `from` (viewport) and glides to where layout put it. */
export function glideFrom(
  el: Element | null,
  from: { top: number; left: number },
  elapsed = 0,
): void {
  if (!el || !canAnimate(el)) return;
  const r = el.getBoundingClientRect();
  const dx = from.left - r.left;
  const dy = from.top - r.top;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  const a = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
    duration: T.move,
    easing: EASE,
    fill: "backwards",
  });
  if (elapsed) a.currentTime = elapsed;
}

export function rectOf(el: Element | null): { top: number; left: number } | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left };
}
