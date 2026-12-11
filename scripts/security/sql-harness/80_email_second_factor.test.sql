-- Advanced Defense §1.2 — optional e-mail second step (pgTAP). Rolled back.
\set ON_ERROR_STOP on
\set A '''aaaaaaaa-0000-4000-8000-00000000000a'''
\set SA '''5e55a000-0000-4000-8000-00000000000a'''
\set SA2 '''5e55a000-0000-4000-8000-0000000000a2'''
\set SA3 '''5e55a000-0000-4000-8000-0000000000a3'''
\set M '''cccccccc-0000-4000-8000-00000000000c'''
\set SM '''5e55c000-0000-4000-8000-00000000000c'''

BEGIN;
SELECT plan(39);

-- helper: push this account's codes back in time (cooldown / window tests)
CREATE FUNCTION pg_temp.age_codes(_u uuid, _by interval) RETURNS void LANGUAGE sql AS
  $$ UPDATE public.second_factor_codes SET created_at = created_at - _by WHERE user_id = _u $$;

-- 1. Not enabled: nothing changes (master and player).
SELECT public.test_as(:A, :SA);
SELECT is(public.caller_account_access(), 'full', 'no e-mail step: full access');
RESET ROLE;
SELECT public.test_as(:M, :SM);
SELECT is(public.caller_account_access(), 'full', 'master without the step: full access');
RESET ROLE;

-- 2. Players cannot touch the functions or tables.
SELECT public.test_as(:A, :SA);
SELECT throws_ok($$ SELECT public.second_factor_issue('aaaaaaaa-0000-4000-8000-00000000000a', '5e55a000-0000-4000-8000-00000000000a', 'enable', '123456') $$, '42501', NULL, 'a player cannot issue codes');
SELECT throws_ok($$ SELECT public.second_factor_verify('aaaaaaaa-0000-4000-8000-00000000000a', '5e55a000-0000-4000-8000-00000000000a', 'enable', '123456') $$, '42501', NULL, 'a player cannot verify codes');
SELECT throws_ok($$ SELECT * FROM public.second_factor_codes $$, '42501', NULL, 'a player cannot read codes');
SELECT throws_ok($$ INSERT INTO public.session_second_factor VALUES ('5e55a000-0000-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-00000000000a') $$, '42501', NULL, 'a player cannot mark a session verified');
RESET ROLE;

SET LOCAL ROLE service_role;
-- 3. Enabling: code e-mailed, then confirmed.
SELECT is(public.second_factor_issue(:A, :SA, 'disable', '111111') ->> 'reason', 'state', 'cannot disable what is off');
SELECT is(public.second_factor_issue(:A, :SA, 'enable', '123456') ->> 'ok', 'true', 'enable code issued');
SELECT ok((SELECT code_hash FROM public.second_factor_codes WHERE user_id = :A LIMIT 1) !~ '123456', 'only a hash is stored');
SELECT is(public.second_factor_verify(:A, :SA, 'enable', '000000') ->> 'reason', 'invalid', 'wrong code refused');
SELECT is(public.second_factor_verify(:A, :SA, 'enable', '123456') ->> 'ok', 'true', 'right code enables the step');
SELECT is(public.second_factor_verify(:A, :SA, 'enable', '123456') ->> 'reason', 'used', 'a used code is refused');
RESET ROLE;
SELECT public.test_as(:A, :SA);
SELECT is(public.caller_account_access(), 'full', 'the session that enabled it stays verified');
RESET ROLE;

-- 4. A new sign-in (new session) is held until its own code is verified — everywhere.
INSERT INTO auth.sessions (id, user_id) VALUES (:SA2, :A), (:SA3, :A);
SELECT public.test_as(:A, :SA2);
SELECT is(public.caller_account_access(), 'mfa_required', 'new session: mfa_required');
SELECT throws_ok($$ SELECT public.pgrst_check_request() $$, '42501', 'MFA_REQUIRED', 'PostgREST hook refuses it');
SELECT is((SELECT count(*)::int FROM public.matches), 0, 'own matches hidden');
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT pg_temp.age_codes(:A, interval '2 minutes');
SELECT is(public.second_factor_issue(:A, :SA2, 'sign_in', '222222') ->> 'ok', 'true', 'sign-in code issued');
SELECT is(public.second_factor_issue(:A, :SA2, 'sign_in', '333333') ->> 'reason', 'cooldown', 'resend within 60 s refused');
SELECT pg_temp.age_codes(:A, interval '2 minutes');
SELECT is(public.second_factor_issue(:A, :SA2, 'sign_in', '333333') ->> 'ok', 'true', 'resend after 60 s');
SELECT is(public.second_factor_verify(:A, :SA2, 'sign_in', '222222') ->> 'reason', 'superseded', 'the replaced code is refused');
SELECT is(public.second_factor_verify(:A, :SA3, 'sign_in', '333333') ->> 'reason', 'no_code', 'a code is bound to its own session');
SELECT is(public.second_factor_verify(:A, :SA2, 'sign_in', '333333') ->> 'ok', 'true', 'the current code verifies the session');
RESET ROLE;
SELECT public.test_as(:A, :SA2);
SELECT is(public.caller_account_access(), 'full', 'verified session: full');
RESET ROLE;

