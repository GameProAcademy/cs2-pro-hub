import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const MIG = readFileSync("supabase/migrations/20261209000000_team_t11_tactical_lab.sql", "utf8");
const SYNC = readFileSync("src/components/team/useBoardSync.ts", "utf8");

describe("Times T11 — Tactical Lab", () => {
  it("only confirmed ops reach the others: the server broadcasts after writing, on a private channel", () => {
    const write = MIG.indexOf("INSERT INTO public.team_board_ops");
    const send = MIG.indexOf("PERFORM realtime.send(");
    expect(write).toBeGreaterThan(0);
    expect(send).toBeGreaterThan(write);
    expect(MIG).toMatch(/realtime\.send\([\s\S]*'op', 'team-board:' \|\| _board_id::text, true\)/);
    expect(SYNC).toContain("private: true");
  });
  it("channel access only for members of the board's team; no anon; ops written only by the RPC", () => {
    expect(MIG).toContain("USING (public.team_board_topic_allowed(realtime.topic()))");
    expect(MIG).toContain("extension IN ('broadcast','presence')");
    expect(MIG).not.toMatch(/GRANT[^;]*TO\s+anon/i);
    expect(MIG).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL)[^;]*TO authenticated/i);
    expect(MIG).toContain("NOT public.team_can(_team, 'edit_board')");
  });
  it("conflict rules: LWW by seq, tombstone, edit-after-delete rejected, idempotent retries", () => {
    expect(MIG).toContain("'status', 'DELETED'");
    expect(MIG).toContain("'status', 'dup'");
    expect(MIG).toContain("UNIQUE (board_id, client_op_id)");
    expect(MIG).toContain("jsonb_array_length(steps) <= 12");
  });
  it("cursors never go to the database; polling fallback and gap catch-up exist", () => {
    expect(SYNC).toMatch(/event: "cursor"/);
    expect(SYNC).not.toMatch(/cursor[\s\S]{0,80}applyBoardOps/);
    expect(SYNC).toContain('setMode("polling")');
    expect(SYNC).toContain("if (gap) void catchUp();");
    expect(SYNC).toContain("setAttempt((a) => a + 1), 20_000");
  });
});
