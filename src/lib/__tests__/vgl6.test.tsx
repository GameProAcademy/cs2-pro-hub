/** VGL 6.0 — Arsenal wiring, i18n completeness and public whitelist. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dictionaries } from "@/i18n/config";
import { publicWeaponIdentity } from "@/lib/publicProfile/publicProfile";
import { buildArsenal, type ArsenalKillRow, type ArsenalUsageRow } from "@/lib/arsenal/arsenal";

const read = (p: string) => readFileSync(p, "utf8");

describe("VGL 6.0 wiring", () => {
  it("adds Arsenal to the game navigation", () => {
    const nav = read("src/config/navigation.ts");
    expect(nav).toContain('labelKey: "nav.arsenal"');
    expect(nav).toContain('to: "/arsenal"');
  });
  it("registers the arsenal route and match weapons tab", () => {
    expect(read("src/routes/_authenticated/arsenal.tsx")).toContain("RealArsenalPage");
    expect(read("src/components/real/RealMatchRoom.tsx")).toContain("MatchWeaponsTab");
    expect(read("src/routes/_authenticated/dashboard.tsx")).toContain("<ArsenalDashboardStrip");
  });
  it("public profile and duel render the weapon identity", () => {
    expect(read("src/components/publicProfile/PublicProfileView.tsx")).toContain(
      "<WeaponIdentityPanel",
    );
    expect(read("src/components/publicProfile/PublicDuel.tsx")).toContain("<DuelWeaponIdentity");
  });
  it("migration is SECURITY INVOKER and not executable by anon", () => {
    const sql = read("supabase/migrations/20261129140000_vgl6_arsenal_reads.sql");
    expect(sql).toMatch(/SECURITY INVOKER/);
    expect(sql).not.toMatch(/SECURITY DEFINER/);
    expect(sql).toMatch(/REVOKE[^;]*anon/i);
  });
});

describe("VGL 6.0 i18n", () => {
  it("every vgl6 key exists in all 5 languages", () => {
    const dicts = dictionaries as unknown as Record<string, Record<string, string>>;
    const langs = Object.keys(dicts);
    expect(langs.length).toBeGreaterThanOrEqual(5);
    const base = Object.keys(dicts[langs[0]!]!).filter((k) => k.startsWith("vgl6."));
    expect(base.length).toBeGreaterThan(100);
    for (const l of langs) for (const k of base) expect(dicts[l]![k], `${l}:${k}`).toBeTruthy();
  });
});

describe("VGL 6.0 public whitelist", () => {
  it("exposes no opponents, match ids or events", () => {
    const kills: ArsenalKillRow[] = Array.from({ length: 30 }, (_, i) => ({
      matchId: "m1",
      round: (i % 10) + 1,
      tick: i * 10,
      actor: "me",
      victim: "opp",
      weapon: "ak47",
      headshot: i % 2 === 0,
      distance: 10,
      hitgroup: null,
      wallbang: false,
      noscope: false,
      thruSmoke: null,
      inAir: null,
      actorSide: "T",
      victimSide: "CT",
      otherName: "SecretOpponent",
      me: true,
    })) as unknown as ArsenalKillRow[];
    const usage: ArsenalUsageRow[] = [];
    const report = buildArsenal(
      [{ matchId: "m1", map: "de_mirage", playedAt: "2026-11-01T00:00:00Z" }] as never,
      kills,
      usage,
    );
    const pub = publicWeaponIdentity(report);
    const json = JSON.stringify(pub);
    expect(json).not.toContain("SecretOpponent");
    expect(json).not.toContain('"m1"');
    expect(json).not.toContain("matchId");
  });
});
