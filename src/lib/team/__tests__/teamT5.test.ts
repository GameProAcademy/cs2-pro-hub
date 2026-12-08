import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  matchesFilters,
  type FinderFilters,
  type FinderTeam,
} from "@/lib/team/teamFinder.functions";

const MIG = readFileSync("supabase/migrations/20261208160000_team_t5_finder.sql", "utf8");
const FNS = readFileSync("src/lib/team/teamFinder.functions.ts", "utf8");

const base: FinderFilters = {
  region: null,
  language: null,
  role: null,
  teamType: null,
  recruitingOnly: false,
  withCoach: "any",
  vacancy: "any",
  day: null,
  period: null,
  map: null,
  country: null,
  score: null,
};
const team = (over: Partial<FinderTeam> = {}): FinderTeam => ({
  slug: "veneno-esports",
  name: "Veneno",
  tag: null,
  logoUrl: null,
  region: "south_america",
  country: "BR",
  languages: ["pt-BR"],
  teamType: "competitive",
  description: "",
  starters: 3,
  substitutes: 0,
  hasCoach: false,
  recruiting: true,
  applied: false,
  listing: {
    roles: ["awp", "entry"],
    starterSlots: 2,
    substituteSlots: 0,
    coachSlot: false,
    scoreMin: 40,
    scoreMax: 80,
    languages: ["pt-BR"],
    maps: ["mirage"],
    days: [1, 3],
    periods: ["night"],
    requirements: "",
    instructions: "",
  },
  ...over,
});

describe("Times T5 — Team Finder", () => {
  it("filters by listing only when the team is recruiting (full teams stay visible, read-only)", () => {
    expect(matchesFilters(team(), { ...base, role: "awp" })).toBe(true);
    expect(matchesFilters(team(), { ...base, role: "igl" })).toBe(false);
    expect(matchesFilters(team({ recruiting: false }), base)).toBe(true);
    expect(matchesFilters(team({ recruiting: false }), { ...base, role: "awp" })).toBe(false);
    expect(matchesFilters(team({ recruiting: false }), { ...base, recruitingOnly: true })).toBe(
      false,
    );
  });

  it("applies schedule, map, vacancy, coach and score filters", () => {
    expect(matchesFilters(team(), { ...base, day: 1, period: "night", map: "mirage" })).toBe(true);
    expect(matchesFilters(team(), { ...base, day: 6 })).toBe(false);
    expect(matchesFilters(team(), { ...base, vacancy: "substitute" })).toBe(false);
    expect(matchesFilters(team(), { ...base, withCoach: "yes" })).toBe(false);
    expect(matchesFilters(team(), { ...base, score: 50 })).toBe(true);
    expect(matchesFilters(team(), { ...base, score: 90 })).toBe(false);
  });

  it("keeps the database boundary: RLS, no anon, own LFT only, accept goes through an invite", () => {
    for (const tb of [
      "team_player_preferences",
      "team_recruitment_listings",
      "team_applications",
    ]) {
      expect(MIG).toContain(`ALTER TABLE public.${tb} ENABLE ROW LEVEL SECURITY`);
    }
    expect(MIG).not.toMatch(/GRANT[^;]*TO\s+anon/i);
    expect(MIG).toContain("USING (user_id = auth.uid() OR public.is_admin_master(auth.uid()))");
    expect(MIG).toMatch(
      /INSERT INTO public\.team_invites[\s\S]*'public_id', _a\.applicant_user_id/,
    );
    expect(MIG).toContain("TEAM_PUBLIC_PROFILE_REQUIRED");
  });

  it("returns applicant public id only when the individual profile is public", () => {
    expect(FNS.replace(/\s+/g, " ")).toContain(
      'publicId: pr?.["public_profile"] ? ((pr?.["public_id"] as string | null) ?? null) : null',
    );
    expect(FNS).not.toMatch(/select\([^)]*email/);
  });
});
