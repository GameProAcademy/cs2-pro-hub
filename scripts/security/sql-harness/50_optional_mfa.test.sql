-- Optional MFA (pgTAP). Rolled back. An account without a verified factor is untouched; an account
-- with one is served only from an AAL2 session, everywhere (policies, hook, RPC).
\set ON_ERROR_STOP on
\set A '''aaaaaaaa-0000-4000-8000-00000000000a'''
\set SA '''5e55a000-0000-4000-8000-00000000000a'''
\set M '''cccccccc-0000-4000-8000-00000000000c'''
\set SM '''5e55c000-0000-4000-8000-00000000000c'''

BEGIN;
SELECT plan(16);

-- 1. No factor at all (the master today): nothing changes, AAL1 is enough.
SELECT public.test_as(:M, :SM);
SELECT is(public.caller_account_access(), 'full', 'admin master without MFA: full access at AAL1');
SELECT lives_ok($$ SELECT public.pgrst_check_request() $$, 'admin master without MFA: PostgREST hook lets the request through');
RESET ROLE;
SELECT public.test_as(:A, :SA);
SELECT is(public.caller_account_access(), 'full', 'player without MFA: full access');
SELECT is((SELECT count(*)::int FROM public.matches), 1, 'player without MFA: reads own match');
RESET ROLE;

-- 2. Enrolment in progress (unverified factor) never locks the account.
INSERT INTO auth.mfa_factors (user_id, status) VALUES (:A, 'unverified');
SELECT public.test_as(:A, :SA);
SELECT is(public.caller_account_access(), 'full', 'unverified factor: still full (enrolment not finished)');
RESET ROLE;

-- 3. Verified factor + AAL1 session (password only / stolen session): refused everywhere.
UPDATE auth.mfa_factors SET status = 'verified' WHERE user_id = :A;
UPDATE auth.sessions SET aal = 'aal1' WHERE id = :SA;
SELECT public.test_as(:A, :SA);
SELECT is(public.caller_account_access(), 'mfa_required', 'verified factor + AAL1: mfa_required');
SELECT throws_ok($$ SELECT public.pgrst_check_request() $$, '42501', 'MFA_REQUIRED', 'hook refuses AAL1 requests with MFA_REQUIRED');
SELECT is((SELECT count(*)::int FROM public.matches), 0, 'AAL1: own matches hidden by the RESTRICTIVE policy');
SELECT is((SELECT count(*)::int FROM public.training_plans), 0, 'AAL1: training plans hidden');
RESET ROLE;

-- 4. The JWT cannot claim AAL2: only the session row written by the auth server counts.
SELECT set_config('request.jwt.claims', json_build_object('sub', :A, 'role', 'authenticated', 'session_id', :SA, 'aal', 'aal2')::text, true);
SET LOCAL ROLE authenticated;
SELECT is(public.caller_account_access(), 'mfa_required', 'a JWT saying aal2 is ignored when the session row is aal1');
RESET ROLE;

-- 5. Session verified (AAL2): normal access again.
UPDATE auth.sessions SET aal = 'aal2' WHERE id = :SA;
SELECT public.test_as(:A, :SA);
SELECT is(public.caller_account_access(), 'full', 'verified factor + AAL2 session: full');
SELECT lives_ok($$ SELECT public.pgrst_check_request() $$, 'AAL2: hook lets the request through');
SELECT is((SELECT count(*)::int FROM public.matches), 1, 'AAL2: reads own match');
RESET ROLE;

-- 6. Another session of the same account that never verified stays locked.
INSERT INTO auth.sessions (id, user_id, aal) VALUES ('5e55a000-0000-4000-8000-0000000000aa', :A, 'aal1');
SELECT public.test_as(:A, '5e55a000-0000-4000-8000-0000000000aa');
SELECT is(public.caller_account_access(), 'mfa_required', 'second device at AAL1 stays locked');
RESET ROLE;

-- 7. A's factor does not affect anyone else, and inactive accounts stay 'none' first.
SELECT public.test_as(:M, :SM);
SELECT is(public.caller_account_access(), 'full', 'another account is unaffected by A enabling MFA');
RESET ROLE;
DELETE FROM auth.sessions WHERE id = :SA;
SELECT public.test_as(:A, :SA);
SELECT is(public.caller_account_access(), 'none', 'revoked session: none (revocation still wins over MFA)');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
