/**
 * Security Program Phase 2 — OPTIONAL MFA. The database behaviour is tested with pgTAP
 * (scripts/security/sql-harness/50_optional_mfa.test.sql); here: the migration only affects
 * accounts that enrolled, the server middleware maps it, every sign-in path asks for the second
 * step, and nothing in the app can change another account's factors.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@tanstack/react-start", () => ({
  createMiddleware: () => ({ middleware: () => ({ server: (fn: unknown) => fn }) }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { mfa: {} } } }));

const { assertActiveAccount, ACCOUNT_INACTIVE_ERROR, MFA_REQUIRED_ERROR } =
  await import("@/lib/security/requireActiveAccount");
const { normalizeTotp } = await import("@/lib/security/mfa");
const { isSetupAllowedPath } = await import("@/config/onboarding");

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const MIGRATION = read("supabase/migrations/20261211100000_security_optional_mfa.sql");
const client = (data: unknown) => ({ rpc: vi.fn(async () => ({ data, error: null })) });

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "__tests__") walk(p, out);
    } else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

describe("optional MFA — database contract", () => {
  it("only an account with a VERIFIED factor and a non-AAL2 session is held back", () => {
    expect(MIGRATION).toMatch(/f\.status::text = 'verified'/);
    expect(MIGRATION).toMatch(
      /WHEN mfa_enrolled AND coalesce\(aal, ''\) <> 'aal2' THEN 'mfa_required'/,
    );
    // The assurance level comes from the auth server's session row, never from the JWT.
    expect(MIGRATION).toMatch(/SELECT s\.aal::text FROM auth\.sessions s/);
    expect(MIGRATION).not.toMatch(/request\.jwt\.claim[^\n]*aal/);
  });
  it("does not require MFA from anyone (no role check, no enrolment forced)", () => {
    expect(MIGRATION).not.toMatch(/admin_master|user_roles|is_staff|has_role/);
    expect(MIGRATION).not.toMatch(/INSERT INTO auth\.mfa_factors|DELETE FROM auth\.mfa_factors/);
  });
  it("revocation still wins: a missing/expired session is 'none' before any MFA branch", () => {
    const none = MIGRATION.indexOf("WHEN uid IS NULL OR NOT live THEN 'none'");
    const mfa = MIGRATION.indexOf("THEN 'mfa_required'");
    expect(none).toBeGreaterThan(0);
    expect(mfa).toBeGreaterThan(none);
  });
  it("the PostgREST hook refuses AAL1 requests of enrolled accounts with MFA_REQUIRED", () => {
    expect(MIGRATION).toMatch(/RAISE EXCEPTION 'MFA_REQUIRED' USING ERRCODE = '42501'/);
    expect(MIGRATION).toMatch(/RAISE EXCEPTION 'ACCOUNT_SESSION_INACTIVE'/);
  });
});

describe("optional MFA — server middleware", () => {
  it("maps mfa_required to its own error and still fails closed", async () => {
    await expect(assertActiveAccount(client("mfa_required"))).rejects.toThrow(MFA_REQUIRED_ERROR);
    await expect(assertActiveAccount(client("none"))).rejects.toThrow(ACCOUNT_INACTIVE_ERROR);
    await expect(assertActiveAccount(client("full"))).resolves.toBeUndefined();
  });
});

describe("optional MFA — client", () => {
  it("accepts exactly six digits", () => {
    expect(normalizeTotp("123456")).toBe("123456");
    expect(normalizeTotp(" 123 456 ")).toBe("123456");
    expect(normalizeTotp("12345")).toBeNull();
    expect(normalizeTotp("12345a")).toBeNull();
    expect(normalizeTotp("1234567")).toBeNull();
  });

  it("every sign-in path asks for the second step before the sign-in check", () => {
    for (const f of [
      "src/routes/auth/gamepro.tsx",
      "src/routes/auth/link.tsx",
      "src/routes/auth/faceit.tsx",
    ]) {
      const src = read(f);
      const mfa = src.indexOf('(await mfaStep()) === "verify"');
      expect(mfa, f).toBeGreaterThan(0);
      const check = Math.max(src.indexOf("checkSignIn()"), src.indexOf("finishSignIn("));
      expect(check, f).toBeGreaterThan(mfa);
    }
    // The step is detected by the DATABASE (hook answer), not by a client-side flag.
    expect(read("src/lib/security/mfa.ts")).toMatch(/error\?\.message === MFA_REQUIRED_DB_ERROR/);
    expect(read("src/routes/mfa.tsx")).toContain("finishSignIn(data.user.id, returnTo)");
    expect(read("src/lib/security/postSignIn.ts")).toContain("checkSignIn()");
  });

  it("the authenticated area sends a pending second step to /mfa instead of signing out", () => {
    const src = read("src/routes/_authenticated/route.tsx");
    expect(src).toMatch(/if \(status === "mfa"\) return \{ user: null, mfa: true as const \};/);
    expect(src.indexOf('status === "mfa"')).toBeLessThan(src.indexOf("supabase.auth.signOut()"));
    expect(src).toContain('<NavigateOnce to="/mfa"');
    expect(read("src/lib/auth.ts")).toContain(
      'if (error?.message === "MFA_REQUIRED") return "mfa";',
    );
  });

  it("legacy authenticator factors can only be removed with a current app code; the password lives at the GamePro ID", () => {
    const card = read("src/components/security/MfaCard.tsx");
    const proof = card.indexOf("await verifyTotp(f.id, value)");
    const unenroll = card.indexOf("supabase.auth.mfa.unenroll({ factorId: f.id })");
    expect(proof).toBeGreaterThan(0);
    expect(unenroll).toBeGreaterThan(proof);
    // No authenticator enrolment is offered any more.
    expect(card).not.toContain("mfa.enroll(");
    const pw = read("src/components/profile/PasswordCard.tsx");
    expect(pw).toContain('"/account/security"');
    expect(pw).not.toContain("supabase.auth.updateUser(");
    expect(pw).not.toContain("supabase.auth.signInWithPassword(");
  });

  it("no app code can read or change another account's factors (no admin MFA API)", () => {
    for (const f of walk(join(process.cwd(), "src"))) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/auth\.admin\.mfa|mfa\.deleteFactor|mfa_factors/);
    }
  });

  it("the security page is reachable before activation and exists in five languages", () => {
    expect(isSetupAllowedPath("/settings/security")).toBe(true);
    for (const l of ["pt-BR", "pt-PT", "en", "es", "fr"]) {
      const dict = read(`src/i18n/locales/${l}.ts`);
      for (const k of ["mfa.optional", "mfa.challengeTitle", "mfa.noEmail", "secpage.title"])
        expect(dict, `${l} ${k}`).toContain(`"${k}"`);
    }
  });
});
