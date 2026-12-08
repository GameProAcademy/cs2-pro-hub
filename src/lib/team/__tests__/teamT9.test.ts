import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { teamRoundScore } from "@/lib/team/teamMatches.functions";

const MIG = readFileSync("supabase/migrations/20261208210000_team_t9_matches.sql", "utf8");
const HOOK = readFileSync("src/lib/team/teamPipeline.server.ts", "utf8");
const JOBS = readFileSync("src/lib/pipeline/jobs.server.ts", "utf8");
const FNS = readFileSync("src/lib/team/teamMatches.functions.ts", "utf8");

describe("Times T9 — team matches", () => {
  it("counts the team's rounds from its side in each round (halftime swap)", () => {
    const rounds = [1, 2, 13, 14].map((round, i) => ({
      round,
      winningSide: ["CT", "T", "T", "CT"][i] ?? null,
    }));
    const side = new Map([
      [1, "CT"],
      [2, "CT"],
      [13, "T"],
      [14, "T"],
    ]);
    expect(teamRoundScore(rounds, side)).toEqual({ won: 2, lost: 2 });
    expect(teamRoundScore(rounds, new Map([[1, "CT"]]))).toBeNull();
    expect(teamRoundScore([], side)).toBeNull();
  });

  it("G5: >= 3 recognized members on the same side; side from the first round; no side = not counted", () => {
    expect(MIG).toContain("IF coalesce(_n, 0) < 3 THEN");
    expect(MIG).toContain("_full := _n >= 5;");
    expect(MIG).toContain("ORDER BY rp.round_number LIMIT 1), _fallback)");
    expect(MIG).toMatch(/HAVING public\.team_participant_side\([^)]*\) IS NOT NULL/);
    expect(MIG).toContain("tm.joined_at <= _at AND (tm.left_at IS NULL OR tm.left_at > _at)");
  });

  it("only reads canonical tables and keeps detection server-only", () => {
    for (const tb of [
      "matches",
      "match_participants",
      "match_metrics",
      "round_players",
      "demo_jobs",
      "uploads",
      "player_profiles",
    ])
      expect(MIG).not.toMatch(new RegExp(`(INSERT INTO|UPDATE|DELETE FROM)\\s+public\\.${tb}\\b`));
    expect(MIG).toContain(
      "REVOKE ALL ON FUNCTION public.team_detect_match(uuid, uuid) FROM PUBLIC, anon, authenticated",
    );
    expect(MIG).not.toMatch(/GRANT[^;]*TO\s+anon/i);
    expect(MIG).toContain("DELETE FROM public.team_matches WHERE team_id = _t.id;");
  });

  it("pipeline hook is best-effort, isolated and after the uploader's projection", () => {
    const at = JOBS.indexOf("afterTeamProjection");
    expect(at).toBeGreaterThan(JOBS.indexOf("refreshPlayerDnaSnapshot(db, player.id)"));
    expect(HOOK).toMatch(/try \{[\s\S]*\} catch/);
    expect(HOOK).not.toMatch(/throw /);
    expect(HOOK).toContain('db.rpc("team_register_upload"');
    expect(MIG).toContain(
      "REVOKE ALL ON FUNCTION public.team_register_upload(uuid, uuid) FROM PUBLIC, anon, authenticated",
    );
    expect(MIG).toContain(
      "(m.admin_role = 'owner' OR coalesce((m.permissions->>'upload_demo')::boolean, false))",
    );
  });

  it("never returns SteamIDs or participant keys to the browser", () => {
    const iface = FNS.slice(
      FNS.indexOf("export interface TeamMatchRow"),
      FNS.indexOf("export function teamRoundScore"),
    );
    expect(iface).not.toMatch(/steam|participant|userId|playerId/i);
  });
});
