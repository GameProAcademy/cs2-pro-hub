import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const MIG = readFileSync("supabase/migrations/20261208200000_team_t7_retention.sql", "utf8");
const ROUTE = readFileSync("src/routes/api/public/team-retention-cron.ts", "utf8");
const ADMIN = readFileSync("src/components/admin/TeamAdminPanel.tsx", "utf8");

const CANONICAL = [
  "matches",
  "match_participants",
  "match_metrics",
  "player_dna_snapshots",
  "player_profiles",
  "demo_jobs",
  "profiles",
];

describe("Times T7 — retention after dissolution", () => {
  it("purges only archived teams past purge_after; suspended teams are never purged", () => {
    expect(MIG).toContain(
      "WHERE status = 'archived' AND purge_after IS NOT NULL AND purge_after <= now()",
    );
    expect(MIG).toContain("FOR UPDATE SKIP LOCKED");
  });

  it("never writes canonical or individual tables", () => {
    for (const tb of CANONICAL) {
      expect(MIG).not.toMatch(new RegExp(`(DELETE FROM|UPDATE|INSERT INTO)\\s+public\\.${tb}\\b`));
    }
  });

  it("keeps audit rows anonymized and the team as a tombstone", () => {
    expect(MIG).toContain(
      "UPDATE public.team_roster_history SET user_id = NULL, actor_user_id = NULL",
    );
    expect(MIG).toContain("reason = NULL, before = NULL, after = NULL");
    expect(MIG).toContain("status = 'purged'");
    expect(MIG).toContain("ON DELETE SET NULL");
  });

  it("runs automatically and only for the scheduler / service role", () => {
    expect(MIG).toContain("cron.schedule('team-retention'");
    expect(MIG).toContain(
      "REVOKE ALL ON FUNCTION public.team_retention_run(int) FROM PUBLIC, anon, authenticated",
    );
    expect(MIG).not.toMatch(/GRANT[^;]*TO\s+(anon|authenticated)/i);
  });

  it("media route reuses the scheduler auth and returns counts only", () => {
    expect(ROUTE).toContain("authenticatePipelineCronRequest(request)");
    // W3: removal goes through the Storage/R2 switch (Supabase in Lovable, R2 on the Worker).
    expect(ROUTE).toContain('compatRemove(db, "team-media", paths)');
    expect(ROUTE).not.toMatch(/path[s]?\s*[:,]\s*paths\b.*Response/);
    expect(ROUTE).toMatch(/Response\.json\(\{\s*ok/);
  });

  it("admin dates follow the viewer's locale (no hard-coded pt-BR)", () => {
    expect(ADMIN).not.toContain('"pt-BR")');
    expect(ADMIN).toContain("team.admin.purgeAfter");
  });
});
