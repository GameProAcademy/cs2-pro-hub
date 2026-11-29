/** VGL 6.0 finishing — Arsenal → AI Coach (coach-arsenal-v1): the 10 required scenarios. */
import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ArsenalKillRow, ArsenalMatchMeta, ArsenalUsageRow } from "@/lib/arsenal/arsenal";
import {
  COACH_ARSENAL_MAX_WEAPONS,
  buildCoachArsenal,
  type CoachArsenal,
} from "@/lib/coach/coachArsenal";
import {
  buildCoachFacts,
  coachSystemPrompt,
  COACH_MAX_CONTEXT_CHARS,
} from "@/lib/coach/coachContext";
import { factNumbers, guardCoachReply } from "@/lib/coach/coachReplyGuard";
import { aggregate, type PlayerOverview } from "@/lib/playerOverview";
import { asRealPlayerDna, buildPlayerDnaV3 } from "@/lib/playerDnaV3";

const ME = "76561198000000001";
const OPP = "76561198000000009";

function meta(n: number): ArsenalMatchMeta {
  return {
    matchId: `00000000-0000-4000-8000-00000000000${n}`,
    map: n % 2 ? "de_mirage" : "de_nuke",
    playedAt: `2026-11-0${n}T20:00:00Z`,
    roundsPlayed: 20,
  };
}

/** Per match: AK-47 kills on T, M4A1-S kills on CT, deaths to an AWP, damage rows per weapon. */
function data(matches: number, opts: { hitgroup?: boolean; weapons?: string[] } = {}) {
  const metas = Array.from({ length: matches }, (_, i) => meta(i + 1));
  const kills: ArsenalKillRow[] = [];
  const usage: ArsenalUsageRow[] = [];
  for (const m of metas) {
    for (let r = 1; r <= 20; r++) {
      const side = r <= 10 ? "T" : "CT";
      const weapon = opts.weapons
        ? opts.weapons[r % opts.weapons.length]!
        : side === "T"
          ? "ak47"
          : "m4a1_silencer";
      kills.push({
        matchId: m.matchId,
        round: r,
        tick: r * 100,
        actor: ME,
        victim: OPP,
        weapon,
        headshot: r % 2 === 0,
        distance: r <= 5 ? 3 : r <= 15 ? 10 : 22,
        hitgroup: opts.hitgroup === false || r % 3 === 0 ? null : "head",
        wallbang: false,
        noscope: false,
        thruSmoke: null,
        inAir: false,
        actorSide: side,
        victimSide: side === "T" ? "CT" : "T",
        otherName: "SecretOpponentName",
        me: ME,
      });
      if (r % 4 === 0)
        kills.push({
          matchId: m.matchId,
          round: r,
          tick: r * 100 + 50,
          actor: OPP,
          victim: ME,
          weapon: "awp",
          headshot: false,
          distance: 30,
          hitgroup: "chest",
          wallbang: false,
          noscope: false,
          thruSmoke: false,
          inAir: false,
          actorSide: side === "T" ? "CT" : "T",
          victimSide: side,
          otherName: "SecretOpponentName",
          me: ME,
        });
      usage.push(
        {
          kind: "shot",
          matchId: m.matchId,
          round: r,
          side,
          weapon,
          shotWeapon: null,
          hitgroup: null,
          events: 6,
          damage: null,
        },
        {
          kind: "damage",
          matchId: m.matchId,
          round: r,
          side,
          weapon: weapon === "m4a1_silencer" ? "m4a1" : weapon,
          shotWeapon: weapon,
          hitgroup: "head",
          events: 2,
          damage: side === "CT" ? 120 : 90,
        },
      );
    }
  }
  return { metas, kills, usage };
}

const coach = (
  matches: number,
  extra: Partial<Parameters<typeof buildCoachArsenal>[0]> = {},
  opts = {},
) => buildCoachArsenal({ ...data(matches, opts), matchesWithoutDemo: 0, capped: false, ...extra });

const emptyOverview: PlayerOverview = {
  state: "EMPTY",
  generatedAt: "2026-11-29T00:00:00Z",
  counts: {
    total: 0,
    inFlight: 0,
    processed: 0,
    failed: 0,
    blocked: 0,
    cancelled: 0,
    identityPending: 0,
  },
  latestJobs: [],
  matches: [],
  aggregates: aggregate([]),
};
const facts = (arsenal: CoachArsenal | null) =>
  buildCoachFacts(emptyOverview, asRealPlayerDna(buildPlayerDnaV3([])), "pt-BR", { arsenal });

