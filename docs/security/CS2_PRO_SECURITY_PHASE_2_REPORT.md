# CS2 PRO Security Program — Phase 2: OPTIONAL MFA (TOTP) — 2026-12-10

## Owner decision applied

MFA is **voluntary for every account, administrators included**. An account without a verified
factor behaves exactly as before: no extra step, no block, no banner forcing it. The master account
is never enrolled, changed or blocked by this phase (production: `auth.mfa_factors` = 0 rows).

## How it works

| Layer                  | Behaviour                                                                                                                                                                                                                  | Where                                                                          |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Enrolment              | TOTP via the auth server (`supabase.auth.mfa.enroll/challenge/verify`), QR + manual key; main device + 1 backup (max 2)                                                                                                    | `src/components/security/MfaCard.tsx` (on `/settings/security` and `/profile`) |
| Database (server-side) | account with a VERIFIED factor + session whose `auth.sessions.aal` ≠ `aal2` → `caller_account_access()` = `mfa_required` → all 87 RESTRICTIVE policies + storage policy deny, PostgREST hook raises `MFA_REQUIRED` (42501) | `supabase/migrations/20261211100000_security_optional_mfa.sql`                 |
| Server functions       | `requireActiveAccount` throws `MFA_REQUIRED_ERROR` for `mfa_required` (fail-closed for anything ≠ `full`)                                                                                                                  | `src/lib/security/requireActiveAccount.ts`                                     |
| AAL source             | the session row written by the auth server; a JWT claiming `aal2` is ignored                                                                                                                                               | pgTAP case 4                                                                   |
| Sign-in paths          | password `/login`, session resume, e-mail link `/auth/link`, FACEIT `/auth/faceit` → `/mfa` before the sign-in check                                                                                                       | `src/routes/mfa.tsx`, `src/lib/security/postSignIn.ts`                         |
| Authenticated gate     | pending second step → `/mfa` (not signed out)                                                                                                                                                                              | `src/routes/_authenticated/route.tsx`                                          |
| Turning off            | fresh current code required, then `unenroll` (the auth server itself only lets an AAL2 session remove a verified factor)                                                                                                   | `MfaCard.confirmDisable`                                                       |
| Password change        | when MFA is on, the re-authentication also requires a current code                                                                                                                                                         | `src/components/profile/PasswordCard.tsx`                                      |
| Other admins           | no API in the app reads or changes anyone else's factors (test enforces: no `auth.admin.mfa`, no `mfa_factors` in `src/`)                                                                                                  | `optionalMfa.test.ts`                                                          |
| Reset password         | the recovery e-mail gives an AAL1 session: the database still serves nothing until the code is verified — a password reset never bypasses MFA                                                                              | migration logic                                                                |

## Recovery

1. **Backup device** (recommended in the UI): a second authenticator; either code is accepted.
2. **Lost both — any account**: GamePro support (account support page). Identity verified by the owner out of band.
3. **Lost both — master account**: the owner removes the master's factors directly in the official database (Lovable Cloud → Cloud → Database/SQL, run as owner):
   `DELETE FROM auth.mfa_factors WHERE user_id = '<master uid>';` — the next sign-in is password-only again. Nothing in the app can do this, so another admin cannot.

## Tests

| Test                                                                                                                                                                                                                                                                     | Result                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| pgTAP `50_optional_mfa` (16): no factor → full (master and player); unverified → full; verified+AAL1 → mfa_required, hook 42501, matches/plans hidden; forged JWT `aal2` ignored; AAL2 → full; 2nd device AAL1 locked; other accounts unaffected; revoked session → none | 16/16 VALIDADO EM TESTE                         |
| pgTAP regression 10/20/30/40                                                                                                                                                                                                                                             | 114/114                                         |
| Vitest `optionalMfa.test.ts` + auth/login suites                                                                                                                                                                                                                         | pass                                            |
| Full Vitest                                                                                                                                                                                                                                                              | 4451 pass; 1 needs CI PostgreSQL (pre-existing) |
| ESLint                                                                                                                                                                                                                                                                   | 0 errors · TS 0 errors · build OK               |

## Status

IMPLEMENTADO, NÃO VALIDADO em produção until migration applied + deploy + end-to-end enrolment
with a test account (needs an authenticator app on the owner's phone — see owner pending items).

## Rollback

Re-create `caller_account_access()` / `pgrst_check_request()` from `20261210120000` (only the
`mfa_required` branch differs) and revert the PR. Enrolled factors stay in `auth.mfa_factors` but
are then ignored by the database; the owner can remove them with the SQL above.
