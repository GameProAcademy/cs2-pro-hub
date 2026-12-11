# CS2 PRO Security Program — Phase 3: Cloudflare Turnstile (Free) — 2026-12-10

Service: **Cloudflare Turnstile, Free plan** — $0, unlimited challenges, up to 20 widgets,
10 hostnames per widget (https://developers.cloudflare.com/turnstile/plans). No card, no usage billing,
no upgrade. Lovable Cloud has a native CAPTCHA setting (Users → Settings → Advanced → CAPTCHA) that
supports Turnstile and verifies the token **in the auth server** for sign-up, sign-in and reset.

## What was built (code is inert until the owner configures the keys)

| Flow                                     | Token goes to                               | Server-side verification                                                       | Fail policy (documented)                                                                                                                                                                                                                                             |
| ---------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in `/login`                         | `signInWithPassword(options.captchaToken)`  | auth server (Lovable CAPTCHA setting)                                          | **fail-closed** by the auth server when CAPTCHA is on. Admin access guarantee: existing sessions keep working; if Cloudflare is down the owner switches CAPTCHA off in the Lovable panel (no code change).                                                           |
| Sign-up `/register`                      | `signUp(options.captchaToken)`              | auth server                                                                    | fail-closed (new accounts can wait)                                                                                                                                                                                                                                  |
| Password reset (forgot)                  | `resetPasswordForEmail({captchaToken})`     | auth server                                                                    | fail-closed                                                                                                                                                                                                                                                          |
| Password change re-auth (`PasswordCard`) | `signInWithPassword(options.captchaToken)`  | auth server                                                                    | fail-closed (same as sign-in)                                                                                                                                                                                                                                        |
| Public support form `/account-support`   | `sendAccountSupportMessage({captchaToken})` | **our server** `verifyTurnstileToken` → siteverify with `TURNSTILE_SECRET_KEY` | missing / invalid / expired / replayed / wrong hostname / wrong action → **refused**; Cloudflare outage or 5 s timeout → **accepted**, DB limits (3/h client, 5/day e-mail, 60/h global) + honeypot still apply, so a locked-out person keeps a way to reach support |

Token handling: single-use (`reset()` after every submit; Cloudflare rejects reuse with
`timeout-or-duplicate`), never logged or stored (test enforces no `console.` in the verifier),
hostname allowlist `gamepro.network`/`www.gamepro.network`, action bound per form, `idempotency_key`
sent, ≤ 2048 chars. The widget script is only loaded when a site key exists.

If the widget cannot load (blocked network), the client does not block itself: it submits without a
token and the **server** decides (auth server when CAPTCHA is on; our policy above for the form).

## Tests

`src/lib/security/__tests__/turnstile.test.ts`: disabled without secret, missing/oversize token,
valid, invalid, replay (`timeout-or-duplicate`), wrong hostname, wrong action, 503, timeout, no secret
in client files, wiring of all 5 flows. ESLint 0 errors, TS 0, build OK.

## Owner actions (PENDENTE — I cannot create accounts or handle secrets)

1. Cloudflare dashboard (free account) → Turnstile → Add widget: name `GamePro`, hostnames
   `gamepro.network`, `www.gamepro.network`, mode _Managed_. Copy **Site Key** and **Secret Key**.
2. Lovable → project → Cloud → Secrets: `TURNSTILE_SITE_KEY` = Site Key (public);
   `TURNSTILE_SECRET_KEY` = Secret Key (server only; used by the support form).
3. Publish (the app must send tokens **before** step 4).
4. Lovable → Cloud → Users → Settings → Advanced → CAPTCHA → Cloudflare Turnstile → paste the
   **Secret Key** → save.
5. Tell me — I validate sign-in/sign-up/reset/support in production.
   Rollback: switch CAPTCHA off in the panel and/or delete `TURNSTILE_SITE_KEY` (widget disappears).

## Status

IMPLEMENTADO, NÃO VALIDADO (in production it stays inactive until steps 1–4).

## Production validation — 2026-12-11 (after the owner configured the keys)

Owner: widget `CS2 PRO Production` (Managed, hostnames `gamepro.network`, `www.gamepro.network`),
secrets `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` in Lovable Cloud, CAPTCHA (Turnstile) enabled
in Lovable Cloud → Users → Advanced. Keys were never printed, logged or committed.

Finding during validation (fixed immediately): Lovable secrets reach the **live** app only after a
publish. Until the publish of main `086a4bfb` (bundle `index-C66hu7Yc`, 2026-12-11 ~03:00 UTC) the live
app rendered no widget and sent no token, so with CAPTCHA already on in the auth server new sign-ins,
sign-ups and resets were being refused. After the publish the widget is served.

| Test (production)                                                  | Expected                                          | Result                                                                          |
| ------------------------------------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------------------------- |
| Widget served on the live app                                      | script + widget, site key of `CS2 PRO Production` | ✅ api.js loaded; challenge URL carries the widget's 24-char site key (`…f_QN`) |
| Auth server, sign-in, **no token**                                 | refused                                           | ✅ 400 captcha                                                                  |
| Auth server, sign-in, **invalid token**                            | refused                                           | ✅ 400 captcha                                                                  |
| Auth server, sign-in, **valid token** (non-existent probe account) | CAPTCHA passes, credentials refused               | ✅ 400 invalid credentials (captcha passed)                                     |
| Auth server, **reused token**                                      | refused                                           | ✅ 400 captcha                                                                  |
| Auth server, **expired token** (328 s old)                         | refused                                           | ✅ 400 captcha                                                                  |
| Auth server, sign-up no token / invalid                            | refused, no account created                       | ✅ 400 captcha ×2                                                               |
| Auth server, password reset no token / invalid                     | refused                                           | ✅ 400 captcha ×2                                                               |
| Our server (support form), **invalid token**                       | refused, nothing stored                           | ✅ "Confirme a verificação anti-robô"; 0 rows                                   |
| Our server, **valid token**                                        | accepted                                          | ✅ `{ok:true}`, 1 test row, support e-mail `accepted`                           |
| Our server, **replayed token** (same request again)                | refused                                           | ✅ `reason: "captcha"`                                                          |
| Logs                                                               | no token / key stored                             | ✅ `security_events` 0 rows matching key/token patterns                         |
| Existing sessions (admins included)                                | keep working (refresh is not CAPTCHA-gated)       | ✅ signed-in test session kept working throughout                               |

UX fix found by these tests (PR #599): an auth-server CAPTCHA refusal was shown as a generic error
(sign-in/sign-up), as "senha atual incorreta" (password change) and as **"e-mail enviado"** (password
reset). Now a dedicated message in 5 languages.

Fail policy confirmed: auth flows are fail-closed at the auth server (no bypass); if Cloudflare is down
the owner can switch CAPTCHA off in Lovable Cloud (sessions already open are unaffected); the support
form tolerates only a Cloudflare outage/timeout and still applies its database limits.
Not executed: a real password sign-in with a real account (I never type passwords) — the owner should
sign in once in production; the widget is `interaction-only`, so most people see nothing.
Mobile/5 languages: the widget follows the browser language; our messages exist in 5 languages
(tests); a real mobile device was not available here.
