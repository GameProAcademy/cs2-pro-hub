# CS2 PRO Security Program — CORE PROTECTION (Phases 1–5) — 2026-12-10

Official database: Lovable Cloud project `91478977-…` (only). Budget: **zero** — only free services
and features already included. No message was sent to the Lovable AI agent. Nothing here claims the
platform is "100% secure": every line carries a status and its evidence.

Statuses: CONFIRMADO · IMPLEMENTADO, NÃO VALIDADO · VALIDADO EM TESTE · VALIDADO EM PRODUÇÃO ·
PENDENTE · BLOQUEADO · NÃO APLICÁVEL.

## GATE 0 — initial state (read-only, CONFIRMADO)

- `main` `7b64a98f` (#585); no open PR of this program.
- Migrations `20261210140000_security_account_reengagement_autologin` and
  `20261210150000_security_lifecycle_two_switches_support_form` are registered in
  `supabase_migrations.schema_migrations` and match the repository files (PRs #577/#578) — reconciled.
- 140 public tables, all with RLS; 234 policies (87 RESTRICTIVE); 14 storage policies; 5 private
  buckets; PostgREST pre-request hook active; 266 SECURITY DEFINER functions, all with fixed
  `search_path`; 1 admin (`admin_master`); `auth.mfa_factors` 0 rows.

## GATE 1 — threat matrix

| ID  | Threat                                                              | Proven / hypothesis                                                                    | Prio | Outcome                                                    |
| --- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---- | ---------------------------------------------------------- |
| T1  | Cross-user read/write via RLS gaps                                  | Tested: **not found** (A/B sweeps, anon sweep, forged session)                         | P0   | Phase 1, VALIDADO EM PRODUÇÃO                              |
| T2  | Password-only takeover of an admin (credential stuffing / phishing) | Hypothesis (no incident); no second factor existed                                     | P0   | Phase 2 optional MFA, enforced in DB for enrolled accounts |
| T3  | Stolen session reused after the owner notices                       | Proven capability gap: no way for a user to see/end sessions                           | P1   | Phase 5 sessions page + immediate revocation               |
| T4  | Bot sign-ups / credential stuffing / support-form spam              | Hypothesis; per-IP auth limits + DB limits exist                                       | P1   | Phase 3 Turnstile (inert until owner keys)                 |
| T5  | Abuse of costly endpoints (Coach, reports, invites, Steam, FACEIT)  | Inventoried: limits exist in PostgreSQL                                                | P1   | Phase 4 CONFIRMADO                                         |
| T6  | Unlimited demo upload reservations per user                         | **Proven gap** (no window in `reserve_demo_upload`/`enqueue_demo_job`)                 | P1   | PENDENTE owner decision (`/upload` frozen)                 |
| T7  | Silent account changes (password/MFA/sessions)                      | Proven gap: no alert existed                                                           | P2   | Phase 5 alerts                                             |
| T8  | Demo replaced after enqueue (TOCTOU)                                | Hypothesis **refuted**: SHA-256 re-checked (`storage.server.ts:236-254`, `app.py:128`) | P2   | CONFIRMADO safe                                            |
| T9  | Signed URLs valid ≤ 10 min after revocation                         | Proven, by design                                                                      | P2   | Residual (documented in Hardening 1.0)                     |

## Phases

| Phase                              | PR   | Migration                                    | Status                                                                                    |
| ---------------------------------- | ---- | -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1 RLS / storage / isolation        | #586 | none                                         | VALIDADO EM PRODUÇÃO (no leak found)                                                      |
| 2 Optional MFA (TOTP)              | #587 | `20261211100000_security_optional_mfa`       | VALIDADO EM PRODUÇÃO (see below); `/mfa` sign-in step VALIDADO EM TESTE only              |
| 3 Turnstile (Free)                 | #589 | none                                         | IMPLEMENTADO, NÃO VALIDADO — inert until owner keys                                       |
| 4 Rate limiting inventory          | #588 | none                                         | CONFIRMADO; G1 PENDENTE (owner)                                                           |
| 5 Sessions / alerts / reactivation | #590 | `20261211110000_security_session_management` | page + RPCs VALIDADO EM PRODUÇÃO; alert e-mail and "end session" clicks VALIDADO EM TESTE |

## GATE 4–7 — merges, migrations, deploy, production

- Merged after "Main required gates" success + clean: #586 `4cbd7278`, #587 `eefedd73`, #588 `a9fd01b3`, #589 `1a5f4e6b`, #590 `b122b926`. No force push, no gate disabled.
- Migrations applied on the official DB in order, registered in `supabase_migrations.schema_migrations`: `20261211100000` (after Phase 2 merge), `20261211110000` (after Phase 5 merge). Both `CREATE OR REPLACE` (idempotent); rollback in each phase report.
- Deploys: main `1a5f4e6b` → bundle `index-GtipRdeJ`; main `b122b926` → bundle **`index-C4PLDVlP`** (confirmed on gamepro.network in Chrome).
- Production evidence (2026-12-10, authorized test player "Teste Cron", real Chrome session):
  - MFA enrolment through `/settings/security` (QR + code) → `auth.mfa_factors` 1 verified TOTP, session `aal2`; `/matches` loaded normally (12 matches) → removal with a fresh code → "Dispositivo removido", `auth.mfa_factors` = 0. Master never touched (0 factors).
  - Rolled-back DB test: no MFA → `full`, hook ok; master → `full`; verified factor + AAL1 session (JWT forged to say `aal2`) → `mfa_required`, 0 matches, hook `MFA_REQUIRED`; AAL2 → `full`, 13 rows.
  - Rolled-back DB test as thiago1010: `my_sessions` lists only its 1 session (current marked); revoking another user's session → false (row intact); revoking the current → `SESSION_IS_CURRENT`; anon cannot execute either function.
  - `/settings/security` renders MFA card, password card and "Sessões e dispositivos" (Chrome · Windows, "Este dispositivo", last sign-in); no console errors.
  - Not run in production (non-destructive rule / needs a password I must not type): the `/mfa` step after a fresh password sign-in, ending a real second session, alert e-mail delivery, `/reactivate` with a deactivated account. All covered by pgTAP/Vitest.

## Free services

| Service                                               | Plan     | Limits                                                    | Contracted?                                  |
| ----------------------------------------------------- | -------- | --------------------------------------------------------- | -------------------------------------------- |
| Cloudflare Turnstile                                  | Free     | $0, unlimited challenges, 20 widgets, 10 hostnames/widget | No — owner creates the widget (free account) |
| Lovable Cloud auth CAPTCHA / MFA (TOTP)               | included | —                                                         | No change of plan                            |
| Authenticator apps (Google/Microsoft/1Password/Authy) | free     | —                                                         | user's choice                                |
| Nothing paid, no trial, no upgrade.                   |

## Residual risks

- R1 Turnstile off until the owner configures it (bots limited only by auth per-IP limits + DB limits).
- R2 Demo upload reservations have no per-user window (G1) — owner decision because `/upload` is frozen.
- R3 MFA is optional: accounts (including the master) without it remain password-only by owner decision.
- R4 Signed URLs (≤ 10 min) survive revocation; access tokens of an ended session are refused by the DB but the auth server may still accept them for its own endpoints until expiry.
- R5 No "new device sign-in" alert (only the last sign-in IP is stored).
- R6 No session lifetime / idle timeout setting exists in Lovable Cloud.
- R7 CAPTCHA fail-closed on sign-in when enabled: a Cloudflare outage blocks new sign-ins until the owner switches it off (existing sessions unaffected).

## Owner pending items

1. Turnstile: create free widget → secrets `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` → publish → Lovable Users → Advanced → CAPTCHA (Turnstile, secret) → tell me to validate. (Phase 3 report, steps 1–5.)
2. Decide G1 (upload reservation cap per user/hour) — needs an explicit go-ahead to touch `/upload`.
3. Optional: enable MFA on the master account with a backup device.

## Next mission (not started)

"Advanced Defense — fases 6 a 10". Nothing of it was started.

Per-phase evidence: `docs/security/CS2_PRO_SECURITY_PHASE_{1..5}_REPORT.md`.

## MFA — owner guide

- **Without MFA nothing changes**: admins (the master included) sign in with the password as today. MFA is never required, never auto-enrolled.
- **Enable**: Perfil or `/settings/security` → "Verificação em duas etapas" → Ativar → scan QR with an authenticator app → type the 6-digit code. Add a **backup device** right away.
- **Validate**: sign out, sign in → `/mfa` asks the code → app opens normally.
- **Disable / remove a device**: same card → Remover → type a current code (fresh proof; the auth server also requires an AAL2 session).
- **Recovery**: backup device code; otherwise the owner runs in Lovable Cloud SQL `DELETE FROM auth.mfa_factors WHERE user_id = '<uid>';` (no admin in the app can touch anyone's MFA).
- **Enforcement**: for an enrolled account, a session that has not verified the code gets nothing from the database (RLS + hook `MFA_REQUIRED` + server functions) — even calling the API directly.
