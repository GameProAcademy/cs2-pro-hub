-- Phase 9 — append-only security event log (pgTAP). Rolled back.
\set ON_ERROR_STOP on
\set A '''aaaaaaaa-0000-4000-8000-00000000000a'''
\set SA '''5e55a000-0000-4000-8000-00000000000a'''
\set M '''cccccccc-0000-4000-8000-00000000000c'''
\set SM '''5e55c000-0000-4000-8000-00000000000c'''

BEGIN;
SELECT plan(14);

SET LOCAL ROLE service_role;
SELECT isnt(public.record_security_event('auth.second_factor.failed', 'warning', 'failure', 'app', :A, :SA, 'sign_in', NULL, NULL, NULL,
  jsonb_build_object('attempt', 2, 'code', '123456', 'password', 'x', 'access_token', 'y', 'nested', jsonb_build_object('a', 1), 'note', repeat('z', 300))), NULL,
  'service role records an event');
RESET ROLE;
SELECT is((SELECT context FROM public.security_events WHERE event_type = 'auth.second_factor.failed'),
  jsonb_build_object('attempt', 2, 'note', repeat('z', 120)), 'credential-looking keys and nested values are dropped; strings capped');

SELECT throws_ok($$ UPDATE public.security_events SET severity = 'info' $$, '42501', 'SECURITY_EVENTS_APPEND_ONLY', 'no UPDATE (even as owner)');
SELECT throws_ok($$ DELETE FROM public.security_events $$, '42501', 'SECURITY_EVENTS_APPEND_ONLY', 'no DELETE outside retention');
SELECT throws_ok($$ TRUNCATE public.security_events $$, '42501', 'SECURITY_EVENTS_APPEND_ONLY', 'no TRUNCATE');
SELECT throws_ok($$ SELECT public.record_security_event('x.y', 'nope', 'success', 'app') $$, '23514', NULL, 'severity is constrained');

-- players cannot read or write; the master admin reads
SELECT public.test_as(:A, :SA);
SELECT is((SELECT count(*)::int FROM public.security_events), 0, 'a player reads nothing (even own events)');
SELECT throws_ok($$ INSERT INTO public.security_events (event_type, severity, outcome, source) VALUES ('x.y','info','success','app') $$, '42501', NULL, 'a player cannot insert');
SELECT throws_ok($$ SELECT public.record_security_event('x.y', 'info', 'success', 'app') $$, '42501', NULL, 'a player cannot call the writer');
RESET ROLE;
SELECT public.test_as(:M, :SM);
SELECT ok((SELECT count(*) FROM public.security_events) >= 1, 'the master admin reads the log');
RESET ROLE;

-- retention deletes only old rows
INSERT INTO public.security_events (occurred_at, event_type, severity, outcome, source) VALUES (now() - interval '200 days', 'old.event', 'info', 'success', 'app');
SET LOCAL ROLE service_role;
SELECT is(public.security_events_retention(), 1, 'retention removes rows older than 180 days');
RESET ROLE;
SELECT ok(EXISTS (SELECT 1 FROM public.security_events WHERE event_type = 'auth.second_factor.failed'), 'recent rows survive retention');

-- database facts
INSERT INTO public.user_roles (user_id, role) VALUES (:A, 'admin_master');
SELECT is((SELECT severity FROM public.security_events WHERE event_type = 'account.role_changed' ORDER BY occurred_at DESC LIMIT 1), 'critical', 'granting an admin role is a critical event');
SELECT ok(EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_alert_log_kind_check' AND pg_get_constraintdef(oid) LIKE '%security_incident%'), 'admin alerts accept security incidents');

SELECT * FROM finish();
ROLLBACK;
