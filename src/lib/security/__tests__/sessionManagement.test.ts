/**
 * Security Program Phase 5 — own sessions, takeover alerts. SQL behaviour: pgTAP
 * scripts/security/sql-harness/60_session_management.test.sql.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const { deviceLabel } = await import("@/lib/security/sessions");
const { renderSecurityAlert, SECURITY_ALERT_EVENTS } =
  await import("@/lib/email/securityAlerts.templates");

const read = (p: string) => readFileSync(p, "utf8");
const MIGRATION = read("supabase/migrations/20261211110000_security_session_management.sql");

describe("session functions (contract)", () => {
  it("only the caller's own rows, only from a fully active (and MFA-verified) session", () => {
    expect(MIGRATION.match(/caller_account_access\(\) <> 'full'/g)?.length).toBe(3);
    expect(MIGRATION).toMatch(/WHERE s\.user_id = auth\.uid\(\)/);
    expect(MIGRATION).toMatch(
      /DELETE FROM auth\.sessions WHERE id = _session_id AND user_id = auth\.uid\(\)/,
    );
  });
  it("never returns tokens or IP addresses", () => {
    const select = MIGRATION.slice(
      MIGRATION.indexOf("RETURN QUERY"),
      MIGRATION.indexOf("LIMIT 50"),
    );
    expect(select).not.toMatch(/\bip\b|token|refresh_token_hmac/);
  });
  it("is not callable anonymously", () => {
    expect(MIGRATION).toMatch(/REVOKE ALL ON FUNCTION public\.my_sessions\(\) FROM PUBLIC, anon/);
    expect(MIGRATION).toMatch(
      /REVOKE ALL ON FUNCTION public\.revoke_my_session\(uuid\) FROM PUBLIC, anon/,
    );
  });
});

describe("device label", () => {
  it("summarises the user agent without showing it", () => {
    expect(
      deviceLabel(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
      ),
    ).toBe("Chrome · Windows");
    expect(
      deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Version/17.0 Mobile Safari/604.1"),
    ).toBe("Safari · iOS");
    expect(deviceLabel(null)).toBe("—");
  });
});

describe("takeover alerts", () => {
  it("render in five languages with the real state and no link that signs in", () => {
    for (const locale of ["pt-BR", "pt-PT", "en", "es", "fr"] as const)
      for (const event of SECURITY_ALERT_EVENTS) {
        const m = renderSecurityAlert({
          event,
          locale,
          name: "Ana<script>",
          at: new Date("2026-12-10T20:00:00Z"),
          secondFactorOn: true,
          activeSessions: 2,
        });
        expect(m.text).toContain("2026-12-10 20:00 UTC");
        expect(m.html).not.toContain("<script>");
        expect(m.text).toContain("https://gamepro.network/settings/security");
        expect(m.text).not.toMatch(/auth\/link|#t=|token/i);
      }
  });
  it("go only to the account's own address, at most once per event every 10 minutes", () => {
    const fn = read("src/lib/security/securityAlerts.functions.ts");
    expect(fn).toContain(".middleware([requireActiveAccount])");
    expect(fn).toContain("resolveRecipient(context.userId)");
    expect(fn).toContain("to: r.email");
    expect(fn).toMatch(
      /idempotencyKey: `secalert:\$\{context\.userId\}:\$\{data\.event\}:\$\{bucket\}`/,
    );
    expect(fn).toContain('kind: "security_notice"');
  });
  it("fire after password change, MFA changes and ending sessions", () => {
    expect(read("src/components/profile/PasswordCard.tsx")).toContain('event: "password_changed"');
    // Advanced Defense §1.2: the server sends it after a verified enable / disable code.
    const sf = read("src/lib/security/secondFactor.functions.ts");
    expect(sf).toContain('event: purpose === "enable" ? "mfa_enabled" : "mfa_disabled"');
    expect(read("src/components/security/SessionsCard.tsx")).toContain('event: "sessions_ended"');
  });
});
