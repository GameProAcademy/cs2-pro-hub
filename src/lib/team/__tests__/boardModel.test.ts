import { describe, expect, it } from "vitest";

import {
  applyConfirmed,
  boardShapeSchema,
  emptyBoard,
  settlePending,
  visibleShapes,
  type BoardState,
  type ConfirmedOp,
} from "@/lib/team/boardModel";

const arrow = { t: "arrow" as const, c: "t" as const, p: [1, 2, 3, 4] };
const smoke = { t: "smoke" as const, c: "neutral" as const, p: [500, 500] };

describe("Tactical Lab board model", () => {
  it("validates board shapes, including the new tokens", () => {
    expect(boardShapeSchema.safeParse(arrow).success).toBe(true);
    expect(boardShapeSchema.safeParse(smoke).success).toBe(true);
    expect(boardShapeSchema.safeParse({ t: "smoke", c: "neutral", p: [1, 2, 3, 4] }).success).toBe(
      false,
    );
    expect(boardShapeSchema.safeParse({ t: "ct", c: "ct", p: [2000, 1] }).success).toBe(false);
  });

  it("two clients converge to the same state whatever the delivery order (seq order)", () => {
    const ops: ConfirmedOp[] = [
      { seq: 1, client_op_id: "a-1", op: "add", shape_id: "s1", shape: arrow },
      { seq: 2, client_op_id: "b-1", op: "add", shape_id: "s2", shape: smoke },
      {
        seq: 3,
        client_op_id: "b-2",
        op: "update",
        shape_id: "s1",
        shape: { ...arrow, c: "brand" },
      },
      { seq: 4, client_op_id: "a-2", op: "delete", shape_id: "s2" },
    ];
    const A = applyConfirmed(emptyBoard(), ops).state;
    const B = applyConfirmed(emptyBoard(), [...ops].reverse()).state;
    expect(A).toEqual(B);
    expect(visibleShapes(A).map((s) => [s.id, s.shape.c])).toEqual([["s1", "brand"]]);
    expect(A.tombstones["s2"]).toBe(4);
  });

  it("detects a seq gap (→ fetch ops since lastSeq) and ignores duplicates", () => {
    const s1 = applyConfirmed(emptyBoard(), [
      { seq: 1, client_op_id: "a-1", op: "add", shape_id: "s1", shape: arrow },
    ]).state;
    const gap = applyConfirmed(s1, [
      { seq: 3, client_op_id: "x", op: "add", shape_id: "s3", shape: smoke },
    ]);
    expect(gap.gap).toBe(true);
    expect(gap.state.lastSeq).toBe(1);
    const dup = applyConfirmed(s1, [
      { seq: 1, client_op_id: "a-1", op: "add", shape_id: "s1", shape: arrow },
    ]);
    expect(dup.state).toEqual(s1);
  });

  it("optimistic pending ops show immediately and are replaced by the confirmation", () => {
    let s: BoardState = {
      ...emptyBoard(),
      pending: [{ client_op_id: "a-1", op: "add" as const, shape_id: "s1", shape: arrow }],
    };
    expect(visibleShapes(s)[0]).toMatchObject({ id: "s1", pending: true });
    s = applyConfirmed(s, [
      { seq: 1, client_op_id: "a-1", op: "add", shape_id: "s1", shape: arrow },
    ]).state;
    expect(s.pending).toEqual([]);
    expect(visibleShapes(s)[0]).toMatchObject({ id: "s1", pending: false });
  });

  it("a local edit of a shape another user deleted is dropped with the server reason", () => {
    let s = applyConfirmed(emptyBoard(), [
      { seq: 1, client_op_id: "a-1", op: "add", shape_id: "s1", shape: arrow },
      { seq: 2, client_op_id: "b-1", op: "delete", shape_id: "s1" },
    ]).state;
    s = {
      ...s,
      pending: [
        { client_op_id: "a-2", op: "update", shape_id: "s1", shape: { ...arrow, c: "ct" } },
      ],
    };
    expect(visibleShapes(s)).toEqual([]);
    const settled = settlePending(s, [{ client_op_id: "a-2", seq: null, status: "DELETED" }]);
    expect(settled.rejected).toEqual(["DELETED"]);
    expect(settled.state.pending).toEqual([]);
  });
});
