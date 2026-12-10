/**
 * Security Hardening 1.0 — Lovable finding "Any signed-in user can erase other users' old
 * notifications": the notification sync (a user request) used to call the service-role
 * notification_purge_expired at random. Retention now runs only from the daily pg_cron job.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const src = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("notification retention is never triggered by a user request", () => {
  it("no server code calls notification_purge_expired", () => {
    const code = src("src/lib/notifications/notifications.functions.ts");
    expect(code).not.toContain('rpc("notification_purge_expired"');
    expect(code).not.toMatch(/Math\.random\(\)\s*<\s*0\.05/);
  });

  it("the scheduled job remains the only caller", () => {
    const migration = src("supabase/migrations/20261106100000_phase401_retention_flash.sql");
    expect(migration).toContain("notification_purge_expired(v_batch)");
    expect(migration).toContain("cron.schedule(");
    const grants = src("supabase/migrations/20261105120000_notifications_goals.sql");
    expect(grants).toContain(
      "REVOKE ALL ON FUNCTION public.notification_purge_expired(integer) FROM PUBLIC, anon, authenticated;",
    );
  });
});
