import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  TEAM_COACH_PROMPT_VERSION,
  teamCoachContext,
  teamCoachSystemPrompt,
} from "@/lib/team/coach/teamCoachPrompt";

const FNS = readFileSync("src/lib/team/coach/teamCoach.functions.ts", "utf8");
const MIG = readFileSync("supabase/migrations/20261209020000_team_t13_coach.sql", "utf8");

describe("Times T13 — Team Coach", () => {
  it("own prompt: evidence, small samples, no team score, no blame, user language", () => {
    expect(TEAM_COACH_PROMPT_VERSION).toBe("team-coach-v1");
    const p = teamCoachSystemPrompt("fr");
    expect(p).toContain("français");
    expect(p).toMatch(/NO team score/);
    expect(p).toMatch(/cite its evidence/);
    expect(p).toMatch(/do not rank players or assign blame/i);
  });
  it("context holds team aggregates only — no SteamIDs, emails or account ids", () => {
    const ctx = teamCoachContext({
      stats: null,
      findings: null,
      openActions: ["Retake B com 2 flashes"],
      playbook: [],
    });
    expect(ctx).toContain("Retake B com 2 flashes");
    expect(ctx).not.toMatch(/steam|email|user_id/i);
  });
  it("isolated from the individual coach; same provider chain (owner decision 2026-12-21)", () => {
    expect(FNS).not.toMatch(/coachPersona|coachContext|buildCoachContext|coachSections/);
    expect(FNS).not.toMatch(/AI_FALLBACK_PROVIDER|AI_PRIMARY_PROVIDER/);
    expect(FNS).toContain("team_assistant_begin");
    expect(FNS).toContain("team_assistant_finish");
  });
  it("hourly limit per team, service-only usage log, purged with the team", () => {
    expect(MIG).toContain("interval '1 hour') >= _limit");
    expect(MIG).toContain("REVOKE ALL ON public.team_coach_usage FROM PUBLIC, anon, authenticated");
    expect(MIG).toContain("DELETE FROM public.team_coach_usage WHERE team_id = _t.id;");
  });
});