-- 5. Expiry, attempts, lock, rate limits.
SET LOCAL ROLE service_role;
SELECT pg_temp.age_codes(:A, interval '2 minutes');
SELECT is(public.second_factor_issue(:A, :SA3, 'sign_in', '444444') ->> 'ok', 'true', 'code for a third session');
UPDATE public.second_factor_codes SET expires_at = now() - interval '1 second' WHERE session_id = :SA3;
SELECT is(public.second_factor_verify(:A, :SA3, 'sign_in', '444444') ->> 'reason', 'expired', 'an expired code is refused');
SELECT pg_temp.age_codes(:A, interval '2 minutes');
SELECT is(public.second_factor_issue(:A, :SA3, 'sign_in', '555555') ->> 'ok', 'true', 'new code');
SELECT is(public.second_factor_verify(:A, :SA3, 'sign_in', '000001') ->> 'reason', 'invalid', 'wrong 1');
SELECT public.second_factor_verify(:A, :SA3, 'sign_in', '000002'), public.second_factor_verify(:A, :SA3, 'sign_in', '000003'),
       public.second_factor_verify(:A, :SA3, 'sign_in', '000004');
SELECT is(public.second_factor_verify(:A, :SA3, 'sign_in', '000005') ->> 'reason', 'too_many', 'the 5th wrong attempt burns the code');
SELECT is(public.second_factor_verify(:A, :SA3, 'sign_in', '555555') ->> 'reason', 'superseded', 'even the right code is dead after too many attempts');
SELECT public.record_security_event('auth.second_factor.failed', 'warning', 'failure', 'app', :A) FROM generate_series(1, 5);
SELECT pg_temp.age_codes(:A, interval '2 minutes');
SELECT is(public.second_factor_issue(:A, :SA3, 'sign_in', '666666') ->> 'reason', 'locked', '10 failures in 15 min lock the step');
RESET ROLE;
SELECT public.test_as(:A, :SA3);
SELECT is(public.caller_account_access(), 'mfa_required', 'the locked session still gets nothing');
RESET ROLE;

-- 6. Disabling needs a verified session and a fresh code; then sign-ins are password-only again.
SET LOCAL ROLE service_role;
SELECT is(public.second_factor_issue(:A, :SA3, 'disable', '777777') ->> 'reason', 'state', 'an unverified session cannot disable it');
-- master (opted in for this test): enable, then disable from the verified session
SELECT is(public.second_factor_issue(:M, :SM, 'enable', '121212') ->> 'ok', 'true', 'master may opt in (never forced)');
SELECT is(public.second_factor_verify(:M, :SM, 'enable', '121212') ->> 'ok', 'true', 'master enabled');
SELECT pg_temp.age_codes(:M, interval '2 minutes');
SELECT is(public.second_factor_issue(:M, :SM, 'disable', '343434') ->> 'ok', 'true', 'disable code from the verified session');
SELECT is(public.second_factor_verify(:M, :SM, 'disable', '343434') ->> 'ok', 'true', 'disabled with a fresh code');
SELECT ok(NOT EXISTS (SELECT 1 FROM public.account_second_factor WHERE user_id = :M), 'the step is off');
SELECT ok(EXISTS (SELECT 1 FROM public.security_events WHERE user_id = :M AND event_type = 'auth.second_factor.disabled'), 'disabling is recorded');
-- resend limit: 5 codes in 15 minutes
SELECT pg_temp.age_codes(:M, interval '20 minutes');
INSERT INTO public.second_factor_codes (user_id, session_id, purpose, code_hash, expires_at, created_at)
  SELECT :M, :SM, 'enable', 'x', now(), now() - interval '2 minutes' FROM generate_series(1, 5);
SELECT is(public.second_factor_issue(:M, :SM, 'enable', '565656') ->> 'reason', 'rate_limited', 'at most 5 codes per 15 minutes');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
