import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  resolve("supabase/migrations/20261217060000_revoke_trigger_function_execute.sql"),
  "utf8",
);

describe("W6 — SECURITY DEFINER trigger functions are not callable through the API", () => {
  it.each([
    "player_profiles_public_id_guard",
    "security_events_role_change",
    "security_events_status_change",
  ])("%s: EXECUTE revoked from PUBLIC, anon and authenticated", (name) => {
    expect(sql).toContain(
      `REVOKE ALL ON FUNCTION public.${name}() FROM PUBLIC, anon, authenticated;`,
    );
  });

  it("only revokes (no drop, no grant)", () => {
    expect(sql).not.toMatch(/\b(DROP|GRANT|ALTER TABLE|DELETE)\b/);
  });
});
