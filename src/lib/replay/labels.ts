/**
 * VGL 7.0.1 — replay name labels without overlap.
 *
 * Pure and presentation-only: it places each player's NAME LABEL around his marker so that no two
 * labels overlap (and a label does not sit on top of another player's marker). The markers
 * themselves — the recorded positions — are never moved. Priority decides who keeps the best
 * spot: the focused player, then the player himself, then everyone else in a stable order.
 * When no free spot exists near the marker the label is pushed further out along the same
 * candidate directions and drawn with a leader line; a label is never hidden.
 */
export interface LabelInput {
  id: string;
  /** Marker centre and radius, in radar pixels (read-only). */
  x: number;
  y: number;
  r: number;
  text: string;
  /** Higher = placed first. */
  priority: number;
}

export interface LabelPlacement {
  id: string;
  /** Anchor point of the text (centre of its baseline box). */
  lx: number;
  ly: number;
  /** true when the label moved away from its marker far enough to need a leader line. */
  leader: boolean;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Directions tried around a marker: above, below, right, left, then the diagonals. */
const DIRS: ReadonlyArray<[number, number]> = [
  [0, -1],
  [0, 1],
  [1, 0],
  [-1, 0],
  [1, -1],
  [-1, -1],
  [1, 1],
  [-1, 1],
];

export function layoutLabels(
  items: LabelInput[],
  opts: { fontSize: number; size: number; gap?: number; charWidth?: number },
): LabelPlacement[] {
  const gap = opts.gap ?? 6;
  // Measured in production (Chrome, 22 px bold label with a 4 px stroke): the glyph box is 28 px
  // tall; 1.15 × size (25.3 px) let stacked labels touch by 2 px. 1.35 × size = 29.7 px.
  const h = opts.fontSize * 1.35;
  const cw = opts.charWidth ?? opts.fontSize * 0.6;
  const order = [...items].sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  // Markers are obstacles for every label but their own.
  const markers = items.map((m) => ({
    id: m.id,
    box: { x0: m.x - m.r, y0: m.y - m.r, x1: m.x + m.r, y1: m.y + m.r },
  }));
  const placed: Box[] = [];
  const out = new Map<string, LabelPlacement>();
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

  for (const it of order) {
    const w = Math.max(cw * it.text.length, cw * 2);
    const boxAt = (cx: number, cy: number): Box => ({
      x0: cx - w / 2,
      y0: cy - h / 2,
      x1: cx + w / 2,
      y1: cy + h / 2,
    });
    let chosen: { cx: number; cy: number; step: number } | null = null;
    // Ring 0 is the natural spot (just outside the marker); further rings push outwards.
    for (let step = 0; step < 6 && !chosen; step++) {
      for (const [dx, dy] of DIRS) {
        const reachX = it.r + gap + w / 2 + step * (w / 2 + gap);
        const reachY = it.r + gap + h / 2 + step * (h + gap);
        const cx = clamp(it.x + dx * reachX, w / 2, opts.size - w / 2);
        const cy = clamp(it.y + dy * reachY, h / 2, opts.size - h / 2);
        const box = boxAt(cx, cy);
        const free =
          placed.every((p) => !overlaps(p, box)) &&
          markers.every((m) => m.id === it.id || !overlaps(m.box, box));
        if (free) {
          chosen = { cx, cy, step };
          break;
        }
      }
    }
    // Crowded beyond every ring: keep the natural spot above (never hide the name).
    const fallback = {
      cx: clamp(it.x, w / 2, opts.size - w / 2),
      cy: clamp(it.y - it.r - gap - h / 2, h / 2, opts.size - h / 2),
      step: 0,
    };
    const c = chosen ?? fallback;
    placed.push(boxAt(c.cx, c.cy));
    const dist = Math.hypot(c.cx - it.x, c.cy - it.y);
    out.set(it.id, {
      id: it.id,
      lx: c.cx,
      ly: c.cy,
      leader: c.step > 0 || dist > it.r + gap + Math.max(w, h),
    });
  }
  return items.map((i) => out.get(i.id)!);
}
