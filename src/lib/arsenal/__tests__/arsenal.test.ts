import { describe, expect, it } from "vitest";

import {
  EFFICIENCY_MIN_DAMAGE_EVENTS,
  arsenalCategory,
  buildArsenal,
  canonicalWeapon,
  resolveHitWeapon,
  type ArsenalKillRow,
  type ArsenalMatchMeta,
  type ArsenalUsageRow,
} from "../arsenal";

const ME = "76561190000000001";
const OPP = "76561190000000002";
const MATE = "76561190000000003";

const meta = (
  id: string,
  map = "de_mirage",
  playedAt = "2026-11-01T00:00:00Z",
  rounds = 24,
): ArsenalMatchMeta => ({
  matchId: id,
  map,
  playedAt,
  roundsPlayed: rounds,
});

let tick = 0;
function kill(p: Partial<ArsenalKillRow> & { matchId: string }): ArsenalKillRow {
  tick += 10;
  return {
    round: 1,
    tick,
    actor: ME,
    victim: OPP,
    weapon: "ak47",
    headshot: false,
    distance: 10,
    hitgroup: "chest",
    wallbang: false,
    noscope: false,
    thruSmoke: false,
    inAir: false,
    actorSide: "T",
    victimSide: "CT",
    otherName: "enemy",
    me: ME,
    ...p,
  };
}
const shot = (
  matchId: string,
  weapon: string,
  round = 1,
  events = 1,
  side = "T",
): ArsenalUsageRow => ({
  kind: "shot",
  matchId,
  round,
  side,
  weapon,
  shotWeapon: null,
  hitgroup: null,
  events,
  damage: null,
});
const hit = (
  matchId: string,
  weapon: string,
  damage: number,
  opts: Partial<ArsenalUsageRow> = {},
): ArsenalUsageRow => ({
  kind: "damage",
  matchId,
  round: 1,
  side: "T",
  weapon,
  shotWeapon: null,
  hitgroup: "chest",
  events: 1,
  damage,
  ...opts,
});

describe("weapon names", () => {
  it("canonicalizes prefixes, knives and P2000", () => {
    expect(canonicalWeapon("weapon_AK47")).toBe("ak47");
    expect(canonicalWeapon("knife_karambit")).toBe("knife");
    expect(canonicalWeapon("p2000")).toBe("hkp2000");
    expect(canonicalWeapon("")).toBeNull();
  });
  it("categories: no grenades or world as weapons", () => {
    expect(arsenalCategory("ak47")).toBe("rifle");
    expect(arsenalCategory("nova")).toBe("shotgun");
    expect(arsenalCategory("negev")).toBe("machinegun");
    expect(arsenalCategory("usp_silencer")).toBe("pistol");
    expect(arsenalCategory("taser")).toBe("special");
    expect(arsenalCategory("hegrenade")).toBeNull();
    expect(arsenalCategory("inferno")).toBeNull();
    expect(arsenalCategory("world")).toBeNull();
  });
  it("hit names: same-tick shot, then single variant used, else unresolved", () => {
    expect(resolveHitWeapon("m4a1", "m4a1_silencer", new Set())).toBe("m4a1_silencer");
    expect(resolveHitWeapon("m4a1", null, new Set(["m4a1_silencer"]))).toBe("m4a1_silencer");
    expect(resolveHitWeapon("m4a1", null, new Set(["m4a1"]))).toBe("m4a1");
    expect(resolveHitWeapon("m4a1", null, new Set(["m4a1", "m4a1_silencer"]))).toBeNull();
    expect(resolveHitWeapon("hkp2000", null, new Set())).toBeNull();
    expect(resolveHitWeapon("ak47", "glock", new Set())).toBe("ak47");
  });
});

