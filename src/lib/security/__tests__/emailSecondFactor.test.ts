/**
 * Advanced Defense §1.2 — optional two-step verification by e-mail code.
 * Database behaviour (expiry, single use, replacement, attempts, cooldown, rate limits, lock,
 * enforcement everywhere): pgTAP scripts/security/sql-harness/80_email_second_factor.test.sql.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const chain = {
      middleware: () => chain,
      inputValidator: () => chain,
      handler: (fn: unknown) => fn,
    };
    return chain;
  },
  createMiddleware: () => ({ middleware: () => ({ server: (fn: unknown) => fn }) }),
}));
vi.mock("@tanstack/react-start/server", () => ({ getRequest: () => null }));

const { generateSecondFactorCode, maskEmail } =
  await import("@/lib/security/secondFactor.functions");
const { renderSecondFactorCode } = await import("@/lib/email/secondFactorCode.templates");

const read = (p: string) => readFileSync(p, "utf8");
const FN = read("src/lib/security/secondFactor.functions.ts");
const MIG = read("supabase/migrations/20261211140000_security_email_second_factor.sql");
const LOCALES = ["pt-BR", "pt-PT", "en", "es", "fr"] as const;

describe("code generation", () => {
  it("six digits from a CSPRNG, without modulo bias", () => {
    for (let i = 0; i < 200; i++) expect(generateSecondFactorCode()).toMatch(/^\d{6}$/);
    // values at/above the rejection limit are redrawn
    const seq = [0xffffffff, 4_294_000_000, 123];
    let i = 0;
    const code = generateSecondFactorCode((a) => {
      a[0] = seq[i++]!;
      return a;
    });
    expect(code).toBe("000123");
    expect(FN).toContain("crypto.getRandomValues");
    expect(FN).not.toMatch(/Math\.random/);
  });
  it("masks the address shown to the person", () => {
    expect(maskEmail("player@example.com")).toBe("p•••@example.com");
    expect(maskEmail("broken")).toBe("•••");
  });
});

describe("e-mail template (5 languages)", () => {
  it("states the code, validity, purpose, do-not-share and what to do if it was not you", () => {
    for (const locale of LOCALES)
      for (const purpose of ["sign_in", "enable", "disable"] as const) {
        const m = renderSecondFactorCode({ code: "048213", purpose, locale, minutes: 10 });
        expect(m.text).toContain("048 213");
        expect(m.text).toMatch(/10/);
        expect(m.text).toContain("https://gamepro.network/login");
        // the preheader (inbox preview) never carries the code
        const pre = m.html.match(/<div[^>]*display:\s*none[^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? "";
        expect(pre).not.toContain("048");
        expect(m.html).not.toMatch(/auth\/link|token=/i);
      }
  });
  it("refuses anything but six digits", () => {
    expect(() =>
      renderSecondFactorCode({ code: "<b>1</b>", purpose: "sign_in", locale: "en", minutes: 10 }),
    ).toThrow();
  });
});

describe("server functions (contract)", () => {
  it("identity comes only from the verified token; the e-mail is the auth server's own", () => {
    expect(FN).toContain("context.userId");
    expect(FN).toContain("(claims as { session_id?: unknown } | null)?.session_id");
    expect(FN).toContain("db.auth.admin.getUserById(context.userId)");
    expect(FN).not.toMatch(/data\.(email|userId|sessionId)/);
    expect(FN).toMatch(/z\.object\(\{ purpose: PURPOSE \}\)\.strict\(\)/);
  });
  it("enable / disable need a fully verified session; sign-in works for the held session", () => {
    expect(
      FN.match(
        /if \(data\.purpose !== "sign_in"\) await assertActiveAccount\(context\.supabase\);/g,
      )?.length,
    ).toBe(2);
  });
  it("a code that could not be e-mailed is withdrawn; the code never leaves the server otherwise", () => {
    const send = FN.slice(
      FN.indexOf("export const sendSecondFactorCode"),
      FN.indexOf("export const verifySecondFactorCode"),
    );
    expect(send).toMatch(
      /out\.status === "failed" \|\| out\.status === "skipped"[\s\S]{0,200}second_factor_withdraw/,
    );
    expect(send).not.toMatch(/return \{[^}]*\bcode\b/);
    expect(FN).not.toMatch(/console\./);
  });
  it("repeated failures lock the step and alert the administrators", () => {
    expect(FN).toMatch(/type: "auth\.second_factor\.locked",\s*severity: "critical"/);
  });
});

describe("database (contract)", () => {
  it("bcrypt hash only, 10 minutes, 5 attempts, cooldown and limits under a per-account lock", () => {
    expect(MIG).toContain("extensions.crypt(_code, extensions.gen_salt('bf', 8))");
    expect(MIG).toContain("now() + interval '10 minutes'");
    expect(MIG).toContain("_row.attempts >= 5");
    expect(MIG).toContain("interval '60 seconds'");
    expect(MIG).toContain("_n15 >= 5 OR _n24 >= 20");
    expect(MIG).toContain("_nclient >= 20");
    expect(MIG).toContain("_fails >= 10");
    expect(MIG).toContain("pg_advisory_xact_lock(hashtextextended('second_factor:'");
  });
  it("only the service role touches the step; it holds a session everywhere until verified", () => {
    expect(MIG).toMatch(
      /REVOKE ALL ON public\.account_second_factor, public\.session_second_factor, public\.second_factor_codes FROM PUBLIC, anon, authenticated/,
    );
    expect(MIG).toContain("WHEN email_enrolled AND NOT email_verified THEN 'mfa_required'");
    expect(MIG).not.toMatch(/admin_master|is_staff|has_role/);
  });
});

describe("profile UI (§1.1)", () => {
  it("toggle shows the server-confirmed state only", () => {
    const card = read("src/components/security/MfaCard.tsx");
    expect(card).toContain("checked={enabled}");
    expect(card).toContain("const enabled = state.data?.enabled === true;");
    expect(card).toContain('onCheckedChange={(next) => void start(next ? "enable" : "disable")}');
  });
  it("security cards sit side by side in their own area, once (Profile Experience 2.0)", () => {
    const profile = read("src/routes/_authenticated/profile.tsx");
    expect(profile.match(/<MfaCard \/>/g)?.length).toBe(1);
    expect(profile.match(/<PasswordCard \/>/g)?.length).toBe(1);
    const accounts = profile.indexOf("<IdentitiesCard embedded />");
    const grid = profile.indexOf("data-profile-security");
    expect(grid).toBeGreaterThan(accounts);
    expect(profile).toContain(
      'className="grid items-stretch gap-5 md:grid-cols-2" data-profile-security',
    );
    const area = profile.slice(
      profile.indexOf('<TabsContent value="security"'),
      profile.indexOf("data-profile-account"),
    );
    expect(area).toContain("<MfaCard />");
    expect(area).toContain("<PasswordCard />");
  });
  it("new explanatory text in five languages, no authenticator apps mentioned", () => {
    const expected = {
      "pt-BR": "Além da senha, o login pede um código de 6 dígitos enviado para seu e-mail.",
      en: "Besides your password, signing in asks for a 6-digit code sent to your email.",
    } as const;
    for (const l of LOCALES) {
      const dict = read(`src/i18n/locales/${l}.ts`);
      expect(dict).toMatch(
        /"mfa\.subtitle":\s*"[^"]*6[^"]*e-?mail|"mfa\.subtitle":\s*"[^"]*6[^"]*correo/,
      );
      expect(dict).not.toMatch(/Google Authenticator|Microsoft Authenticator|1Password|Authy/);
    }
    expect(read("src/i18n/locales/pt-BR.ts")).toContain(expected["pt-BR"]);
    expect(read("src/i18n/locales/en.ts")).toContain(expected.en);
  });
});
