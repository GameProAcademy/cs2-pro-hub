# CS2 PRO Security Program — Phase 5: sessions and accounts (2026-12-10)

## `/settings/security` (new page; also allowed before activation)

| Feature                              | How                                                                                                                                         | Status       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| List own sessions, current marked    | RPC `my_sessions()` (own rows, live only, ≤ 50; device label from user agent; **no token, no IP**)                                          | IMPLEMENTADO |
| End one session                      | RPC `revoke_my_session(id)` deletes the own `auth.sessions` row (refresh tokens cascade); the current one is refused (`SESSION_IS_CURRENT`) | IMPLEMENTADO |
| End all others / sign out everywhere | auth server `signOut({scope:"others" \| "global"})` (native, no parallel layer)                                                             | IMPLEMENTADO |
| Recent activity                      | last sign-in (`profiles.last_login_at`, written by `checkSignIn`) + start/last activity of each session                                     | IMPLEMENTADO |
| Change password                      | existing `PasswordCard` (current password + e-mail nonce; + TOTP when MFA on; + Turnstile when on)                                          | reused       |
| MFA status / manage                  | `MfaCard` (Phase 2)                                                                                                                         | reused       |

All three RPCs require `caller_account_access() = 'full'`, so an ended, deactivated or MFA-pending
session gets nothing. Ending a session is immediate: its access token is refused by the PostgREST
hook and `requireActiveAccount` on the next request (pgTAP case "ended session refused immediately").

## Account-takeover alerts (existing e-mail dispatcher, kind `security_notice`)

Sent after: password changed, MFA turned on / device removed, sessions ended. Recipient = the
account's own address (never an input); content = server-read state (`my_security_overview`: MFA
devices, active sessions) + UTC time; no link that signs in, no IP, no token; ≤ 1 per event per
account every 10 min (idempotency key `secalert:<user>:<event>:<10-min bucket>`). 5 languages.
`src/lib/security/securityAlerts.functions.ts`, `src/lib/email/securityAlerts.templates.ts`.

## Preserved (unchanged)

`requireActiveAccount`, `caller_account_access()` (only the Phase 2 branch added), session
revocation on deactivation (`revoke_account_sessions`), PostgREST hook, 87 RESTRICTIVE policies.

## `/reactivate`

pgTAP (60): inactivity-deactivated account → `reactivation`; with a verified factor → `mfa_required`
first, then `reactivation` after the code (AAL2). The login → `/mfa` → `finishSignIn` →
`/reactivate` path follows from it. Production end-to-end: PENDENTE (needs a deactivated test account;
no destructive test was run).

## Tests

pgTAP `60_session_management` 16/16 (own-only listing, cross-account revoke refused, current refused,
cascade, immediate refusal, overview, reactivation × MFA) · regression 10–50 all green · Vitest
`sessionManagement.test.ts` · build OK · TS/ESLint 0 errors.

## Rollback

`DROP FUNCTION public.my_sessions(), public.revoke_my_session(uuid), public.my_security_overview();`
and revert the PR.

## Not done (out of scope / residual)

- Session max lifetime / inactivity timeout: Lovable Cloud exposes no such setting (documented in
  Lovable docs); not emulated in the app.
- "New device sign-in" alert: only the last sign-in IP is stored (`account_network`), which would make
  such alerts noisy on dynamic IPs → not sent; listed as residual risk.
