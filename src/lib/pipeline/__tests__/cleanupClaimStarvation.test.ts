import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * W3 (17/12/2026): with the scheduler's batch of 10, the ten oldest expired jobs in cs2pro were all
 * permanently ineligible, so claim_demo_cleanup_jobs claimed 0 every minute while 29 were eligible.
 * Proven on cs2pro inside a rolled-back transaction: the fixed function claimed 10, 10, 9, then 0
 * (29 distinct jobs); live, the 03:39 and 03:40 UTC scheduler runs then closed 10 + 10.
 */
const sql = readFileSync(
  resolve("supabase/migrations/20261217040000_demo_cleanup_claim_skip_ineligible.sql"),
  "utf8",
);

describe("demo cleanup claim does not starve on ineligible jobs", () => {
  it("scans a bounded window past ineligible candidates and stops at the wanted count", () => {
    expect(sql).toContain("LIMIT _scan");
    expect(sql).toContain("EXIT WHEN _claimed >= _wanted;");
    expect(sql).toMatch(/_scan integer := LEAST\(.*\* 20, 1000\);/);
    expect(sql).not.toMatch(/LIMIT LEAST\(GREATEST\(COALESCE\(_limit,25\),1\),100\)\s*\n\s*LOOP/);
  });

  it("keeps the gate, the skip-locked claim and the service-role-only grants", () => {
    expect(sql).toContain("public.evaluate_demo_deletion_gate(_candidate.id)");
    expect(sql).toContain("FOR UPDATE SKIP LOCKED");
    expect(sql).toContain("SET search_path = ''");
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.claim_demo_cleanup_jobs(integer, integer) FROM PUBLIC, anon, authenticated;",
    );
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.claim_demo_cleanup_jobs(integer, integer) TO service_role;",
    );
  });

  it("is not destructive", () => {
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE|DELETE FROM|ALTER TABLE)\b/i);
  });
});
