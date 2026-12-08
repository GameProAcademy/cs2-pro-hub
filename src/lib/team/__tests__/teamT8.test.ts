import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const MIG = readFileSync("supabase/migrations/20261208230000_team_t8_analytics.sql", "utf8");
const FNS = readFileSync("src/lib/team/teamAnalytics.functions.ts", "utf8");
const UI = readFileSync("src/components/team/TeamStats.tsx", "utf8");

describe("Times T8 — analytics boundary", () => {
  it("MVP table: contract pinned, members read, only the server writes", () => {
    expect(MIG).toContain("CHECK (contract_version = 'cs2.team-match-mvp.v1')");
    expect(MIG).toContain("ALTER TABLE public.team_match_mvp ENABLE ROW LEVEL SECURITY");
    expect(MIG.match(/GRANT[^;]*TO\s+(anon|authenticated)\b[^;]*;/gi)).toEqual([
      "GRANT SELECT ON public.team_match_mvp TO authenticated;",
    ]);
  });
  it("never writes official metrics or the individual score; uses pro-score-v1 as is", () => {
    expect(FNS).not.toMatch(
      /from\("(match_metrics|matches|player_dna_snapshots)"\)\s*\.(insert|update|upsert|delete)/,
    );
    expect(FNS).toContain('s.state === "READY" ? s.score : null');
    expect(FNS).not.toMatch(/teamScore|team_score/);
  });
  it("response carries nicknames and numbers only", () => {
    const iface = FNS.slice(
      FNS.indexOf("export interface TeamStatsMatch"),
      FNS.indexOf("const num ="),
    );
    expect(iface).not.toMatch(/steam|participant|userId|playerId|email/i);
    expect(UI).toContain("team.stats.pairsNote");
  });
});
