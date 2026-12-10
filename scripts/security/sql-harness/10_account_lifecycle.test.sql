-- Security Hardening 1.0 — account lifecycle / old sessions (pgTAP).
-- Run: 00_replica.sql, then supabase/migrations/20261210120000_security_account_session_access.sql,
-- then this file (each test in its own rolled-back transaction).
\set ON_ERROR_STOP on
\set A '''aaaaaaaa-0000-4000-8000-00000000000a'''
\set SA '''5e55a000-0000-4000-8000-00000000000a'''
\set M '''cccccccc-0000-4000-8000-00000000000c'''
\set SM '''5e55c000-0000-4000-8000-00000000000c'''

BEGIN;
SELECT plan(25);

-- structure: restrictive, cannot be bypassed by any permissive policy
SELECT ok((SELECT permissive = 'RESTRICTIVE' FROM pg_policies WHERE tablename = 'matches' AND policyname = 'account_access_required'),
  'matches has a RESTRICTIVE account_access_required policy');
SELECT ok((SELECT permissive = 'RESTRICTIVE' FROM pg_policies WHERE schemaname = 'storage' AND policyname = 'account_access_required_storage'),
  'storage.objects has a RESTRICTIVE account policy');
SELECT ok(NOT has_function_privilege('anon', 'public.caller_account_access()', 'execute'), 'anon cannot call caller_account_access');
SELECT ok(NOT has_function_privilege('authenticated', 'public.revoke_account_sessions(uuid)', 'execute'), 'clients cannot revoke sessions');
SELECT is((SELECT setting FROM (SELECT unnest(rolconfig) setting FROM pg_roles WHERE rolname = 'authenticator') x WHERE setting LIKE 'pgrst.db_pre_request=%'),
  'pgrst.db_pre_request=public.pgrst_check_request', 'PostgREST pre-request check is configured');

-- active account, live session: full access to own data (positive)
SELECT public.test_as(:A, :SA);
SELECT is(public.caller_account_access(), 'full', 'active + live session → full');
SELECT is((SELECT count(*)::int FROM public.matches), 1, 'active: reads own match');
SELECT is((SELECT count(*)::int FROM public.training_plans), 1, 'active: reads own training plan');
SELECT lives_ok($$ SELECT public.pgrst_check_request() $$, 'active: REST pre-request passes');
RESET ROLE;

-- a token whose session was signed out / revoked: nothing (negative)
SELECT public.test_as(:A, '00000000-0000-4000-8000-000000000999');
SELECT is(public.caller_account_access(), 'none', 'unknown session_id → none');
SELECT is((SELECT count(*)::int FROM public.matches), 0, 'revoked session: no match rows');
SELECT throws_ok($$ SELECT public.pgrst_check_request() $$, '42501', 'ACCOUNT_SESSION_INACTIVE', 'revoked session: REST refused');
RESET ROLE;

-- token without session_id claim (forged / legacy): nothing
SELECT set_config('request.jwt.claims', json_build_object('sub', :A, 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
SELECT is(public.caller_account_access(), 'none', 'no session_id claim → none');
RESET ROLE;

-- administrator deactivates A: sessions revoked, old token reads nothing
UPDATE public.profiles SET status = 'inactive' WHERE id = :A;
SELECT is((SELECT count(*)::int FROM auth.sessions WHERE user_id = :A), 0, 'deactivation deletes the account sessions');
INSERT INTO auth.sessions (id, user_id) VALUES (:SA, :A); -- even if a session survived (race), status still blocks
SELECT public.test_as(:A, :SA);
SELECT is(public.caller_account_access(), 'none', 'admin deactivation → none');
SELECT is((SELECT count(*)::int FROM public.profiles), 0, 'admin-deactivated: own profile not readable');
SELECT is((SELECT count(*)::int FROM public.matches), 0, 'admin-deactivated: matches not readable');
SELECT is((SELECT count(*)::int FROM public.analyses), 0, 'admin-deactivated: analyses not readable');
RESET ROLE;

-- inactivity deactivation: restricted reactivation session (upload tables only)
UPDATE public.account_lifecycle SET deactivation_reason = 'inactivity' WHERE user_id = :A;
SELECT public.test_as(:A, :SA);
SELECT is(public.caller_account_access(), 'reactivation', 'inactivity → reactivation');
SELECT is((SELECT count(*)::int FROM public.uploads), 1, 'reactivation: own uploads readable (upload flow)');
SELECT is((SELECT count(*)::int FROM public.training_plans), 0, 'reactivation: training plans not readable');
SELECT lives_ok($$ INSERT INTO storage.objects (bucket_id, name) VALUES ('demos', 'aaaaaaaa-0000-4000-8000-00000000000a/x.dem') $$,
  'reactivation: can upload a demo');
SELECT throws_ok($$ INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', 'aaaaaaaa-0000-4000-8000-00000000000a/avatar.webp') $$,
  '42501', NULL, 'reactivation: cannot change the avatar');
RESET ROLE;

-- a careless permissive policy added later cannot reopen access (restrictive = AND)
UPDATE public.account_lifecycle SET deactivation_reason = 'admin' WHERE user_id = :A;
CREATE POLICY careless_open ON public.matches FOR SELECT TO authenticated USING (true);
SELECT public.test_as(:A, :SA);
SELECT is((SELECT count(*)::int FROM public.matches), 0, 'USING (true) added later: deactivated account still reads nothing');
RESET ROLE;

-- the admin master is unaffected
SELECT public.test_as(:M, :SM);
SELECT is(public.caller_account_access(), 'full', 'admin master → full');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
