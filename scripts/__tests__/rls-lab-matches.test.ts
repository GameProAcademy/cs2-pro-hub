import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { matchesIn } from "../rls-lab/server-preload.mjs";

const mid = (i: number) => `10000000-0000-4000-8000-0000000${String(i).padStart(5, "0")}`;

describe("matchesIn: which synthetic matches a text shows", () => {
  it("finds a match by id, player key and nickname, also inside a URL or next to other text", () => {
    expect(matchesIn(`{"match_id":"${mid(20)}"}`)).toEqual([20]);
    expect(matchesIn('{"actor_steam_id":"900001204"}')).toEqual([12]);
    expect(matchesIn("k%22%3A%22900000701%22")).toEqual([7]);
    expect(matchesIn(`${randomUUID()}900000701`)).toEqual([7]);
    expect(matchesIn("abcmk003p05")).toEqual([3]);
    expect(matchesIn(`${mid(4)} 900000501 mk006p01`)).toEqual([4, 5, 6]);
  });

  it("does not take the digits of a random id for a player key", () => {
    expect(matchesIn('{"id":"deb8f3b4-680d-4377-858d-60b900037733"}')).toEqual([]);
    expect(
      matchesIn(`{"id":"deb8f3b4-680d-4377-858d-60b900037733","match_id":"${mid(20)}"}`),
    ).toEqual([20]);
  });
});
