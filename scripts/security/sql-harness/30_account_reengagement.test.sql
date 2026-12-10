-- Reengagement reminders, 30-day deactivation, admin switch, e-mail links (pgTAP).
-- Rolled back. Fixture users are created here with controlled activity dates.
\set ON_ERROR_STOP on
\set M '''cccccccc-0000-4000-8000-00000000000c'''
\set SM '''5e55c000-0000-4000-8000-00000000000c'''
\set A '''aaaaaaaa-0000-4000-8000-00000000000a'''

BEGIN;
SELECT plan(36);

-- users: R8 (8 days idle), R15 (15), R22 (22), R29 (29, nothing sent yet), R40 (40 idle, 28-day mail sent 3 days ago),
-- RS (idle 20 days but a session refreshed yesterday), RO (opted out, 15 idle), RN (new, 2 days)
CREATE TEMP TABLE fx (k text PRIMARY KEY, id uuid);
INSERT INTO fx VALUES ('R8', gen_random_uuid()), ('R15', gen_random_uuid()), ('R22', gen_random_uuid()),
  ('R29', gen_random_uuid()), ('R40', gen_random_uuid()), ('RS', gen_random_uuid()), ('RO', gen_random_uuid()),
  ('RN', gen_random_uuid());
INSERT INTO auth.users SELECT id, lower(k) || '@test.invalid' FROM fx;
INSERT INTO public.profiles (id, email, role, created_at, last_login_at)
SELECT id, lower(k) || '@test.invalid', 'player', now() - interval '200 days',
       now() - (CASE k WHEN 'R8' THEN 8 WHEN 'R15' THEN 15 WHEN 'R22' THEN 22 WHEN 'R29' THEN 29
                       WHEN 'R40' THEN 40 WHEN 'RS' THEN 20 WHEN 'RO' THEN 15 ELSE 2 END) * interval '1 day'
  FROM fx;
UPDATE public.profiles SET created_at = now() - interval '2 days' WHERE id = (SELECT id FROM fx WHERE k = 'RN');
INSERT INTO auth.sessions (id, user_id, updated_at)
SELECT gen_random_uuid(), id, now() - interval '1 day' FROM fx WHERE k = 'RS';
INSERT INTO public.account_lifecycle (user_id, reengagement_opt_out_at)
SELECT id, now() - interval '1 day' FROM fx WHERE k = 'RO';
INSERT INTO public.account_reengagement_sends (user_id, cycle_anchor, stage, sent_at)
SELECT id, public.account_last_activity(id), 4, now() - interval '3 days' FROM fx WHERE k = 'R40';

CREATE TEMP TABLE due AS SELECT d.*, f.k FROM public.account_reengagement_due(1000) d JOIN fx f ON f.id = d.user_id;

-- switch and privileges
SELECT is((SELECT reminders_enabled AND deactivation_enabled FROM public.account_lifecycle_settings), true, 'both switches start ON');
SELECT ok(public.account_lifecycle_enabled() AND public.account_reminders_enabled(), 'switch readers');
SELECT ok(NOT has_function_privilege('authenticated', 'public.account_reengagement_due(int)', 'execute'), 'clients cannot list reminder targets');
SELECT ok(NOT has_function_privilege('authenticated', 'public.account_email_link_consume_autologin(text)', 'execute'), 'clients cannot consume sign-in links');
SELECT ok(NOT has_function_privilege('anon', 'public.account_email_unsubscribe(text)', 'execute'), 'anon cannot call the opt-out directly');
SELECT ok(NOT has_table_privilege('authenticated', 'public.account_email_links', 'select'), 'clients cannot read e-mail links');

-- activity anchor
SELECT ok(public.account_last_activity((SELECT id FROM fx WHERE k = 'RS')) > now() - interval '2 days',
  'a session refreshed yesterday counts as activity (saved-session users are not idle)');

-- stages
SELECT is((SELECT stage FROM due WHERE k = 'R8'), 1::smallint, '8 days idle → stage 1 (7 days)');
SELECT is((SELECT stage FROM due WHERE k = 'R15'), 2::smallint, '15 days → stage 2 (14 days)');
SELECT is((SELECT stage FROM due WHERE k = 'R22'), 3::smallint, '22 days → stage 3 (21 days)');
SELECT is((SELECT stage FROM due WHERE k = 'R29'), 4::smallint, '29 days → stage 4 (28 days), only the highest due');
SELECT is((SELECT variant FROM due WHERE k = 'R29'), 'reminder', 'both ON → the persuasive 28-day reminder that announces the deactivation');
SELECT ok(NOT EXISTS (SELECT 1 FROM due WHERE k = 'RS'), 'active through a saved session → no reminder');
SELECT ok(NOT EXISTS (SELECT 1 FROM due WHERE k = 'RN'), 'new account (2 days) → no reminder');
SELECT ok(NOT EXISTS (SELECT 1 FROM due WHERE k = 'RO'), 'opted out → no stage 1–3 reminder');
SELECT ok(NOT EXISTS (SELECT 1 FROM due WHERE k = 'R40'), 'stage 4 already sent in this cycle → nothing more');
SELECT ok(NOT EXISTS (SELECT 1 FROM public.account_reengagement_due(1000) d WHERE d.user_id = :M), 'administrators never receive reminders');

