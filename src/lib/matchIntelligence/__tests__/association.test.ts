import { describe, expect, it } from "vitest";

import { evaluateExplicitAssociation, type AssociationSide } from "../association";

const ME = "76561198000000001";
const players = [
  ME,
  ...Array.from({ length: 9 }, (_, i) => `765611980000001${String(i).padStart(2, "0")}`),
];

const faceit = (over: Partial<AssociationSide> = {}): AssociationSide => ({
  map: "de_mirage",
  startedAt: "2026-12-01T20:00:00Z",
  scoreTeamA: 13,
  scoreTeamB: 9,
  steamIds: players,
  ...over,
});
const demo = (over: Partial<AssociationSide> = {}): AssociationSide => ({
  map: "de_mirage",
  startedAt: "2026-12-01T20:03:10Z",
  scoreTeamA: 9,
  scoreTeamB: 13, // swapped sides are the same result
  steamIds: players,
  ...over,
});

describe("explicit association (Match Room → send this match's demo)", () => {
  it("same match: map, start, score, uploader and full roster → ATTACH", () => {
    const r = evaluateExplicitAssociation({
      target: faceit(),
      demo: demo(),
      verifiedSteamId64: ME,
    });
    expect(r.decision).toBe("ATTACH");
    expect(r.sharedRoster).toBe(10);
  });
  it("demo of another map → REJECT_MAP", () => {
    expect(
      evaluateExplicitAssociation({
        target: faceit(),
        demo: demo({ map: "de_inferno" }),
        verifiedSteamId64: ME,
      }).decision,
    ).toBe("REJECT_MAP");
  });
  it("demo of another match on the same map, hours apart → REJECT_TIME", () => {
    expect(
      evaluateExplicitAssociation({
        target: faceit(),
        demo: demo({ startedAt: "2026-12-01T23:30:00Z" }),
        verifiedSteamId64: ME,
      }).decision,
    ).toBe("REJECT_TIME");
  });
  it("a demo the uploader did not play (another player's demo) → REJECT_PLAYER_ABSENT", () => {
    const others = players.slice(1).concat("76561198999999999");
    expect(
      evaluateExplicitAssociation({
        target: faceit(),
        demo: demo({ steamIds: others }),
        verifiedSteamId64: ME,
      }).decision,
    ).toBe("REJECT_PLAYER_ABSENT");
    expect(
      evaluateExplicitAssociation({ target: faceit(), demo: demo(), verifiedSteamId64: null })
        .decision,
    ).toBe("REJECT_PLAYER_ABSENT");
  });
  it("contradicting result → REJECT_SCORE", () => {
    expect(
      evaluateExplicitAssociation({
        target: faceit(),
        demo: demo({ scoreTeamA: 13, scoreTeamB: 11 }),
        verifiedSteamId64: ME,
      }).decision,
    ).toBe("REJECT_SCORE");
  });
  it("divergent participants (FACEIT roster known) → REJECT_ROSTER", () => {
    const mixed = [
      ME,
      ...Array.from({ length: 9 }, (_, i) => `765611989000000${String(i).padStart(2, "0")}`),
    ];
    expect(
      evaluateExplicitAssociation({
        target: faceit(),
        demo: demo({ steamIds: mixed }),
        verifiedSteamId64: ME,
      }).decision,
    ).toBe("REJECT_ROSTER");
  });
  it("8 of 10 shared (substitution) is still the same match", () => {
    const sub = [...players.slice(0, 8), "76561198777777771", "76561198777777772"];
    expect(
      evaluateExplicitAssociation({
        target: faceit(),
        demo: demo({ steamIds: sub }),
        verifiedSteamId64: ME,
      }).decision,
    ).toBe("ATTACH");
  });
  it("no FACEIT roster accounts: only map + start + score + uploader all proven → ATTACH", () => {
    expect(
      evaluateExplicitAssociation({
        target: faceit({ steamIds: [] }),
        demo: demo(),
        verifiedSteamId64: ME,
      }).decision,
    ).toBe("ATTACH");
  });
  it("no FACEIT roster and a missing fact → UNVERIFIABLE (never attached on map/time alone)", () => {
    expect(
      evaluateExplicitAssociation({
        target: faceit({ steamIds: [], scoreTeamA: null, scoreTeamB: null }),
        demo: demo(),
        verifiedSteamId64: ME,
      }).decision,
    ).toBe("UNVERIFIABLE");
    expect(
      evaluateExplicitAssociation({
        target: faceit({ steamIds: [], startedAt: null }),
        demo: demo(),
        verifiedSteamId64: ME,
      }).decision,
    ).toBe("UNVERIFIABLE");
  });
  it("map names compare with or without the de_ prefix", () => {
    expect(
      evaluateExplicitAssociation({
        target: faceit({ map: "Mirage" }),
        demo: demo(),
        verifiedSteamId64: ME,
      }).decision,
    ).toBe("ATTACH");
  });
});
