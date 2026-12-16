/**
 * Security Program Phase 3 — Cloudflare Turnstile server-side verification and wiring.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import {
  TURNSTILE_ALLOWED_HOSTNAMES,
  turnstileAllowedHostnames,
  verifyTurnstileToken,
} from "@/lib/security/turnstile.server";

const read = (p: string) => readFileSync(p, "utf8");
const reply = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));
const ok = { success: true, hostname: "gamepro.network", action: "account_support" };
const run = (fetchImpl: unknown, token: string | null = "tok", secret: string | null = "s") =>
  verifyTurnstileToken(
    { token, action: "account_support", remoteIp: "203.0.113.1" },
    { secret, fetchImpl: fetchImpl as typeof fetch, timeoutMs: 50 },
  );

describe("verifyTurnstileToken", () => {
  it("is off (and calls nobody) while no secret is configured", async () => {
    const f = reply(ok);
    expect(await run(f, "tok", null)).toEqual({ ok: true, mode: "disabled" });
    expect(f).not.toHaveBeenCalled();
  });
  it("rejects a missing or oversized token without calling Cloudflare", async () => {
    const f = reply(ok);
    expect(await run(f, null)).toEqual({ ok: false, reason: "missing" });
    expect(await run(f, "x".repeat(2049))).toEqual({ ok: false, reason: "missing" });
    expect(f).not.toHaveBeenCalled();
  });
  it("accepts a valid token for the right host and action", async () => {
    expect(await run(reply(ok))).toEqual({ ok: true, mode: "verified" });
  });
  it("rejects invalid, expired and replayed tokens", async () => {
    for (const code of ["invalid-input-response", "timeout-or-duplicate"])
      expect(await run(reply({ success: false, "error-codes": [code] }))).toEqual({
        ok: false,
        reason: "invalid",
      });
  });
  it("rejects a token solved on another hostname or for another action", async () => {
    expect(await run(reply({ ...ok, hostname: "evil.example" }))).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(await run(reply({ ...ok, action: "login" }))).toEqual({ ok: false, reason: "invalid" });
  });
  it("reports Cloudflare outages / timeouts as unavailable (the caller's fail policy decides)", async () => {
    expect(await run(reply({}, 503))).toEqual({ ok: false, reason: "unavailable" });
    const hang = vi.fn(
      (_u: unknown, init: { signal: AbortSignal }) =>
        new Promise((_r, rej) =>
          init.signal.addEventListener("abort", () => rej(new Error("abort"))),
        ),
    );
    expect(await run(hang)).toEqual({ ok: false, reason: "unavailable" });
  });
  it("sends the secret only to Cloudflare and never logs the token", () => {
    const src = read("src/lib/security/turnstile.server.ts");
    expect(src).not.toMatch(/console\./);
    expect(src).toContain('"https://challenges.cloudflare.com/turnstile/v0/siteverify"');
    for (const f of ["src/components/security/Turnstile.tsx", "src/routes/login.tsx"])
      expect(read(f)).not.toMatch(/TURNSTILE_SECRET_KEY/);
  });
});

describe("allowed hostnames per environment", () => {
  it("defaults to production and accepts a valid staging override", () => {
    expect(turnstileAllowedHostnames(undefined)).toEqual(TURNSTILE_ALLOWED_HOSTNAMES);
    expect(turnstileAllowedHostnames("  ")).toEqual(TURNSTILE_ALLOWED_HOSTNAMES);
    expect(turnstileAllowedHostnames("cs2pro-web.site-f51.workers.dev")).toEqual([
      "cs2pro-web.site-f51.workers.dev",
    ]);
    expect(turnstileAllowedHostnames("A.example.com, b.example.com")).toEqual([
      "a.example.com",
      "b.example.com",
    ]);
  });
  it("a malformed override fails closed to the production list", () => {
    for (const bad of ["*", "evil", "https://x.com", "a..com", "x.com,", "x.com, *.y.com"])
      expect(turnstileAllowedHostnames(bad), bad).toEqual(
        bad === "x.com," ? ["x.com"] : TURNSTILE_ALLOWED_HOSTNAMES,
      );
  });
  it("a staging token is refused by production and accepted where it was configured", async () => {
    const staging = { ...ok, hostname: "cs2pro-web.site-f51.workers.dev" };
    const args = { token: "tok", action: "account_support" };
    const base = { secret: "s", timeoutMs: 50 };
    expect(
      await verifyTurnstileToken(args, {
        ...base,
        fetchImpl: reply(staging) as unknown as typeof fetch,
        allowedHostnames: TURNSTILE_ALLOWED_HOSTNAMES,
      }),
    ).toEqual({ ok: false, reason: "invalid" });
    expect(
      await verifyTurnstileToken(args, {
        ...base,
        fetchImpl: reply(staging) as unknown as typeof fetch,
        allowedHostnames: ["cs2pro-web.site-f51.workers.dev"],
      }),
    ).toEqual({ ok: true, mode: "verified" });
  });
});

describe("wiring", () => {
  it("sign-in, sign-up, reset and the password re-authentication pass the token to the auth server", () => {
    // PX 2.0: the token comes from obtain() (waits for the invisible check), never stale state.
    const login = read("src/routes/login.tsx");
    expect(login).toMatch(/const cap = await loginCaptcha\.obtain\(\);/);
    expect(login).toMatch(/options: \{ captchaToken: cap\.token \}/);
    expect(login).toMatch(/const cap = await resetCaptcha\.obtain\(\);/);
    expect(read("src/routes/register.tsx")).toMatch(/captchaToken: cap\.token/);
    expect(read("src/components/profile/PasswordCard.tsx")).toMatch(/captchaToken: cap\.token/);
    expect(read("src/routes/account-support.tsx")).toMatch(/captchaToken: cap\.token/);
    for (const f of [
      "src/routes/login.tsx",
      "src/routes/register.tsx",
      "src/components/profile/PasswordCard.tsx",
      "src/routes/account-support.tsx",
    ])
      expect(read(f), f).not.toContain('"captcha.required"');
  });
  it("the public support form verifies server-side and only an outage is tolerated", () => {
    const src = read("src/lib/support/accountSupport.functions.ts");
    expect(src).toContain('action: "account_support"');
    expect(src).toContain(
      'if (!captcha.ok && captcha.reason !== "unavailable") return { ok: false, reason: "captcha" }',
    );
  });
});

describe("auth-server CAPTCHA refusals are reported as such", () => {
  it("maps captcha errors to their own message, before any other mapping", async () => {
    const { authErrorKey, signUpErrorKey, isCaptchaError } = await import("@/lib/auth");
    const msg = "captcha protection: request disallowed (captcha verification process failed)";
    expect(isCaptchaError(msg)).toBe(true);
    expect(authErrorKey(msg)).toBe("captcha.failed");
    expect(signUpErrorKey(msg)).toBe("captcha.failed");
    expect(authErrorKey("Invalid login credentials")).toBe("login.invalidCredentials");
  });
  it("a refused password reset never claims the e-mail was sent", () => {
    const src = read("src/routes/login.tsx");
    const refuse = src.indexOf("if (resetError && isCaptchaError(resetError.message))");
    expect(refuse).toBeGreaterThan(0);
    expect(refuse).toBeLessThan(src.indexOf('setNotice(t("login.forgotSent"))'));
  });
  it("the password change tells a CAPTCHA refusal apart from a wrong password", () => {
    expect(read("src/lib/security/verifyCurrentPassword.ts")).toContain('? "captcha" : "wrong"');
    expect(read("src/components/profile/PasswordCard.tsx")).toContain(
      'passwordOk === "captcha" ? "captcha.failed"',
    );
  });
});

describe("PX 2.0 — verification states (no false challenge message)", () => {
  it("decides from the real widget state", async () => {
    const { turnstileDecision } = await import("@/components/security/Turnstile");
    const d = (
      status: Parameters<typeof turnstileDecision>[0]["status"],
      token: string | null = null,
    ) => turnstileDecision({ enabled: true, status, token });
    // nothing configured → nothing to verify
    expect(turnstileDecision({ enabled: false, status: "idle", token: null })).toBe("proceed");
    // invisible approval → proceed with the token
    expect(d("success", "tok")).toBe("proceed");
    // still checking → WAIT (never "confirm the challenge")
    expect(d("loading")).toBe("wait");
    expect(d("pending")).toBe("wait");
    expect(d("idle")).toBe("wait");
    // Cloudflare really shows a challenge → ask for it
    expect(d("interaction_required")).toBe("interaction");
    // expired / interaction timeout → say it expired
    expect(d("expired")).toBe("expired");
    // script blocked / widget error → the auth server decides (and refuses when enforced)
    expect(d("error")).toBe("proceed");
  });
  it("the widget wires every Cloudflare callback and shows the hint only on interaction", () => {
    const src = read("src/components/security/Turnstile.tsx");
    for (const cb of [
      '"before-interactive-callback"',
      '"after-interactive-callback"',
      '"expired-callback"',
      '"timeout-callback"',
      '"error-callback"',
      '"unsupported-callback"',
    ])
      expect(src, cb).toContain(cb);
    expect(src).toContain('status === "interaction_required" ? (');
    expect(src).toContain("TURNSTILE_WAIT_MS = 15_000");
  });
  it("texts exist in the five languages", async () => {
    const dicts = await Promise.all([
      import("@/i18n/locales/pt-BR").then((m) => m.ptBR as Record<string, string>),
      import("@/i18n/locales/en").then((m) => m.en as Record<string, string>),
      import("@/i18n/locales/es").then((m) => m.es as Record<string, string>),
      import("@/i18n/locales/fr").then((m) => m.fr as Record<string, string>),
      import("@/i18n/locales/pt-PT").then((m) => m.ptPT as Record<string, string>),
    ]);
    for (const d of dicts)
      for (const k of [
        "captcha.checking",
        "captcha.interaction",
        "captcha.expired",
        "captcha.timeout",
      ])
        expect(d[k], k).toBeTruthy();
  });
});

describe("PX 2.0 fechamento — site key still loading", () => {
  it("a submit waits while the key is read, then follows the widget", async () => {
    const { turnstileDecision } = await import("@/components/security/Turnstile");
    // No key yet and the query still pending: never proceed without protection.
    expect(
      turnstileDecision({ enabled: false, keyPending: true, status: "idle", token: null }),
    ).toBe("wait");
    // Key read and Turnstile not configured: nothing to verify.
    expect(
      turnstileDecision({ enabled: false, keyPending: false, status: "idle", token: null }),
    ).toBe("proceed");
    // Key read, widget still checking: wait.
    expect(
      turnstileDecision({ enabled: true, keyPending: false, status: "pending", token: null }),
    ).toBe("wait");
  });

  it("obtain() reads the key at decision time and re-checks when it arrives", () => {
    const src = readFileSync("src/components/security/Turnstile.tsx", "utf8");
    expect(src).toContain("keyPending: keyState.current.keyPending");
    expect(src).toContain("const enabled = !!keyState.current.siteKey;");
    expect(src).toMatch(
      /useEffect\(\(\) => \{\s*keyState\.current = \{ siteKey, keyPending \};\s*for \(const w of waiters\.current\) w\(\);\s*\}, \[siteKey, keyPending\]\);/,
    );
  });
});
