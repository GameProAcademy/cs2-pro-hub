import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { computeMetrics } from "@/lib/pipeline/metrics";
import { normalizeParserOutput } from "@/lib/pipeline/normalizer";
import { projectionMetricsPayload } from "@/lib/pipeline/projectionPayload";
import {
  distributeTeamDemo,
  fanoutCandidates,
  teamFanoutEnabled,
} from "@/lib/team/teamFanout.server";

import { ENEMY_A, MATE, ME, syntheticParserOutput } from "../../pipeline/__tests__/fixture";

const MIG = readFileSync("supabase/migrations/20261208220000_team_t10_fanout.sql", "utf8");
const HOOK = readFileSync("src/lib/team/teamPipeline.server.ts", "utf8");

const match = normalizeParserOutput(syntheticParserOutput);

/** Minimal db double: team members, rpc capture, a configurable rpc result per member. */
function fakeDb(results: Record<string, string | Error>) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const members = [
    { user_id: "u-me", player_id: "p-me" },
    { user_id: "u-mate", player_id: "p-mate" },
    { user_id: "u-enemy", player_id: "p-enemy" },
    { user_id: "u-nosteam", player_id: "p-nosteam" },
    { user_id: "u-absent", player_id: "p-absent" },
    // typed a SteamID into his profile but never verified it: no identity row, never a candidate
    { user_id: "u-unverified", player_id: "p-unverified" },
  ];
  // Steam OpenID identities (the only source trusted)
  const identities = [
    { player_id: "p-me", external_id: ME },
    { player_id: "p-mate", external_id: MATE },
    { player_id: "p-enemy", external_id: ENEMY_A },
    { player_id: "p-absent", external_id: "76561198000009999" },
  ];
  const chain = (rows: unknown) => {
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "is", "in"]) q[k] = () => q;
    q["maybeSingle"] = async () => ({ data: { id: "member-row" } });
    q["then"] = (r: (v: unknown) => unknown) => r({ data: rows });
    return q;
  };
  const db = {
    from: (table: string) => chain(table === "player_identities" ? identities : members),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      if (fn !== "persist_team_member_projection") return { data: null, error: null };
      const r = results[args["_member_user_id"] as string];
      if (r instanceof Error) throw r;
      return { data: r ?? "skipped:NOT_MEMBER", error: null };
    },
  };
  return { db, calls };
}

describe("Times T10 — G3 distribution (simulated data)", () => {
  it("is off unless TEAM_FANOUT_ENABLED=1", () => {
    expect(teamFanoutEnabled({})).toBe(false);
    expect(teamFanoutEnabled({ TEAM_FANOUT_ENABLED: "true" })).toBe(false);
    expect(teamFanoutEnabled({ TEAM_FANOUT_ENABLED: "1" })).toBe(true);
  });

  it("candidates: teammates present in the match, never the uploader, never without Steam", () => {
    const c = fanoutCandidates(
      match,
      [
        { userId: "u-me", steamId: ME },
        { userId: "u-mate", steamId: MATE },
        { userId: "u-x", steamId: null },
        { userId: "u-absent", steamId: "76561198000009999" },
      ],
      "u-me",
    );
    expect(c.map((x) => x.userId)).toEqual(["u-mate"]);
  });

  it("each member gets HIS OWN official metrics (same functions as the uploader), uploader untouched", async () => {
    const { db, calls } = fakeDb({
      "u-mate": "projected:pid-mate",
      "u-enemy": "skipped:OTHER_SIDE",
    });
    const out = await distributeTeamDemo(db, {
      teamId: "t",
      uploadId: "up",
      jobId: "job",
      matchId: "m",
      uploaderUserId: "u-me",
      uploaderParticipantKey: ME,
      match,
      excludedByAdmission: [],
    });
    const persisted = calls.filter((c) => c.fn === "persist_team_member_projection");
    expect(persisted.map((c) => c.args["_member_user_id"])).toEqual(["u-mate", "u-enemy"]);
    const mate = persisted[0]!.args;
    expect(mate["_participant_key"]).toBe(MATE);
    expect(mate["_uploader_participant_key"]).toBe(ME);
    expect(mate["_metrics"]).toEqual(
      JSON.parse(JSON.stringify(projectionMetricsPayload(computeMetrics(match, MATE)))),
    );
    expect(mate["_metrics"]).not.toEqual(
      JSON.parse(JSON.stringify(projectionMetricsPayload(computeMetrics(match, ME)))),
    );
    expect(out).toEqual([
      { userId: "u-mate", result: "projected" },
      { userId: "u-enemy", result: "skipped" },
    ]);
  });

  it("a failing member is isolated and recorded; the others still run", async () => {
    const { db, calls } = fakeDb({ "u-mate": new Error("BOOM"), "u-enemy": "skipped:OTHER_SIDE" });
    const out = await distributeTeamDemo(db, {
      teamId: "t",
      uploadId: "up",
      jobId: "job",
      matchId: "m",
      uploaderUserId: "u-me",
      uploaderParticipantKey: ME,
      match,
      excludedByAdmission: [],
    });
    expect(out.map((o) => o.result)).toEqual(["failed", "skipped"]);
    const rec = calls.find((c) => c.fn === "team_record_distribution");
    expect(rec?.args).toMatchObject({ _state: "failed", _reason: "BOOM" });
  });

  it("admission exclusions null the same metrics as for the uploader", async () => {
    const { db, calls } = fakeDb({ "u-mate": "projected:pid" });
    await distributeTeamDemo(db, {
      teamId: "t",
      uploadId: "up",
      jobId: "job",
      matchId: "m",
      uploaderUserId: "u-me",
      uploaderParticipantKey: ME,
      match,
      excludedByAdmission: ["adr", "matches.score_player"],
    });
    const m = calls.find((c) => c.fn === "persist_team_member_projection")!.args[
      "_metrics"
    ] as Record<string, unknown>;
    expect(m["adr"]).toBeNull();
  });

  it("database rules: service only, never writes matches, consent/opt-out/side/ownership checked", () => {
    expect(MIG).not.toMatch(/(UPDATE|INSERT INTO|DELETE FROM)\s+public\.matches\b/);
    expect(MIG).toContain("REVOKE ALL ON FUNCTION public.persist_team_member_projection");
    expect(MIG.match(/GRANT[^;]*TO\s+(anon|authenticated)\b[^;]*;/gi)).toEqual([
      "GRANT SELECT ON public.team_demo_distributions TO authenticated;",
    ]);
    for (const r of [
      "NO_CONSENT",
      "OPTED_OUT",
      "OTHER_SIDE",
      "STEAM_MISMATCH",
      "PARTICIPANT_TAKEN",
      "IS_UPLOADER",
    ])
      expect(MIG).toMatch(new RegExp(`'(skipped:)?${r}'`));
    expect(MIG).toContain("ON CONFLICT (match_id, player_id) DO UPDATE");
    expect(HOOK.indexOf("distributeTeamDemo")).toBeLessThan(
      HOOK.indexOf('db.rpc("team_detect_match"'),
    );
  });
});
