/**
 * Security Program Phase 3 — Cloudflare Turnstile server-side verification and wiring.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { verifyTurnstileToken } from "@/lib/security/turnstile.server";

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

describe("wiring", () => {
  it("sign-in, sign-up, reset and the password re-authentication pass the token to the auth server", () => {
    expect(read("src/routes/login.tsx")).toMatch(
      /options: \{ captchaToken: loginCaptcha\.token \}/,
    );
    expect(read("src/routes/login.tsx")).toMatch(/captchaToken: resetCaptcha\.token/);
    expect(read("src/routes/register.tsx")).toMatch(/captchaToken: captcha\.token/);
    expect(read("src/components/profile/PasswordCard.tsx")).toMatch(/captchaToken: captcha\.token/);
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
