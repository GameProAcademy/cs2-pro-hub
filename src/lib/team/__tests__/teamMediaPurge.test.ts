import { describe, expect, it, vi } from "vitest";

import { purgeTeamMediaPrefixes } from "../teamMediaPurge.server";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("W7 — R2 media of purged teams", () => {
  it("removes the prefix of each recently purged team, bounded by window and limit", async () => {
    const purgedTeamIds = vi.fn(async () => [A, B]);
    const remove = vi.fn(async (_b: string, p: string) => (p === A ? 3 : 0));
    const out = await purgeTeamMediaPrefixes(
      { purgedTeamIds },
      remove,
      new Date("2026-12-17T00:00:00Z"),
    );
    expect(purgedTeamIds).toHaveBeenCalledWith("2026-12-10T00:00:00.000Z", 50);
    expect(remove.mock.calls).toEqual([
      ["team-media", A],
      ["team-media", B],
    ]);
    expect(out).toEqual({ teams: 2, removed: 3, failed: 0, skipped: false });
  });

  it("ignores anything that is not a team uuid (never a traversal or an empty prefix)", async () => {
    const remove = vi.fn(async () => 0);
    await purgeTeamMediaPrefixes({ purgedTeamIds: async () => ["", "../x", "a/b", A] }, remove);
    expect(remove.mock.calls).toEqual([["team-media", A]]);
  });

  it("not on R2: stops at the first null without failing", async () => {
    const remove = vi.fn(async () => null);
    const out = await purgeTeamMediaPrefixes({ purgedTeamIds: async () => [A, B] }, remove);
    expect(out.skipped).toBe(true);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("one failing prefix does not stop the others", async () => {
    const remove = vi.fn(async (_b: string, p: string) => {
      if (p === A) throw new Error("R2");
      return 2;
    });
    const out = await purgeTeamMediaPrefixes({ purgedTeamIds: async () => [A, B] }, remove);
    expect(out).toMatchObject({ removed: 2, failed: 1 });
  });
});
