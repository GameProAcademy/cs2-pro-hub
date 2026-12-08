/**
 * CS2 PRO TIMES — Tactical Lab board model (T11; pure, shared by both clients and tests).
 *
 * Shapes: the VGL 7.0 tools (pen, arrow, line, circle, rect, text) plus board tokens (CT/T player,
 * smoke, flash, molotov, HE, bomb, position marker). Coordinates are radar pixels (0..1024,
 * `radar-transform-v1`). Board shapes are a separate, additive schema: the VGL annotation schema
 * is unchanged.
 *
 * State: confirmed ops are applied strictly in server `seq` order (last writer wins per shape,
 * delete is a tombstone). Local edits sit in `pending` until the server confirms them; a confirmed
 * op from anyone replaces the pending one with the same client_op_id. A seq gap triggers a fetch.
 */
import { z } from "zod";

export const BOARD_TOOLS = [
  "pen",
  "arrow",
  "line",
  "circle",
  "rect",
  "text",
  "ct",
  "t",
  "smoke",
  "flash",
  "molotov",
  "he",
  "bomb",
  "marker",
] as const;
export type BoardTool = (typeof BOARD_TOOLS)[number];
export const TOKEN_TOOLS: readonly BoardTool[] = [
  "ct",
  "t",
  "smoke",
  "flash",
  "molotov",
  "he",
  "bomb",
  "marker",
];
export const BOARD_COLORS = ["ct", "t", "brand", "danger", "neutral"] as const;

const coord = z.number().finite().min(0).max(1024);
export const boardShapeSchema = z
  .object({
    t: z.enum(BOARD_TOOLS),
    c: z.enum(BOARD_COLORS),
    p: z.array(coord).min(2).max(800),
    text: z.string().trim().max(40).optional(),
    step: z.number().int().min(0).max(12).optional(),
  })
  .strict()
  .refine((s) => s.p.length % 2 === 0, "ODD_POINTS")
  .refine(
    (s) =>
      s.t === "pen"
        ? s.p.length >= 4
        : TOKEN_TOOLS.includes(s.t) || s.t === "text"
          ? s.p.length === 2
          : s.p.length === 4,
    "BAD_POINTS",
  )
  .refine((s) => s.t !== "text" || Boolean(s.text), "TEXT_REQUIRED");
export type BoardShape = z.infer<typeof boardShapeSchema>;

export type OpKind = "add" | "update" | "delete";
export interface BoardOp {
  client_op_id: string;
  op: OpKind;
  shape_id: string;
  shape?: BoardShape | null;
}
export interface ConfirmedOp extends BoardOp {
  seq: number;
}
export interface BoardState {
  lastSeq: number;
  shapes: Record<string, { shape: BoardShape; seq: number }>;
  tombstones: Record<string, number>;
  pending: BoardOp[];
}

export const emptyBoard = (lastSeq = 0): BoardState => ({
  lastSeq,
  shapes: {},
  tombstones: {},
  pending: [],
});

export function newId(prefix: string): string {
  const rnd =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : Math.random().toString(36).slice(2, 18);
  return `${prefix}-${rnd}`;
}

/** Applies confirmed ops. Returns the new state and whether a seq gap was seen (→ fetch). */
export function applyConfirmed(
  state: BoardState,
  ops: ConfirmedOp[],
): { state: BoardState; gap: boolean } {
  const sorted = [...ops].sort((a, b) => a.seq - b.seq);
  let s = state;
  let gap = false;
  for (const op of sorted) {
    if (op.seq <= s.lastSeq) {
      // already applied (duplicate delivery): only drop a pending twin
      s = { ...s, pending: s.pending.filter((p) => p.client_op_id !== op.client_op_id) };
      continue;
    }
    if (op.seq > s.lastSeq + 1) {
      gap = true;
      break;
    }
    const shapes = { ...s.shapes };
    const tombstones = { ...s.tombstones };
    if (op.op === "delete") {
      delete shapes[op.shape_id];
      tombstones[op.shape_id] = op.seq;
    } else if (op.shape && !(op.shape_id in tombstones)) {
      shapes[op.shape_id] = { shape: op.shape, seq: op.seq };
    }
    s = {
      lastSeq: op.seq,
      shapes,
      tombstones,
      pending: s.pending.filter((p) => p.client_op_id !== op.client_op_id),
    };
  }
  return { state: s, gap };
}

/** What the user sees: confirmed shapes with the local pending ops on top. */
export function visibleShapes(
  state: BoardState,
): Array<{ id: string; shape: BoardShape; pending: boolean }> {
  const out = new Map<string, { id: string; shape: BoardShape; pending: boolean }>();
  for (const [id, v] of Object.entries(state.shapes))
    out.set(id, { id, shape: v.shape, pending: false });
  for (const p of state.pending) {
    if (p.op === "delete") out.delete(p.shape_id);
    else if (p.shape && !(p.shape_id in state.tombstones))
      out.set(p.shape_id, { id: p.shape_id, shape: p.shape, pending: true });
  }
  return [...out.values()];
}

/** Results of apply_board_ops: rejected ops leave `pending` (with the reason for the UI). */
export function settlePending(
  state: BoardState,
  results: Array<{ client_op_id: string; seq: number | null; status: string }>,
): { state: BoardState; rejected: string[] } {
  const rejected = results
    .filter((r) => r.status !== "ok" && r.status !== "dup")
    .map((r) => r.status);
  const drop = new Set(
    results.filter((r) => r.status !== "ok" && r.status !== "dup").map((r) => r.client_op_id),
  );
  return {
    state: { ...state, pending: state.pending.filter((p) => !drop.has(p.client_op_id)) },
    rejected,
  };
}
