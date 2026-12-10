# CS2 PRO Security Program — Phase 1: RLS, Storage and data isolation (2026-12-10)

Scope: complementary audit of Security Hardening 1.0 (#567–#574) on the **official** Lovable Cloud
database (project `91478977-…`), read-only, every test in a rolled-back transaction. Re-runnable
script: `scripts/security/production_isolation_sweep.sql`.

## Initial state (confirmed)
| Item | Value |
|---|---|
| `main` | `7b64a98f` (#585); no open security PRs |
| Last migrations in `supabase_migrations.schema_migrations` | `…120000 security_account_session_access`, `…121000 security_disclosure_and_storage`, `…140000 security_account_reengagement_autologin`, `…150000 security_lifecycle_two_switches_support_form` — all four exist in the repo with the same names; 140000/150000 are the inactivity-reminder / support-form migrations of #577/#578 (tables `account_lifecycle_settings`, `account_reengagement_sends`, `account_email_links`, `public_support_messages`; service-only, no client policy) |
| Public tables | 140, **all with RLS enabled** |
| Policies | 234 in `public` (87 RESTRICTIVE), 14 in `storage.objects` |
| PostgREST hook | `pgrst.db_pre_request=public.pgrst_check_request` on `authenticator` |
| SECURITY DEFINER functions | 266, **all with a fixed `search_path`** |
| Buckets | `avatars`, `demos`, `cs2-raw-evidence`, `r5-forensic-staging`, `team-media` — all private |
| Admins | 1 (`admin_master`); 9 players |

## Findings
| Check | Result | Status |
|---|---|---|
| Tables without RLS | none | CONFIRMADO |
| Tables without the RESTRICTIVE `account_access_required` policy | 54, of which 46 have **no** client policy (service-only) and 8 are the public lesson/skill catalog or master-only catalog admin | CONFIRMADO (by design) |
| Permissive `USING (true)` | only on `service_role` policies (8) | CONFIRMADO |
| SECURITY DEFINER callable by `authenticated` taking a user/member id without `auth.uid()` | 3 team functions — all call `team_require_owner(team_id)` first | CONFIRMADO (safe) |
| SECURITY DEFINER callable by `anon` | `player_profiles_public_id_guard` (trigger function; does nothing when called directly) | CONFIRMADO (not exploitable) |
| Anonymous read sweep (every public table) | only `skills` (10) and `skill_translations` (50) return rows | VALIDADO EM PRODUÇÃO |
| Player A ("Teste Cron", live session) reading other players' rows via `player_id` | `matches` = 1 (a canonical match A played in — `owns_canonical_match`), `team_members` = 2 (A's teammates) — both by design | VALIDADO EM PRODUÇÃO |
| Player B (thiago1010, live session) reading other players' rows | 0 in every table | VALIDADO EM PRODUÇÃO |
| B writing A's rows | `UPDATE profiles` → 0 rows; `DELETE coach_conversations` of others → 0 rows; `INSERT user_roles(admin_master)` → 42501 | VALIDADO EM PRODUÇÃO |
| Forged session id / no session id in a valid JWT | `caller_account_access()` = `none`, 0 rows | VALIDADO EM PRODUÇÃO |
| Storage `avatars` | path fixed to `<uid>/avatar.webp` **and** `owner_id = auth.uid()` for insert/update/delete | CONFIRMADO |
| Storage `demos` | insert/update only in `<uid>/…*.dem`; read own (+ staff) | CONFIRMADO |
| Storage `demos` overwrite after upload (TOCTOU) | the owner can replace their own object, but the server recomputes SHA-256 before enqueueing (`assertDemoIntegrity`) and the parser rejects bytes whose hash differs from the job (`services/cs2-demo-parser/app.py:128`) | CONFIRMADO (not exploitable) |
| Storage restrictive `account_access_required_storage` | present (`full`, `reactivation` for `demos`) | CONFIRMADO |
| `r5-forensic-staging` / `cs2-raw-evidence` | master/service only, pinned to one object | CONFIRMADO |

Deactivated/suspended/revoked sessions: covered by pgTAP `10_account_lifecycle` (25), `30`, `40` and the
production test of 2026-12-10 (thiago1010 deactivated → sessions 0 → login refused → reactivated). Not
repeated destructively.

## Changes
None to the database: **no vulnerability found** in this phase. Added the re-runnable sweep script.

## Residual risks (unchanged, documented in Hardening 1.0 §9)
Signed URLs already issued (≤ 10 min) stay valid until they expire.
