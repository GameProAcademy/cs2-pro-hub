-- Own sessions list / end one session / security overview (pgTAP). Rolled back.
\set ON_ERROR_STOP on
\set A '''aaaaaaaa-0000-4000-8000-00000000000a'''
\set SA '''5e55a000-0000-4000-8000-00000000000a'''
\set SA2 '''5e55a000-0000-4000-8000-0000000000a2'''
\set B '''bbbbbbbb-0000-4000-8000-00000000000b'''
\set SB '''5e55b000-0000-4000-8000-00000000000b'''

BEGIN;
SELECT plan(16);

INSERT INTO auth.sessions (id, user_id, user_agent) VALUES (:SA2, :A, 'Mozilla/5.0 phone');
INSERT INTO auth.refresh_tokens (session_id, user_id) VALUES (:SA2, :A);

SELECT public.test_as(:A, :SA);
SELECT is((SELECT count(*)::int FROM public.my_sessions()), 2, 'A lists only its own 2 live sessions');
SELECT is((SELECT id FROM public.my_sessions() WHERE is_current), :SA::uuid, 'the current session is identified');
SELECT ok(NOT EXISTS (SELECT 1 FROM public.my_sessions() WHERE id = :SB), 'B''s session is never listed to A');
SELECT is((public.my_security_overview() ->> 'activeSessions')::int, 2, 'overview counts own sessions');
SELECT is((public.my_security_overview() ->> 'mfaDevices')::int, 0, 'overview: no MFA devices');
SELECT is(public.revoke_my_session(:SB), false, 'A cannot end B''s session');
SELECT throws_ok($$ SELECT public.revoke_my_session('5e55a000-0000-4000-8000-00000000000a') $$, '22023', 'SESSION_IS_CURRENT', 'the current session is ended by signing out, not here');
SELECT is(public.revoke_my_session(:SA2), true, 'A ends its other session');
RESET ROLE;
SELECT ok(NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id = :SA2), 'the session row is gone');
SELECT ok(NOT EXISTS (SELECT 1 FROM auth.refresh_tokens WHERE session_id = :SA2), 'its refresh tokens went with it');
SELECT ok(EXISTS (SELECT 1 FROM auth.sessions WHERE id = :SB), 'B is untouched');

-- the ended session is refused at once
SELECT public.test_as(:A, :SA2);
SELECT throws_ok($$ SELECT public.pgrst_check_request() $$, '42501', 'ACCOUNT_SESSION_INACTIVE', 'the ended session''s access token is refused immediately');
SELECT throws_ok($$ SELECT * FROM public.my_sessions() $$, '42501', NULL, 'an ended session cannot list sessions');
RESET ROLE;

-- /reactivate with optional MFA: B deactivated for inactivity, with a verified factor
UPDATE public.profiles SET status = 'inactive' WHERE id = :B;
UPDATE public.account_lifecycle SET deactivation_reason = 'inactivity' WHERE user_id = :B;
INSERT INTO auth.sessions (id, user_id, aal) VALUES (:SB, :B, 'aal1') ON CONFLICT (id) DO UPDATE SET aal = 'aal1';
SELECT public.test_as(:B, :SB);
SELECT is(public.caller_account_access(), 'reactivation', 'inactivity without MFA → restricted reactivation session');
RESET ROLE;
INSERT INTO auth.mfa_factors (user_id, status) VALUES (:B, 'verified');
SELECT public.test_as(:B, :SB);
SELECT is(public.caller_account_access(), 'mfa_required', 'with MFA: the code comes before the reactivation');
RESET ROLE;
UPDATE auth.sessions SET aal = 'aal2' WHERE id = :SB;
SELECT public.test_as(:B, :SB);
SELECT is(public.caller_account_access(), 'reactivation', 'after the code: reactivation session');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
