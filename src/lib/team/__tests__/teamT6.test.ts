import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CANDIDATE_FIT_VERSION,
  candidateFit,
  FIT_POINTS,
  type FitCandidate,
  type FitListing,
} from "@/lib/team/candidateFit";
import {
  matchesScout,
  sortScout,
  type ScoutFilters,
  type ScoutPlayer,
} from "@/lib/team/teamScout.functions";

const MIG = readFileSync("supabase/migrations/20261208180000_team_t6_player_finder.sql", "utf8");
const MIG_B = readFileSync("supabase/migrations/20261208190000_team_t6b_tryout_result.sql", "utf8");
const FNS = readFileSync("src/lib/team/teamScout.functions.ts", "utf8");

const listing: FitListing = {
  roles: ["awp", "entry"],
  languages: ["pt-BR"],
  maps: ["mirage", "inferno"],
  days: [1, 3],
  periods: ["night"],
  scoreMin: 40,
  scoreMax: 80,
};
const cand: FitCandidate = {
  primaryRole: "awp",
  secondaryRoles: [],
  languages: ["pt-BR", "en"],
  maps: ["mirage", "inferno"],
  days: [1, 3],
  periods: ["night"],
  proScore: 60,
};
const part = (f: ReturnType<typeof candidateFit>, c: string) =>
  f.parts.find((p) => p.component === c);

describe("cs2.team-candidate-fit.v1 (plan §6.6)", () => {
  it("uses the plan's points (35/20/20/15/10) and a perfect match is 100", () => {
    expect(CANDIDATE_FIT_VERSION).toBe("cs2.team-candidate-fit.v1");
    expect(FIT_POINTS).toEqual({ role: 35, level: 20, availability: 20, language: 15, maps: 10 });
    const f = candidateFit(listing, cand);
    expect(f.fit).toBe(100);
    expect(f.parts.every((p) => p.mark === "yes")).toBe(true);
  });
  it("secondary role is 20/35 (~); no wanted role is ✗ with a factual reason", () => {
    const sec = candidateFit(listing, { ...cand, primaryRole: "igl", secondaryRoles: ["entry"] });
    expect(part(sec, "role")).toMatchObject({ points: 20, mark: "partial" });
    expect(part(sec, "role")?.reason).toEqual({ code: "role_secondary", values: ["entry"] });
    const none = candidateFit(listing, { ...cand, primaryRole: "igl" });
    expect(part(none, "role")).toMatchObject({
      points: 0,
      mark: "no",
      reason: { code: "role_none" },
    });
  });
  it("level: inside 20, within one band (10 pts) 10, outside 0 — the score itself is untouched", () => {
    expect(part(candidateFit(listing, { ...cand, proScore: 85 }), "level")?.points).toBe(10);
    expect(part(candidateFit(listing, { ...cand, proScore: 95 }), "level")?.points).toBe(0);
    const c = { ...cand, proScore: 85 };
    candidateFit(listing, c);
    expect(c.proScore).toBe(85);
  });
  it("availability is the share of overlapping days/periods; maps = overlap ÷ team pool", () => {
    const f = candidateFit(listing, { ...cand, days: [1], maps: ["mirage"] });
    expect(part(f, "availability")?.points).toBe(15);
    expect(part(f, "maps")?.points).toBe(5);
  });
  it("criteria without data are 'not informed', never zero; fewer than 2 informed → no fit", () => {
    const f = candidateFit(listing, { ...cand, proScore: null, maps: [] });
    expect(part(f, "level")).toMatchObject({ points: null, mark: "unknown", reason: null });
    expect(part(f, "maps")).toMatchObject({ points: null, mark: "unknown" });
    expect(f.fit).toBe(100);
    const bare: FitListing = {
      roles: [],
      languages: [],
      maps: [],
      days: [],
      periods: [],
      scoreMin: null,
      scoreMax: null,
    };
    expect(candidateFit(bare, cand).fit).toBeNull();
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
    goal: "competitive",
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
    scoreMin: null,
    scoreMax: null,
    goal: null,
    slot: "any",
    favoritesOnly: false,
    sort: "fit",
  };
  it("filters (role, day, level range, goal, starter/sub, shortlist) and sorts", () => {
    expect(matchesScout(p({}), { ...f, role: "awp", day: 1 })).toBe(true);
    expect(matchesScout(p({}), { ...f, favoritesOnly: true })).toBe(false);
    expect(matchesScout(p({ secondaryRoles: ["igl"] }), { ...f, role: "igl" })).toBe(true);
    expect(matchesScout(p({}), { ...f, scoreMin: 60 })).toBe(false);
    expect(matchesScout(p({ proScore: null }), { ...f, scoreMax: 90 })).toBe(false);
    expect(matchesScout(p({}), { ...f, slot: "substitute" })).toBe(false);
    expect(matchesScout(p({}), { ...f, goal: "casual" })).toBe(false);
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
    expect(MIG + MIG_B).not.toMatch(/GRANT[^;]*TO\s+anon/i);
    expect(MIG).toContain(
      "REVOKE ALL ON FUNCTION public.team_scout_target(uuid, text) FROM PUBLIC, anon, authenticated",
    );
    expect(MIG).toContain("lp.status IN ('looking','open_to_offers','tryout')");
  });
  it("tryout approval issues an invite and never touches the roster (plan §6.7)", () => {
    expect(MIG_B).toContain("result IN ('pending','approved','rejected')");
    expect(MIG_B).toMatch(/set_team_tryout_result[\s\S]*INSERT INTO public\.team_invites/);
    expect(MIG_B).not.toMatch(/INSERT INTO public\.team_members/);
    expect(MIG_B).toContain("link it instead of losing the link");
  });
  it("lists only public LFT profiles, uses pro-score-v1 untouched and hides team notes from players", () => {
    expect(FNS).toContain('.eq("public_profile", true)');
    expect(FNS).toContain('s.state === "READY" ? s.score : null');
    const mine = FNS.slice(FNS.indexOf("export const listMyTryouts"));
    expect(mine).not.toContain("notes");
    expect(FNS).not.toMatch(/select\([^)]*(email|steam)/i);
  });
});
