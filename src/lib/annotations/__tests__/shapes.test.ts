import { describe, expect, it } from "vitest";

import {
  MAX_SHAPES,
  commit,
  emptyHistory,
  redo,
  shapeSchema,
  shapesSchema,
  simplifyStroke,
  undo,
} from "../shapes";

describe("VGL7 tactical drawing — shapes", () => {
  it("accepts valid shapes in radar pixels and refuses anything else", () => {
    expect(shapeSchema.safeParse({ t: "arrow", c: "ct", p: [10, 10, 200, 300] }).success).toBe(
      true,
    );
    expect(shapeSchema.safeParse({ t: "pen", c: "t", p: [1, 1, 2, 2, 3, 3] }).success).toBe(true);
    expect(
      shapeSchema.safeParse({ t: "text", c: "brand", p: [5, 5], text: "smoke A" }).success,
    ).toBe(true);
    // outside the radar frame, odd point counts, missing text, unknown tool/colour, extra keys
    expect(shapeSchema.safeParse({ t: "line", c: "ct", p: [0, 0, 2000, 0] }).success).toBe(false);
    expect(shapeSchema.safeParse({ t: "line", c: "ct", p: [0, 0, 1] }).success).toBe(false);
    expect(shapeSchema.safeParse({ t: "text", c: "ct", p: [5, 5] }).success).toBe(false);
    expect(shapeSchema.safeParse({ t: "bomb", c: "ct", p: [0, 0, 1, 1] }).success).toBe(false);
    expect(shapeSchema.safeParse({ t: "line", c: "green", p: [0, 0, 1, 1] }).success).toBe(false);
    expect(
      shapeSchema.safeParse({ t: "line", c: "ct", p: [0, 0, 1, 1], steamId: "x" }).success,
    ).toBe(false);
    expect(shapeSchema.safeParse({ t: "rect", c: "ct", p: [0, 0, 1, 1, 2, 2] }).success).toBe(
      false,
    );
  });
  it("caps the number of shapes", () => {
    const one = { t: "line" as const, c: "ct" as const, p: [0, 0, 1, 1] };
    expect(shapesSchema.safeParse(Array(MAX_SHAPES).fill(one)).success).toBe(true);
    expect(shapesSchema.safeParse(Array(MAX_SHAPES + 1).fill(one)).success).toBe(false);
  });
  it("undo / redo / commit", () => {
    const a = { t: "line" as const, c: "ct" as const, p: [0, 0, 1, 1] };
    let h = commit(emptyHistory(), [a]);
    h = commit(h, [a, a]);
    expect(undo(h).present).toHaveLength(1);
    expect(redo(undo(h)).present).toHaveLength(2);
    expect(undo(emptyHistory())).toEqual(emptyHistory());
    // a new commit after undo drops the redo branch
    expect(commit(undo(h), []).future).toEqual([]);
  });
  it("simplifies freehand strokes", () => {
    expect(
      simplifyStroke([
        [0, 0],
        [1, 1],
        [10, 0],
        [10.5, 0],
        [20, 0],
      ]),
    ).toEqual([0, 0, 10, 0, 20, 0]);
    expect(
      simplifyStroke(
        Array.from({ length: 2000 }, (_, i) => [i, 0] as [number, number]),
        0,
      ).length / 2,
    ).toBeLessThanOrEqual(400);
  });
});

describe("VGL7 tactical drawing — authorization boundary", () => {
  it("persistence runs with the caller's own client only (no service role), always scoped to his user id", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../../annotations.functions.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/client\.server|supabaseAdmin|service_role/);
    expect(src.match(/\.eq\("user_id", context\.userId\)/g)?.length).toBeGreaterThanOrEqual(3);
    const sql = readFileSync(
      new URL(
        "../../../../supabase/migrations/20261203140000_vgl7_tactical_annotations.sql",
        import.meta.url,
      ),
      "utf8",
    );
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/owns_canonical_match\(match_id\)/);
    expect(sql).not.toMatch(/TO anon/);
  });
});