describe("1. complete Arsenal", () => {
  const a = coach(4)!;
  it("carries identity, per-weapon performance, style, sides, maps, with method and sample", () => {
    expect(a).toMatchObject({
      version: "coach-arsenal-v1",
      method: "arsenal-v1",
      status: "MEASURED",
    });
    expect(a.sample).toMatchObject({ matches: 4, matchesWithoutDemo: 0 });
    expect(a.efficiencyRule).toMatchObject({ minDamageEvents: 20, minRounds: 5 });
    expect(a.identity.mostKills?.label).toBeTruthy();
    expect(a.identity.mostEfficient?.label).toBe("M4A1-S"); // 120 vs 90 damage per round
    const ak = a.weapons.find((w) => w.weapon === "ak47")!;
    expect(ak).toMatchObject({ kills: 40, shots: 240, efficiency: "RANKED" });
    expect(ak.hsPercent).toBe(50);
    expect(ak.damagePerRound).toBe(90);
    expect(a.killedBy[0]).toMatchObject({ weapon: "awp", label: "AWP" });
    expect(a.style.distanceBands.length).toBeGreaterThan(0);
    expect(a.byMap.map((m) => m.map).sort()).toEqual(["de_mirage", "de_nuke"]);
  });
  it("the pistola principal is the pistol with most kills, never the most used", () => {
    const p = buildCoachArsenal({
      ...data(4, { weapons: ["glock", "glock", "glock", "deagle"] }),
      matchesWithoutDemo: 0,
      capped: false,
    })!;
    expect(p.identity.pistolMain?.weapon).toBe("glock");
  });
});

describe("2. few matches", () => {
  it("fewer than 3 demo matches → INSUFFICIENT_SAMPLE (observations, never tendencies)", () => {
    const a = coach(2)!;
    expect(a.status).toBe("INSUFFICIENT_SAMPLE");
    expect(a.bySide.CT.status).toBe("INSUFFICIENT_SAMPLE");
  });
});

describe("3. no weapon data", () => {
  it("no demo matches and none without demo → null (the Coach says nothing about weapons)", () => {
    expect(
      buildCoachArsenal({ metas: [], kills: [], usage: [], matchesWithoutDemo: 0, capped: false }),
    ).toBeNull();
  });
});

describe("4. partially measured fields", () => {
  it("hitgroups and special kills carry coverage and PARTIAL / NOT_MEASURED states", () => {
    const a = coach(4)!;
    expect(a.style.hitgroups.status).toBe("PARTIAL");
    expect(a.style.hitgroups.coveredKills).toBeLessThan(a.style.hitgroups.totalKills);
    expect(a.style.special.thruSmoke).toMatchObject({ status: "NOT_MEASURED", coveredKills: 0 });
    expect(a.style.special.wallbang.status).toBe("MEASURED");
    const none = coach(4, {}, { hitgroup: false })!;
    expect(none.style.hitgroups.status).toBe("NOT_MEASURED");
  });
});

describe("5. FACEIT matches without demo", () => {
  it("counted apart as matchesWithoutDemo; never filled, status PARTIAL", () => {
    const a = coach(4, { matchesWithoutDemo: 3 })!;
    expect(a).toMatchObject({ status: "PARTIAL", sample: { matches: 4, matchesWithoutDemo: 3 } });
    const only = buildCoachArsenal({
      metas: [],
      kills: [],
      usage: [],
      matchesWithoutDemo: 2,
      capped: false,
    })!;
    expect(only).toMatchObject({ status: "NOT_MEASURED", weapons: [], sample: { matches: 0 } });
  });
});

describe("6. CT / T separation", () => {
  it("each side has its own kills and weapons (AK-47 on T, M4A1-S on CT)", () => {
    const a = coach(4)!;
    expect(a.bySide.T.topWeapons[0]?.weapon).toBe("ak47");
    expect(a.bySide.CT.topWeapons[0]?.weapon).toBe("m4a1_silencer");
    expect(a.bySide.T.topWeapons.some((w) => w.weapon === "m4a1_silencer")).toBe(false);
    expect(a.bySide.CT.kills + a.bySide.T.kills).toBe(a.totals.kills);
  });
});

