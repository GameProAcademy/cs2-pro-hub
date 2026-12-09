-- Missão 3 (1.4): Assistente Técnico — lock, idempotency, limit, privacy, leave purge.
-- Runs after 97_t13_coach.sql in the same DB (team :'team' with A owner, B, C, D, F1 members).
\set ON_ERROR_STOP on
SELECT id AS team FROM public.teams WHERE tag = 'VNN' \gset
DELETE FROM public.team_coach_usage;
\set b '00000000-0000-0000-0000-00000000000b'
\set c '00000000-0000-0000-0000-00000000000c'
\set r1 '11111111-1111-1111-1111-111111111111'
\set r2 '22222222-2222-2222-2222-222222222222'
-- first question goes
SELECT t.ok(public.team_assistant_begin(:'team', :'b', :'r1', 'Qual mapa treinar?', 5)->>'state' = 'go', 'go');
-- a second send while the first is pending is refused (double click, two tabs)
SELECT t.ok(public.team_assistant_begin(:'team', :'b', :'r2', 'Outra pergunta', 5)->>'state' = 'busy', 'busy other request');
SELECT t.ok(public.team_assistant_begin(:'team', :'b', :'r1', 'Qual mapa treinar?', 5)->>'state' = 'busy', 'busy same request');
-- another member is not blocked by B
SELECT t.ok(public.team_assistant_begin(:'team', :'c', :'r1', 'Pergunta do C', 5)->>'state' = 'go', 'members independent');
-- finish B, then the same request id replays the stored answer (no new usage row)
SELECT t.ok(public.team_assistant_finish(:'team', :'b', :'r1', 'Treinem Mirage.'), 'finish');
SELECT count(*) AS u0 FROM public.team_coach_usage \gset
SELECT t.ok((public.team_assistant_begin(:'team', :'b', :'r1', 'Qual mapa treinar?', 5)) = '{"state":"replay","answer":"Treinem Mirage."}'::jsonb, 'replay');
SELECT t.ok((SELECT count(*) FROM public.team_coach_usage) = :u0, 'replay not billed');
-- failure frees the lock and the same request can retry
SELECT t.ok(public.team_assistant_begin(:'team', :'b', :'r2', 'Outra pergunta', 5)->>'state' = 'go', 'second go');
SELECT t.ok(NOT public.team_assistant_finish(:'team', :'b', :'r2', ''), 'failed');
SELECT t.ok(public.team_assistant_begin(:'team', :'b', :'r2', 'Outra pergunta', 5)->>'state' = 'go', 'retry after failure');
SELECT t.ok((SELECT count(*) FROM public.team_assistant_messages WHERE user_id = :'b' AND request_id = :'r2') = 1, 'no duplicate question row');
-- abandoned pending (> 3 min) never blocks
UPDATE public.team_assistant_messages SET created_at = now() - interval '4 minutes' WHERE request_id = :'r2' AND user_id = :'b';
SELECT t.ok(public.team_assistant_begin(:'team', :'b', gen_random_uuid(), 'Mais uma', 99)->>'state' = 'go', 'stale pending released');
-- team hourly limit
SELECT t.ok(public.team_assistant_begin(:'team', :'c', gen_random_uuid(), 'x x x', 1)->>'state' IN ('busy','limit'), 'limit or busy');
SELECT t.ok(public.team_assistant_finish(:'team', :'c', :'r1', 'ok'), 'finish c');
SELECT t.ok(public.team_assistant_begin(:'team', :'c', gen_random_uuid(), 'x x x', 1)->>'state' = 'limit', 'limit');
-- outsiders and invalid input
SELECT t.ok(public.team_assistant_begin(:'team', '00000000-0000-0000-0000-0000000000f2', gen_random_uuid(), 'oi oi', 99)->>'state' = 'forbidden', 'outsider');
SELECT t.ok(public.team_assistant_begin(:'team', :'c', gen_random_uuid(), 'a', 99)->>'state' = 'invalid', 'too short');
-- no direct access for users
SET ROLE authenticated;
SELECT t.act(:'b');
SELECT t.expect_error($$SELECT count(*) FROM public.team_assistant_messages$$, 'permission denied');
SELECT t.expect_error(format($$SELECT public.team_assistant_begin(%L,%L,gen_random_uuid(),'abc abc',5)$$, :'team', :'b'), 'permission denied');
SELECT t.expect_error(format($$SELECT public.team_assistant_finish(%L,%L,gen_random_uuid(),'x')$$, :'team', :'b'), 'permission denied');
RESET ROLE;
-- leaving the team removes the member's private history, others keep theirs
UPDATE public.team_members SET left_at = now() WHERE team_id = :'team' AND user_id = :'b';
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.team_assistant_messages WHERE user_id = :'b'), 'history purged on leave');
SELECT t.ok(EXISTS (SELECT 1 FROM public.team_assistant_messages WHERE user_id = :'c'), 'others kept');
SELECT t.ok(public.team_assistant_begin(:'team', :'b', gen_random_uuid(), 'ainda posso?', 99)->>'state' = 'forbidden', 'left member refused');
SELECT 'ASSISTANT SCENARIOS PASSED' AS result;
