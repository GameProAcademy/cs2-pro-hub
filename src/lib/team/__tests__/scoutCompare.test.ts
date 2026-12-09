import { describe, expect, it } from "vitest";

import { COMPARE_MAX, compareFull, toggleCompare } from "@/lib/team/scoutCompare";

describe("Player Finder — compare up to four", () => {
  it("adds, removes and never exceeds four", () => {
    let l: string[] = [];
    for (const id of ["A1", "B2", "C3", "D4"]) l = toggleCompare(l, id);
    expect(l).toEqual(["A1", "B2", "C3", "D4"]);
    expect(compareFull(l)).toBe(true);
    expect(toggleCompare(l, "E5")).toEqual(["A1", "B2", "C3", "D4"]);
    l = toggleCompare(l, "B2");
    expect(l).toEqual(["A1", "C3", "D4"]);
    expect(compareFull(l)).toBe(false);
    expect(toggleCompare(l, "E5")).toEqual(["A1", "C3", "D4", "E5"]);
    expect(COMPARE_MAX).toBe(4);
  });
  it("the same player is never added twice", () => {
    expect(toggleCompare(toggleCompare([], "A1"), "A1")).toEqual([]);
  });
});