-- once per stage and cycle
SELECT ok(public.account_reengagement_mark((SELECT id FROM fx WHERE k = 'R8'), (SELECT cycle_anchor FROM due WHERE k = 'R8'), 1::smallint, false), 'marking a send');
SELECT ok(NOT public.account_reengagement_mark((SELECT id FROM fx WHERE k = 'R8'), (SELECT cycle_anchor FROM due WHERE k = 'R8'), 1::smallint, false), 'the same stage twice is refused');
SELECT ok(NOT EXISTS (SELECT 1 FROM public.account_reengagement_due(1000) d WHERE d.user_id = (SELECT id FROM fx WHERE k = 'R8')),
  'after the send, stage 1 is not due again');
-- a new sign-in starts a new cycle
UPDATE public.profiles SET last_login_at = now() - interval '7 days 1 hour' WHERE id = (SELECT id FROM fx WHERE k = 'R8');
SELECT is((SELECT stage FROM public.account_reengagement_due(1000) d WHERE d.user_id = (SELECT id FROM fx WHERE k = 'R8')), 1::smallint,
  'a newer sign-in restarts the sequence from stage 1');

-- opted-out accounts still get the stage-4 service notice
UPDATE public.profiles SET last_login_at = now() - interval '29 days' WHERE id = (SELECT id FROM fx WHERE k = 'RO');
SELECT is((SELECT variant FROM public.account_reengagement_due(1000) d WHERE d.user_id = (SELECT id FROM fx WHERE k = 'RO')), 'final_notice',
  'opted out at 29 days → the plain service notice before deactivation is still due');

-- deactivation: only after the 28-day mail ≥ 2 days ago
SELECT ok(EXISTS (SELECT 1 FROM public.account_inactivity_deactivation_due(1000) d WHERE d.user_id = (SELECT id FROM fx WHERE k = 'R40')),
  '40 days idle + 28-day mail 3 days ago → due for deactivation');
SELECT ok(NOT EXISTS (SELECT 1 FROM public.account_inactivity_deactivation_due(1000) d WHERE d.user_id = (SELECT id FROM fx WHERE k = 'R29')),
  '29 days without the 28-day mail → not deactivated');
UPDATE public.profiles SET last_login_at = now() - interval '45 days' WHERE id = (SELECT id FROM fx WHERE k = 'R29');
SELECT ok(NOT EXISTS (SELECT 1 FROM public.account_inactivity_deactivation_due(1000) d WHERE d.user_id = (SELECT id FROM fx WHERE k = 'R29')),
  'even 45 days idle → never deactivated without the prior notice');
UPDATE public.account_lifecycle_settings SET deactivation_enabled = false;
SELECT ok(NOT public.account_deactivate_inactive((SELECT id FROM fx WHERE k = 'R40')), 'deactivation switch OFF → no deactivation');
UPDATE public.account_lifecycle_settings SET deactivation_enabled = true;
SELECT ok(public.account_deactivate_inactive((SELECT id FROM fx WHERE k = 'R40')), 'switch ON → deactivated');
SELECT is((SELECT deactivation_reason FROM public.account_lifecycle WHERE user_id = (SELECT id FROM fx WHERE k = 'R40')), 'inactivity',
  'reason recorded as inactivity (→ /reactivate)');

-- sign-in links
SELECT public.account_email_link_issue((SELECT id FROM fx WHERE k = 'R15'), 'autologin', repeat('a', 64));
SELECT is((SELECT verdict FROM public.account_email_link_consume_autologin(repeat('a', 64))), 'active', 'valid link → active sign-in');
SELECT is((SELECT count(*)::int FROM public.account_email_link_consume_autologin(repeat('a', 64))), 0, 'single use');
SELECT public.account_email_link_issue((SELECT id FROM fx WHERE k = 'R40'), 'autologin', repeat('b', 64));
SELECT is((SELECT verdict FROM public.account_email_link_consume_autologin(repeat('b', 64))), 'reactivate',
  'inactivity-deactivated account → reactivation session');
SELECT public.account_email_link_issue((SELECT id FROM fx WHERE k = 'R22'), 'autologin', repeat('c', 64));
UPDATE public.account_email_links SET expires_at = now() - interval '1 minute' WHERE token_hash = repeat('c', 64);
SELECT is((SELECT count(*)::int FROM public.account_email_link_consume_autologin(repeat('c', 64))), 0, 'expired link → nothing');
SELECT public.account_email_link_issue((SELECT id FROM fx WHERE k = 'R22'), 'autologin', repeat('d', 64));
UPDATE public.profiles SET last_login_at = now() + interval '1 second' WHERE id = (SELECT id FROM fx WHERE k = 'R22');
SELECT is((SELECT count(*)::int FROM public.account_email_link_consume_autologin(repeat('d', 64))), 0,
  'a sign-in after the link was issued voids it');
SET LOCAL cs2.deactivation_reason = 'admin';
UPDATE public.profiles SET status = 'inactive' WHERE id = :A;
SELECT public.account_email_link_issue(:A, 'autologin', repeat('e', 64));
SELECT is((SELECT verdict FROM public.account_email_link_consume_autologin(repeat('e', 64))), 'blocked',
  'administrator deactivation → blocked (no sign-in)');

-- opt-out
SELECT public.account_email_link_issue((SELECT id FROM fx WHERE k = 'R22'), 'unsubscribe', repeat('f', 64));
SELECT ok(public.account_email_unsubscribe(repeat('f', 64)), 'opt-out link works');
SELECT ok(NOT public.account_email_unsubscribe(repeat('0', 64)), 'unknown opt-out token → false');

SELECT * FROM finish();
ROLLBACK;
