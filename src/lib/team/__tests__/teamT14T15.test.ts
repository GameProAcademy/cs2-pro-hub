import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const MIG = readFileSync(
  "supabase/migrations/20261209030000_team_t14_t15_opponents_calendar.sql",
  "utf8",
);
const FNS = readFileSync("src/lib/team/teamOpponents.functions.ts", "utf8");

describe("Times T14/T15 — opponents and calendar", () => {
  it("opponent matches only from the team's own matches; no external fetch", () => {
    expect(MIG).toMatch(
      /link_team_opponent_match[\s\S]*team_matches WHERE team_id = _team AND match_id = _match_id/,
    );
    expect(FNS).not.toMatch(/fetch\(|https?:\/\//);
  });
  it("staff (owner/coach) write; members read; no anon; purge covers both", () => {
    expect(MIG).toContain("m.admin_role IN ('owner','coach') OR m.is_coach");
    expect(MIG).not.toMatch(/GRANT[^;]*TO\s+anon/i);
    expect(MIG).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL)[^;]*TO authenticated/i);
    expect(MIG).toContain("DELETE FROM public.team_opponents WHERE team_id = _t.id;");
    expect(MIG).toContain("DELETE FROM public.team_events WHERE team_id = _t.id;");
  });
  it("events: date window and end after start; links only to own opponent/board", () => {
    expect(MIG).toContain("_start > now() + interval '180 days'");
    expect(MIG).toContain("CHECK (ends_at IS NULL OR ends_at > starts_at)");
    expect(MIG).toContain("public.team_board_team((_e->>'board_id')::uuid) IS DISTINCT FROM _team");
  });
});
