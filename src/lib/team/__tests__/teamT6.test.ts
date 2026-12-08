import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { CANDIDATE_FIT_VERSION, candidateFit, FIT_WEIGHTS } from "@/lib/team/candidateFit";
import {
  matchesScout,
  sortScout,
  type ScoutFilters,
  type ScoutPlayer,
} from "@/lib/team/teamScout.functions";

const MIG = readFileSync("supabase/migrations/20261208180000_team_t6_player_finder.sql", "utf8");
const FNS = readFileSync("src/lib/team/teamScout.functions.ts", "utf8");

const listing = {
  roles: ["awp", "entry"],
  languages: ["pt-BR"],
  maps: ["mirage", "inferno"],
  days: [1, 3],
  periods: ["night"],
  scoreMin: 40,
  scoreMax: 80,
  region: "south_america",
};
const cand = {
  primaryRole: "awp",
  secondaryRoles: [],
  languages: ["pt-BR"],
  maps: ["mirage"],
  days: [1, 3],
  periods: ["night"],
  region: "south_america",
  proScore: 60,
};

describe("cs2.team-candidate-fit.v1", () => {
  it("is versioned, weights sum to 1 and a perfect match is 100", () => {
    expect(CANDIDATE_FIT_VERSION).toBe("cs2.team-candidate-fit.v1");
    expect(Object.values(FIT_WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(candidateFit(listing, cand).fit).toBe(100);
  });
  it("secondary role counts partially; wrong role scores 0 on that component", () => {
    const sec = candidateFit(listing, { ...cand, primaryRole: "igl", secondaryRoles: ["entry"] });
    expect(sec.parts.find((p) => p.component === "role")?.value).toBe(0.6);
    const none = candidateFit(listing, { ...cand, primaryRole: "igl" });
    expect(none.parts.find((p) => p.component === "role")?.value).toBe(0);
  });
  it("missing data is unknown, never 0 nor a match; too little data gives no fit", () => {
    const f = candidateFit(listing, { ...cand, proScore: null, maps: [] });
    expect(f.parts.find((p) => p.component === "score")?.value).toBeNull();
    expect(f.parts.find((p) => p.component === "maps")?.value).toBeNull();
    expect(f.fit).toBe(100);
    const empty = candidateFit(
      {
        roles: [],
        languages: [],
        maps: [],
        days: [],
        periods: [],
        scoreMin: null,
        scoreMax: null,
        region: null,
      },
      cand,
    );
    expect(empty.fit).toBeNull();
  });
  it("score outside the range degrades smoothly and never changes the score itself", () => {
    const c = { ...cand, proScore: 90 };
    const f = candidateFit(listing, c);
    expect(f.parts.find((p) => p.component === "score")?.value).toBeCloseTo(0.5);
    expect(c.proScore).toBe(90);
  });
});

describe("Times T6 — Player Finder", () => {
  const p = (over: Partial<ScoutPlayer>): ScoutPlayer => ({
    publicId: "ABC123",
    nickname: "x",
    status: "looking",
    title: "",
    bio: "",
    primaryRole: "awp",
    secondaryRoles: [],
    languages: ["pt-BR"],
    maps: [],
    region: null,
    country: null,
    days: [1],
    periods: ["night"],
    experience: "",
    wantsStarter: true,
    wantsSubstitute: false,
    proScore: 50,
    fit: candidateFit(listing, cand),
    favorite: false,
    favoriteNote: "",
    updatedAt: "2026-12-01",
    ...over,
  });
  const f: ScoutFilters = {
    teamId: "00000000-0000-0000-0000-000000000000",
    role: null,
    region: null,
    language: null,
    map: null,
    day: null,
    period: null,
    favoritesOnly: false,
    sort: "fit",
  };
  it("filters and sorts", () => {
    expect(matchesScout(p({}), { ...f, role: "awp", day: 1 })).toBe(true);
    expect(matchesScout(p({}), { ...f, favoritesOnly: true })).toBe(false);
    expect(matchesScout(p({ secondaryRoles: ["igl"] }), { ...f, role: "igl" })).toBe(true);
    const list = [
      p({ publicId: "A", proScore: 10 }),
      p({ publicId: "B", proScore: null }),
      p({ publicId: "C", proScore: 70 }),
    ];
    expect(sortScout(list, "score").map((x) => x.publicId)).toEqual(["C", "A", "B"]);
  });
  it("database boundary: RLS, no anon, private shortlist, helper not callable", () => {
    for (const tb of ["team_player_favorites", "team_tryouts"])
      expect(MIG).toContain(`ALTER TABLE public.${tb} ENABLE ROW LEVEL SECURITY`);
    expect(MIG).not.toMatch(/GRANT[^;]*TO\s+anon/i);
    expect(MIG).toContain(
      "REVOKE ALL ON FUNCTION public.team_scout_target(uuid, text) FROM PUBLIC, anon, authenticated",
    );
    expect(MIG).toContain("lp.status IN ('looking','open_to_offers','tryout')");
  });
  it("lists only public LFT profiles, uses pro-score-v1 untouched and hides team notes from players", () => {
    expect(FNS).toContain('.eq("public_profile", true)');
    expect(FNS).toContain('s.state === "READY" ? s.score : null');
    const mine = FNS.slice(FNS.indexOf("export const listMyTryouts"));
    expect(mine).not.toContain("notes");
    expect(FNS).not.toMatch(/select\([^)]*(email|steam)/i);
  });
});
