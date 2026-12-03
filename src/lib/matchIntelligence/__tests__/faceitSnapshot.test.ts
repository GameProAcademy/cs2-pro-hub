import { describe, expect, it } from "vitest";

import type { FaceitMatch } from "@/lib/faceit/faceit.types";

import { faceitRosterGameIds, mergeFaceitSnapshot } from "../faceitSnapshot";

const details = {
  teams: {
    faction1: {
      roster: [
        { player_id: "a", game_player_id: "76561198000000001" },
        { player_id: "b", game_player_id: "" },
      ],
    },
    faction2: {
      roster: [
        { player_id: "c", game_player_id: "not-a-steamid" },
        { player_id: "d", game_player_id: "76561198000000002" },
      ],
    },
  },
} as unknown as FaceitMatch;

describe("FACEIT snapshot kept on the FACEIT observation", () => {
  it("keeps only valid SteamID64 game accounts, sorted, never invented", () => {
    expect(faceitRosterGameIds(details)).toEqual(["76561198000000001", "76561198000000002"]);
    expect(faceitRosterGameIds(null)).toEqual([]);
  });
  it("merges the player's FACEIT metrics without losing existing metadata or other players", () => {
    const first = mergeFaceitSnapshot(
      { faceit_url: "x", player_metrics: { p2: { kills: 5 } } },
      "p1",
      { kills: 18, kast: null },
      [],
    );
    expect(first).toEqual({
      faceit_url: "x",
      player_metrics: { p2: { kills: 5 }, p1: { kills: 18, kast: null } },
    });
    // A re-sync with no stats never erases what FACEIT said before.
    expect(mergeFaceitSnapshot(first, "p1", null, ["76561198000000001"])).toMatchObject({
      player_metrics: { p1: { kills: 18, kast: null } },
      roster_game_ids: ["76561198000000001"],
    });
  });
});
