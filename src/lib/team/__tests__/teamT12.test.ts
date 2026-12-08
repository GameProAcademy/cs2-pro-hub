import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const MIG = readFileSync("supabase/migrations/20261209010000_team_t12_review_playbook.sql", "utf8");
const FNS = readFileSync("src/lib/team/teamReview.functions.ts", "utf8");
const UI = readFileSync("src/components/team/TeamReview.tsx", "utf8");

describe("Times T12 — review and playbook", () => {
  it("at most 2 open actions per session, enforced in the database", () => {
    expect(MIG.match(/status = 'open'\) >= 2 THEN/g)?.length).toBe(2);
    expect(MIG).toContain("TEAM_REVIEW_ACTION_LIMIT");
  });
  it("reviews only on the team's own matches; writing requires manage_reviews; members read", () => {
    expect(MIG).toContain("AND tm.match_id::text = r->>'match_id'");
    expect(MIG.match(/team_can\([^)]*'manage_reviews'\)/g)?.length).toBeGreaterThanOrEqual(4);
    expect(MIG).not.toMatch(/GRANT[^;]*TO\s+anon/i);
    expect(MIG).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL)[^;]*TO authenticated/i);
  });
  it("no culprit ranking: findings never carry player identities to the browser", () => {
    expect(FNS).not.toMatch(/actor_steam_id[^\n]*return|steam_id64[^\n]*data:/);
    const page = FNS.slice(
      FNS.indexOf("export interface TeamReviewPage"),
      FNS.indexOf("export const getTeamReview"),
    );
    expect(page).not.toMatch(/steam|player|nickname/i);
    expect(UI).not.toMatch(/nickname/);
  });
  it("playbook: duplicate starts a fresh op log; favorites are per user; links only to own matches", () => {
    expect(MIG).toContain("'dup-' || replace(gen_random_uuid()::text, '-', '')");
    expect(MIG).toContain("USING (user_id = auth.uid())");
    expect(MIG).toMatch(
      /link_team_board[\s\S]*team_matches WHERE team_id = _team AND match_id = _match_id/,
    );
    expect(MIG).toContain("DELETE FROM public.team_reviews WHERE team_id = _t.id;");
  });
});