describe("7. no leak between users / of other players' data", () => {
  it("the block carries no opponent names, steam ids or match ids", () => {
    const json = JSON.stringify(coach(4));
    expect(json).not.toContain("SecretOpponentName");
    expect(json).not.toContain(OPP);
    expect(json).not.toContain(ME);
    expect(json).not.toContain("00000000-0000-4000-8000");
  });

  it("the server cache is keyed by the authenticated user: user B never gets user A's block", async () => {
    vi.resetModules();
    const calls: string[] = [];
    vi.doMock("@/lib/arsenal/transport", async (orig) => ({
      ...(await orig<typeof import("@/lib/arsenal/transport")>()),
      loadArsenalPayload: async (_db: unknown, userId: string) => {
        calls.push(userId);
        return userId === "user-a"
          ? { metas: [meta(1)], k: [], u: [], importedMatches: 1, capped: 0 }
          : null;
      },
    }));
    const { loadCoachArsenal, clearCoachArsenalCache } =
      await import("@/lib/coach/coachArsenal.server");
    clearCoachArsenalCache();
    const a = await loadCoachArsenal({} as never, "user-a", 1000);
    const b = await loadCoachArsenal({} as never, "user-b", 1001);
    const a2 = await loadCoachArsenal({} as never, "user-a", 1002);
    expect(a).not.toBeNull();
    expect(b).toBeNull();
    expect(a2).toBe(a);
    expect(calls).toEqual(["user-a", "user-b"]); // a2 from cache, b read for b
    vi.doUnmock("@/lib/arsenal/transport");
  });

  it("the Coach reads the Arsenal with the caller's own client and user id", () => {
    const src = readFileSync("src/lib/coach.functions.ts", "utf8");
    expect(src).toContain("loadCoachArsenal(db as never, context.userId)");
  });
});

describe("8. large Arsenal → compact context", () => {
  it("at most 8 weapons are sent, the rest only counted; the facts stay well under the limit", () => {
    const many = [
      "ak47",
      "m4a1_silencer",
      "awp",
      "deagle",
      "glock",
      "usp_silencer",
      "mp9",
      "mac10",
      "famas",
      "galilar",
      "p90",
      "ssg08",
      "tec9",
      "p250",
      "nova",
      "xm1014",
    ];
    const a = coach(12, {}, { weapons: many })!;
    expect(a.weapons).toHaveLength(COACH_ARSENAL_MAX_WEAPONS);
    expect(a.weaponsOmitted).toBe(many.length - COACH_ARSENAL_MAX_WEAPONS);
    const size = JSON.stringify(a).length;
    expect(size).toBeLessThan(9000);
    expect(JSON.stringify(facts(a)).length).toBeLessThan(COACH_MAX_CONTEXT_CHARS);
  });
});

describe("9. Coach without the Arsenal", () => {
  it("facts build normally with arsenal null; the prompt tells the Coach not to analyse weapons", () => {
    const f = facts(null);
    expect(f.arsenal).toBeNull();
    expect(f.notAvailable.some((x) => x.includes("weapon accuracy"))).toBe(true);
    const prompt = coachSystemPrompt("pt-BR");
    expect(prompt).toContain("34. Arsenal");
    expect(prompt).toContain("null means not available");
  });
  it("with the Arsenal, the side split note points to arsenal.bySide", () => {
    const f = facts(coach(4));
    expect(f.notAvailable.some((x) => x.includes("arsenal.bySide"))).toBe(true);
  });
});

describe("10. recommendations grounded in the player's numbers", () => {
  it("numbers from the Arsenal are backed by PLAYER_FACTS; invented ones are removed", () => {
    const f = facts(coach(4));
    const nums = factNumbers(f);
    expect(nums).toContain(90); // AK-47 damage per round
    expect(nums).toContain(120); // M4A1-S damage per round
    const reply = [
      "**Dados**",
      "- AK-47: 90 de dano por round com a arma; M4A1-S: 120.",
      "- Sua precisão com a AK-47 é 37,5%.",
      "**Interpretação**",
      "- Seu dano por round no CT com a M4A1-S é maior (hipótese de posicionamento).",
      "**Recomendação**",
      "- Treine duelos de média distância no CT.",
    ].join("\n");
    const g = guardCoachReply(reply, f, "pt-BR");
    expect(g.text).toContain("90 de dano por round");
    expect(g.text).not.toContain("37,5%");
    expect(g.removed.stats).toBeGreaterThan(0);
  });

  it("the prompt forbids accuracy, small-sample verdicts, opponent names and causal claims", () => {
    const p = coachSystemPrompt("en");
    for (const s of [
      "shots are NOT hits and accuracy is NOT MEASURED",
      "only weapons with efficiency RANKED may be compared",
      "never call the most used pistol the main one",
      "never opponents",
      "correlation is not cause",
    ])
      expect(p).toContain(s);
  });
});

beforeEach(() => vi.restoreAllMocks());
