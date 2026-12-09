-- Missão 3 (F11): team change outbox — catalog, author excluded, idempotent dispatch, inactive
-- teams closed without notices. Runs after 97_t13_coach.sql (team VNN: A owner, B, C, D, F1).
\set ON_ERROR_STOP on
-- the real notification_ingest lives outside the team migrations: a recording stub here
CREATE TABLE IF NOT EXISTS t.ingested (user_id uuid, ev jsonb);
CREATE OR REPLACE FUNCTION public.notification_ingest(p_user_id uuid, p_events jsonb)
RETURNS TABLE (ok boolean) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM t.ingested i WHERE i.ev->>'idempotency_key' = p_events->0->>'idempotency_key') THEN
    RETURN QUERY SELECT false; RETURN;
  END IF;
  INSERT INTO t.ingested VALUES (p_user_id, p_events->0);
  RETURN QUERY SELECT true;
END $$;
SELECT id AS team FROM public.teams WHERE tag = 'VNN' \gset
\set a '00000000-0000-0000-0000-00000000000a'
\set b '00000000-0000-0000-0000-00000000000b'
SELECT public.team_change_dispatch(1000); -- flush the joins of the setup
DELETE FROM t.ingested;
SELECT count(*) AS members FROM public.team_members WHERE team_id = :'team' AND left_at IS NULL \gset

-- A (owner) creates an event: everyone but A is notified, once
SET ROLE authenticated; SELECT t.act(:'a');
SELECT public.upsert_team_event(NULL, jsonb_build_object('kind','match','title','Final da liga',
  'starts_at', (now() + interval '2 days')::text, 'ends_at', NULL, 'notes', '')) AS ev \gset
RESET ROLE;
SELECT t.ok((SELECT count(*) FROM public.team_change_outbox WHERE event = 'event_created' AND dispatched_at IS NULL) = 1, 'outbox row');
SELECT t.ok((SELECT actor_user_id FROM public.team_change_outbox WHERE event = 'event_created') = :'a', 'actor recorded');
SELECT public.team_change_dispatch(1000);
SELECT t.ok((SELECT count(*) FROM t.ingested WHERE ev->>'type' = 'team_event_created') = :members - 1, 'all but the author');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM t.ingested WHERE user_id = :'a'), 'author excluded');
SELECT t.ok((SELECT ev->'params'->>'subject' FROM t.ingested LIMIT 1) = 'Final da liga', 'subject');
SELECT t.ok((SELECT ev->>'link' FROM t.ingested LIMIT 1) = '/team/calendar', 'link');
-- dispatch again: nothing new (row closed; keys idempotent)
SELECT public.team_change_dispatch(1000);
SELECT t.ok((SELECT count(*) FROM t.ingested) = :members - 1, 'idempotent');
-- the same trigger key twice never duplicates the outbox row
SELECT t.ok((SELECT count(*) FROM public.team_change_outbox WHERE dedupe_key = 'event_created:' || :'ev') = 1, 'dedupe');

-- B leaves: remaining members notified, B is not (left) and is the author anyway
DELETE FROM t.ingested;
SET ROLE authenticated; SELECT t.act(:'b'); SELECT public.leave_team(); RESET ROLE;
SELECT public.team_change_dispatch(1000);
SELECT t.ok((SELECT count(*) FROM t.ingested WHERE ev->>'type' = 'team_member_left') = :members - 1, 'left: the others');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM t.ingested WHERE user_id = :'b'), 'leaver not notified');

-- profile edits are coalesced (10-minute bucket)
DELETE FROM t.ingested;
SET ROLE authenticated; SELECT t.act(:'a');
SELECT public.update_team_profile(:'team', 'a', '', '', NULL, NULL, '{}', NULL, '{}'::jsonb);
SELECT public.update_team_profile(:'team', 'b', '', '', NULL, NULL, '{}', NULL, '{}'::jsonb);
RESET ROLE;
SELECT t.ok((SELECT count(*) FROM public.team_change_outbox WHERE event = 'profile_updated') = 1, 'coalesced');

-- changes made by the system (no auth.uid) notify every member
DELETE FROM t.ingested;
SELECT public.team_change_dispatch(1000);
DELETE FROM t.ingested;
SELECT set_config('request.uid', '', false);
UPDATE public.team_events SET title = 'Final adiada' WHERE id = :'ev';
SELECT public.team_change_dispatch(1000);
SELECT t.ok((SELECT count(*) FROM t.ingested WHERE ev->>'type' = 'team_event_updated') = :members - 1, 'system change: all active members');

-- a team that is no longer active: rows closed without notices
INSERT INTO public.team_change_outbox (team_id, event, subject, path, dedupe_key) VALUES (:'team', 'board_created', 'x', '/team/lab', 'manual:1');
UPDATE public.teams SET status = 'suspended' WHERE id = :'team';
DELETE FROM t.ingested;
SELECT public.team_change_dispatch(1000);
SELECT t.ok(NOT EXISTS (SELECT 1 FROM t.ingested), 'inactive team: no notices');
SELECT t.ok((SELECT dispatched_at IS NOT NULL FROM public.team_change_outbox WHERE dedupe_key = 'manual:1'), 'closed');
UPDATE public.teams SET status = 'active' WHERE id = :'team';

-- users cannot read the outbox nor call the internals
SET ROLE authenticated; SELECT t.act(:'a');
SELECT t.expect_error($$SELECT count(*) FROM public.team_change_outbox$$, 'permission denied');
SELECT t.expect_error($$SELECT public.team_change_dispatch(1)$$, 'permission denied');
SELECT t.expect_error(format($$SELECT public.team_change_record(%L,'board_created','x','/team','k')$$, :'team'), 'permission denied');
RESET ROLE;
SELECT 'CHANGE OUTBOX SCENARIOS PASSED' AS result;
