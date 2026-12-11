/** Security Program Phase 9 — event writer contract (SQL behaviour: pgTAP 70_security_events). */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn(async () => ({ data: "id", error: null }));
const alert = vi.fn(async () => "sent");
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc } }));
vi.mock("@/lib/admin/adminAlerts.server", () => ({ sendAdminAlert: alert }));

const { recordSecurityEvent, securityClientHash } =
  await import("@/lib/security/securityEvents.server");
const MIGRATION = readFileSync("supabase/migrations/20261211130000_security_events.sql", "utf8");

beforeEach(() => {
  rpc.mockClear();
  alert.mockClear();
});

describe("recordSecurityEvent", () => {
  it("writes through the service-role function with only validated identifiers", async () => {
    await recordSecurityEvent({
      type: "auth.second_factor.failed",
      severity: "warning",
      outcome: "failure",
      source: "app",
      userId: "not-a-uuid",
      sessionId: "5e55a000-0000-4000-8000-00000000000a",
      context: { attempt: 2 },
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    const [fn, args] = rpc.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(fn).toBe("record_security_event");
    expect(args["_user_id"]).toBeNull();
    expect(args["_session_id"]).toBe("5e55a000-0000-4000-8000-00000000000a");
    expect(alert).not.toHaveBeenCalled();
  });
  it("ignores malformed event types", async () => {
    await recordSecurityEvent({
      type: "DROP TABLE",
      severity: "info",
      outcome: "success",
      source: "app",
    });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("alerts admins only for critical events, deduplicated per type and hour", async () => {
    await recordSecurityEvent({
      type: "worker.auth_failed",
      severity: "critical",
      outcome: "denied",
      source: "worker",
      alert: { detail: "x", path: "/admin" },
    });
    const call = alert.mock.calls[0] as unknown as [{ kind: string; dedupeKey: string }];
    expect(call[0].kind).toBe("security_incident");
    expect(call[0].dedupeKey).toMatch(/^worker\.auth_failed:\d{4}-\d{2}-\d{2}T\d{2}$/);
  });
  it("never throws when the database is unavailable", async () => {
    rpc.mockRejectedValueOnce(new Error("down"));
    await expect(
      recordSecurityEvent({ type: "a.b", severity: "info", outcome: "success", source: "app" }),
    ).resolves.toBeUndefined();
  });
  it("hashes the client address instead of storing it", async () => {
    const h = await securityClientHash(new Headers({ "cf-connecting-ip": "203.0.113.9" }));
    expect(h).toMatch(/^[a-f0-9]{32}$/);
    expect(h).not.toContain("203");
    expect(await securityClientHash(new Headers({ "x-forwarded-for": "1.2.3.4" }))).toBeNull();
  });
});

describe("log protection (migration contract)", () => {
  it("is append-only, readable only by the master admin, written only by the service role", () => {
    expect(MIGRATION).toMatch(/IF TG_OP IN \('UPDATE', 'TRUNCATE'\) THEN/);
    expect(MIGRATION).toMatch(/USING \(public\.is_admin_master\(auth\.uid\(\)\)\)/);
    expect(MIGRATION).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.record_security_event\([^)]*\) TO service_role/,
    );
    expect(MIGRATION).toMatch(
      /\(pass\|token\|secret\|code\|otp\|cookie\|authori\|api_\?key\|bearer\|jwt\|signature\|hmac\)/,
    );
    expect(MIGRATION).toContain("interval '180 days'");
  });
});
