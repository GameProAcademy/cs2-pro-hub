/**
 * VGL 7.0 — Tactical Drawing: shape model (pure, shared by browser and server).
 * Coordinates are radar pixels (0..RADAR_SIZE), the frame of `radar-transform-v1`, so a drawing
 * stays aligned with the radar image and with the replay positions.
 */
import { z } from "zod";

export const ANNOTATION_SCHEMA_VERSION = 1;
export const MAX_SHAPES = 200;
export const MAX_POINTS_PER_SHAPE = 400;

export const SHAPE_TOOLS = ["pen", "arrow", "line", "circle", "rect", "text"] as const;
export type ShapeTool = (typeof SHAPE_TOOLS)[number];
export const SHAPE_COLORS = ["ct", "t", "brand", "danger", "neutral"] as const;
export type ShapeColor = (typeof SHAPE_COLORS)[number];

const coord = z.number().finite().min(0).max(1024);

export const shapeSchema = z
  .object({
    t: z.enum(SHAPE_TOOLS),
    c: z.enum(SHAPE_COLORS),
    /** Flat [x0, y0, x1, y1, …]. pen: the stroke; others: two points; text: one point. */
    p: z
      .array(coord)
      .min(2)
      .max(MAX_POINTS_PER_SHAPE * 2),
    text: z.string().trim().max(80).optional(),
  })
  .strict()
  .refine((s) => s.p.length % 2 === 0, "ODD_POINTS")
  .refine(
    (s) => (s.t === "pen" ? s.p.length >= 4 : s.t === "text" ? true : s.p.length === 4),
    "BAD_POINTS",
  )
  .refine((s) => s.t !== "text" || Boolean(s.text), "TEXT_REQUIRED");

export type Shape = z.infer<typeof shapeSchema>;
export const shapesSchema = z.array(shapeSchema).max(MAX_SHAPES);

/** Pure undo/redo history over immutable shape lists. */
export interface History {
  past: Shape[][];
  present: Shape[];
  future: Shape[][];
}
export const emptyHistory = (present: Shape[] = []): History => ({ past: [], present, future: [] });
export function commit(h: History, next: Shape[]): History {
  return { past: [...h.past, h.present].slice(-100), present: next, future: [] };
}
export function undo(h: History): History {
  const prev = h.past[h.past.length - 1];
  return prev ? { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] } : h;
}
export function redo(h: History): History {
  const next = h.future[0];
  return next ? { past: [...h.past, h.present], present: next, future: h.future.slice(1) } : h;
}

/** Thins a freehand stroke: drops points closer than `minGap` px to the previous kept one. */
export function simplifyStroke(points: Array<[number, number]>, minGap = 4): number[] {
  const out: Array<[number, number]> = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= minGap) out.push(p);
  }
  const capped =
    out.length > MAX_POINTS_PER_SHAPE
      ? out.filter((_, i) => i % Math.ceil(out.length / MAX_POINTS_PER_SHAPE) === 0)
      : out;
  return capped.flatMap(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}