describe("perspective", () => {
  const m = "m1";
  const r = buildArsenal(
    [meta(m)],
    [
      kill({ matchId: m }),
      kill({ matchId: m, headshot: true }),
      // team kill
      kill({ matchId: m, victim: MATE, victimSide: "T" }),
      // killed by enemy AWP
      kill({
        matchId: m,
        actor: OPP,
        victim: ME,
        weapon: "awp",
        actorSide: "CT",
        victimSide: "T",
        otherName: "sniper",
      }),
      // suicide, world, team-killed
      kill({ matchId: m, actor: ME, victim: ME, weapon: "hegrenade" }),
      kill({ matchId: m, actor: null, victim: ME, weapon: "world" }),
      kill({ matchId: m, actor: MATE, victim: ME, actorSide: "T", victimSide: "T" }),
      // utility kill: a kill but not a weapon kill
      kill({ matchId: m, weapon: "hegrenade" }),
    ],
    [
      shot(m, "ak47", 1, 30),
      hit(m, "ak47", 50),
      hit(m, "hegrenade", 40),
      shot(m, "hegrenade", 1, 1),
    ],
  );
  it("kills by the player as killer only; team kills apart", () => {
    const ak = r.weapons.find((w) => w.weapon === "ak47")!;
    expect(ak.kills).toBe(2);
    expect(ak.headshots).toBe(1);
    expect(r.totals.teamKills).toBe(1);
    expect(r.totals.killsUnidentified).toBe(1);
  });
  it("deaths by enemy weapon; suicide, world and team-killed apart; AWP never in own arsenal", () => {
    expect(r.deathsBy).toEqual([expect.objectContaining({ weapon: "awp", deaths: 1 })]);
    expect(r.totals).toMatchObject({ deaths: 1, suicides: 1, worldDeaths: 1, teamKilled: 1 });
    expect(r.weapons.some((w) => w.weapon === "awp")).toBe(false);
    expect(r.opponents[0]).toMatchObject({ name: "sniper", deaths: 1, topWeapon: "awp" });
  });
  it("grenade throws are not shots; utility damage kept apart", () => {
    expect(r.totals.shots).toBe(30);
    expect(r.totals.utilityDamage).toBe(40);
    expect(r.totals.damage).toBe(50);
  });
});

describe("efficiency", () => {
  it("needs the minimum sample and ranks by damage per round, deterministically", () => {
    const metas = [meta("a"), meta("b")];
    const usage: ArsenalUsageRow[] = [];
    // AK: 25 hits over 6 rounds = high sample; Deagle: 3 hits (insufficient)
    for (let r = 1; r <= 6; r++) usage.push(shot("a", "ak47", r, 10));
    for (let i = 0; i < EFFICIENCY_MIN_DAMAGE_EVENTS + 5; i++)
      usage.push(hit("a", "ak47", 30, { round: (i % 6) + 1 }));
    usage.push(
      shot("b", "deagle", 1, 3),
      hit("b", "deagle", 90),
      hit("b", "deagle", 90),
      hit("b", "deagle", 90),
    );
    const r = buildArsenal(metas, [], usage);
    const ak = r.weapons.find((w) => w.weapon === "ak47")!;
    const de = r.weapons.find((w) => w.weapon === "deagle")!;
    expect(ak.efficiency).toBe("RANKED");
    expect(ak.damagePerRound).toBe(125);
    expect(de.efficiency).toBe("INSUFFICIENT_SAMPLE");
    expect(r.highlights.mostEfficient?.weapon).toBe("ak47");
    expect(r.highlights.pistolMostEfficient).toBeNull();
    expect(r.highlights.pistolMostUsed?.weapon).toBe("deagle");
  });
  it("no data → null highlights, never zero rows", () => {
    const r = buildArsenal([meta("x")], [], []);
    expect(r.weapons).toEqual([]);
    expect(r.highlights.mostUsed).toBeNull();
    expect(r.matches).toBe(0);
    expect(r.notMeasuredMatches).toBe(1);
  });
});

describe("filters, feats and sources", () => {
  const metas = [
    meta("a", "de_mirage", "2026-10-01T00:00:00Z"),
    meta("b", "de_nuke", "2026-11-01T00:00:00Z"),
    meta("faceit", "de_nuke", "2026-11-02T00:00:00Z"),
  ];
  const kills = [
    kill({ matchId: "a", round: 3 }),
    kill({ matchId: "a", round: 3 }),
    kill({ matchId: "a", round: 3, distance: 42 }),
    kill({ matchId: "b", round: 1, actorSide: "CT", victimSide: "T", weapon: "m4a1_silencer" }),
  ];
  it("map, side and match filters", () => {
    expect(buildArsenal(metas, kills, [], { map: "de_nuke" }).totals.kills).toBe(1);
    expect(buildArsenal(metas, kills, [], { side: "T" }).totals.kills).toBe(3);
    expect(buildArsenal(metas, kills, [], { matchId: "b" }).weapons[0]!.weapon).toBe(
      "m4a1_silencer",
    );
  });
  it("a match with no canonical events (native FACEIT) is NOT_MEASURED, not zero", () => {
    const r = buildArsenal(metas, kills, []);
    expect(r.matches).toBe(2);
    expect(r.notMeasuredMatches).toBe(1);
  });
  it("multi-kills and feats carry their context", () => {
    const r = buildArsenal(metas, kills, []);
    expect(r.combat.multiKills.k3).toBe(1);
    const round = r.feats.find((f) => f.key === "mostKillsRound")!;
    expect(round).toMatchObject({ value: 3, matchId: "a", round: 3, map: "de_mirage" });
    expect(r.feats.find((f) => f.key === "longestKill")).toMatchObject({
      value: 42,
      weapon: "ak47",
    });
  });
  it("is deterministic regardless of input order", () => {
    const a = buildArsenal(metas, kills, []);
    const b = buildArsenal([...metas].reverse(), [...kills].reverse(), []);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});
