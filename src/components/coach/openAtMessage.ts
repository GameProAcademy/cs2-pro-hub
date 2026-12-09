/**
 * Missão 3 (1.1) — bring a message's start to the top of a chat thread when a conversation is
 * opened, and KEEP it there while the thread's content is still settling (Markdown blocks, map
 * art and images grow the messages above it after the first paint). The pin ends as soon as the
 * player interacts with the thread (wheel, touch, pointer, keys) or the returned cleanup runs, so
 * reading older messages is never interrupted. Driven by ResizeObserver, no timers. Only the
 * thread scrolls (never the page). The first placement is instant: opening a conversation is
 * not an animation (and so there is nothing to reduce for reduced motion).
 */
export function openAtMessage(root: HTMLElement, selector: string, offset = 16): () => void {
  let lastTarget = -1;
  let placements = 0;
  let ro: ResizeObserver | null = null;
  const stop = () => {
    ro?.disconnect();
    ro = null;
    for (const ev of EVENTS) root.removeEventListener(ev, stop);
  };
  const place = () => {
    const el = root.querySelector<HTMLElement>(selector);
    if (!el) return;
    const top = el.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop;
    const target = Math.max(0, Math.round(top - offset));
    // only when the message actually moved; a hard cap guards against any resize feedback loop
    if (target === lastTarget && Math.abs(root.scrollTop - target) <= 1) return;
    lastTarget = target;
    placements += 1;
    if (placements > MAX_PLACEMENTS) return stop();
    root.scrollTo({ top: target, behavior: "auto" });
  };
  place();
  if (typeof ResizeObserver === "undefined") return stop;
  ro = new ResizeObserver(() => place());
  for (const child of Array.from(root.children)) ro.observe(child);
  for (const ev of EVENTS) root.addEventListener(ev, stop, { passive: true, once: true });
  return stop;
}

const MAX_PLACEMENTS = 30;
const EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
