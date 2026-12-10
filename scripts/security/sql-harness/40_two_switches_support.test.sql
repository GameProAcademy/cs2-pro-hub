-- Two switches (reminders / 30-day deactivation) and the public support form (pgTAP). Rolled back.
\set ON_ERROR_STOP on
\set M '''cccccccc-0000-4000-8000-00000000000c'''
\set SM '''5e55c000-0000-4000-8000-00000000000c'''
\set A '''aaaaaaaa-0000-4000-8000-00000000000a'''

BEGIN;
SELECT plan(22);

CREATE TEMP TABLE fx (k text PRIMARY KEY, id uuid);
INSERT INTO fx VALUES ('R15', gen_random_uuid()), ('R29', gen_random_uuid()), ('R40', gen_random_uuid());
INSERT INTO auth.users SELECT id, lower(k) || '@t.invalid' FROM fx;
INSERT INTO public.profiles (id, email, role, created_at, last_login_at)
SELECT id, lower(k) || '@t.invalid', 'player', now() - interval '200 days',
       now() - (CASE k WHEN 'R15' THEN 15 WHEN 'R29' THEN 29 ELSE 40 END) * interval '1 day' FROM fx;
CREATE FUNCTION pg_temp.v(_k text) RETURNS text LANGUAGE sql AS
  $$ SELECT d.variant FROM public.account_reengagement_due(1000) d JOIN fx ON fx.id = d.user_id WHERE fx.k = _k $$;

-- admin API
SELECT public.test_as(:M, :SM);
SELECT is((public.admin_get_lifecycle_settings() ->> 'remindersEnabled')::boolean, true, 'master reads reminders switch');
SELECT is((public.admin_set_lifecycle_settings(false, NULL) ->> 'remindersEnabled')::boolean, false, 'reminders switch saved on its own');
SELECT is((public.admin_get_lifecycle_settings() ->> 'deactivationEnabled')::boolean, true, 'deactivation switch untouched');
RESET ROLE;
SELECT public.test_as(:A, '5e55a000-0000-4000-8000-00000000000a');
SELECT throws_ok($$ SELECT public.admin_set_lifecycle_settings(true, true) $$, '42501', NULL, 'a player cannot change the switches');
RESET ROLE;

-- reminders OFF, deactivation ON
SELECT is(pg_temp.v('R15'), NULL, 'reminders OFF → no 14-day reminder');
SELECT is(pg_temp.v('R29'), 'final_notice', 'reminders OFF + deactivation ON → plain notice that announces the deactivation');

-- reminders ON, deactivation OFF
UPDATE public.account_lifecycle_settings SET reminders_enabled = true, deactivation_enabled = false;
SELECT is(pg_temp.v('R15'), 'reminder', 'reminders ON → 14-day reminder');
SELECT is(pg_temp.v('R29'), 'reminder_no_deactivation', 'deactivation OFF → 28-day reminder without the deactivation warning');
SELECT ok(public.account_reengagement_mark((SELECT id FROM fx WHERE k = 'R40'), public.account_last_activity((SELECT id FROM fx WHERE k = 'R40')), 4::smallint, false),
  'soft 28-day reminder recorded (does not announce a deactivation)');
UPDATE public.account_reengagement_sends SET sent_at = now() - interval '5 days' WHERE user_id = (SELECT id FROM fx WHERE k = 'R40');
SELECT is(pg_temp.v('R40'), NULL, 'deactivation OFF → nothing more after the soft reminder');

-- deactivation turned ON later: the soft reminder is not enough
UPDATE public.account_lifecycle_settings SET deactivation_enabled = true;
SELECT ok(NOT EXISTS (SELECT 1 FROM public.account_inactivity_deactivation_due(1000) d WHERE d.user_id = (SELECT id FROM fx WHERE k = 'R40')),
  'a soft reminder never authorises a deactivation');
SELECT is(pg_temp.v('R40'), 'reminder', 'deactivation ON later → a notice that announces it is sent first');
SELECT ok(public.account_reengagement_mark((SELECT id FROM fx WHERE k = 'R40'), public.account_last_activity((SELECT id FROM fx WHERE k = 'R40')), 4::smallint, true),
  'the announcing notice upgrades the stage-4 record');
SELECT ok(NOT EXISTS (SELECT 1 FROM public.account_inactivity_deactivation_due(1000) d WHERE d.user_id = (SELECT id FROM fx WHERE k = 'R40')),
  'still no deactivation right after the notice');
UPDATE public.account_reengagement_sends SET sent_at = now() - interval '3 days' WHERE user_id = (SELECT id FROM fx WHERE k = 'R40');
SELECT ok(EXISTS (SELECT 1 FROM public.account_inactivity_deactivation_due(1000) d WHERE d.user_id = (SELECT id FROM fx WHERE k = 'R40')),
  '≥ 2 days after the announcing notice → due for deactivation');

-- support form
SELECT ok(NOT has_function_privilege('anon', 'public.public_support_message_record(text,text,text,text,text)', 'execute'), 'anon cannot write support messages directly');
SELECT ok(NOT has_table_privilege('authenticated', 'public.public_support_messages', 'select'), 'clients cannot read support messages');
SELECT isnt(public.public_support_message_record('Ana', 'ana@t.invalid', 'Preciso reativar a conta.', 'pt-BR', repeat('1', 64)), NULL, 'first message recorded');
SELECT public.public_support_message_record('Ana', 'ana2@t.invalid', 'Segunda mensagem aqui.', 'pt-BR', repeat('1', 64));
SELECT public.public_support_message_record('Ana', 'ana3@t.invalid', 'Terceira mensagem aqui.', 'pt-BR', repeat('1', 64));
SELECT throws_ok($$ SELECT public.public_support_message_record('Ana', 'ana4@t.invalid', 'Quarta mensagem aqui.', 'pt-BR', repeat('1', 64)) $$,
  'P0001', 'SUPPORT_RATE_LIMITED', '4th message from the same network in an hour → limited');
SELECT isnt(public.public_support_message_record('Bia', 'bia@t.invalid', 'Outra rede, outra pessoa.', 'pt-BR', repeat('2', 64)), NULL, 'another network still works');
SELECT throws_ok($$ SELECT public.public_support_message_record('Bia', 'bia@t.invalid', 'curta', 'pt-BR', repeat('2', 64)) $$,
  '23514', NULL, 'message shorter than 10 characters refused');
SELECT throws_ok($$ SELECT public.public_support_message_record('Bia', 'not-an-email', 'Mensagem com tamanho bom.', 'pt-BR', repeat('2', 64)) $$,
  '23514', NULL, 'invalid e-mail refused');

SELECT * FROM finish();
ROLLBACK;
