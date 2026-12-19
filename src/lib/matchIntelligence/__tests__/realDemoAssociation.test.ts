/**
 * Association checks on facts extracted from a REAL FACEIT demo (de_dust2, parsed locally with
 * demoparser2 0.42.2 — see fixtures-faceit-dust2.json). The FACEIT side is a CONTROLLED fixture:
 * no real FACEIT match of this demo exists in CS2 INSIGHTS, so no real correspondence is claimed.
 * Roster SteamIDs are pseudonymised; the roster shape (10 accounts, map, final score) is real.
 */
import { describe, expect, it } from "vitest";

import { evaluateExplicitAssociation } from "../association";
import fixture from "./fixtures-faceit-dust2.json";

const players = fixture.players as string[];
const uploader = players[0]!;
const demo = {
  map: fixture.map,
  startedAt: "2026-11-10T21:00:00Z",
  scoreTeamA: fixture.final_score[0]!,
  scoreTeamB: fixture.final_score[1]!,
  steamIds: players,
};

describe("explicit association on a real FACEIT demo's facts (controlled FACEIT side)", () => {
  it("the matching FACEIT record (same roster, map, score, start) is attached", () => {
    const r = evaluateExplicitAssociation({
      target: { ...demo, scoreTeamA: 3, scoreTeamB: 13, startedAt: "2026-11-10T20:58:00Z" },
      demo,
      verifiedSteamId64: uploader,
    });
    expect(r.decision).toBe("ATTACH");
    expect(r.sharedRoster).toBe(10);
  });
  it("a FACEIT record of another dust2 match the same evening is refused", () => {
    const other = players.map((id, i) =>
      i < 5 ? id : `${id.slice(0, -1)}${(Number(id.at(-1)) + 1) % 10}`,
    );
    expect(
      evaluateExplicitAssociation({
        target: { ...demo, steamIds: other, startedAt: "2026-11-10T21:05:00Z" },
        demo,
        verifiedSteamId64: uploader,
      }).decision,
    ).toBe("REJECT_ROSTER");
  });
  it("the same demo claimed for a FACEIT match on another map is refused", () => {
    expect(
      evaluateExplicitAssociation({
        target: { ...demo, map: "de_mirage" },
        demo,
        verifiedSteamId64: uploader,
      }).decision,
    ).toBe("REJECT_MAP");
  });
  it("a player who is not in this demo cannot attach it to his FACEIT match", () => {
    expect(
      evaluateExplicitAssociation({ target: demo, demo, verifiedSteamId64: "76561190000000000" })
        .decision,
    ).toBe("REJECT_PLAYER_ABSENT");
  });
});
