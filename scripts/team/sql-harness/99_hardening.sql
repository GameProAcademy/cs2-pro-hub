-- Hardening: no self-decision by an admin master. Run after 00_stub.sql and every team migration.
\set ON_ERROR_STOP on
CREATE SCHEMA t; GRANT USAGE ON SCHEMA t TO authenticated, anon;
CREATE FUNCTION t.act(_uid text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.uid', _uid, false) $$;
CREATE FUNCTION t.expect_error(_sql text, _msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE _sql;
  EXCEPTION WHEN OTHERS THEN
    IF position(_msg in SQLERRM) = 0 THEN RAISE EXCEPTION 'expected % got %', _msg, SQLERRM; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'expected error % but statement succeeded: %', _msg, _sql;
END $$;
CREATE FUNCTION t.ok(_cond boolean, _label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(_cond, false) THEN RAISE EXCEPTION 'FAILED: %', _label; END IF; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO authenticated, anon;
SET ROLE authenticated;

-- 1. the admin master requests a team: he cannot decide on it himself
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT public.request_team_activation('Admin Squad',NULL,'',NULL,NULL,'{}',NULL) AS req_m \gset
SELECT t.expect_error(format($$SELECT public.admin_decide_team_request(%L,'approve',NULL)$$, :'req_m'), 'TEAM_SELF_DECISION');
SELECT t.expect_error(format($$SELECT public.admin_decide_team_request(%L,'reject','x')$$, :'req_m'), 'TEAM_SELF_DECISION');
SELECT t.ok((SELECT status FROM public.team_feature_requests WHERE id = :'req_m') = 'pending', 'own request stays pending');
-- the requester cannot change the status by writing the table either
SELECT t.expect_error($$UPDATE public.team_feature_requests SET status='approved'$$, 'permission denied');

-- 2. a normal user: pending -> cannot create; only an admin approves; then creation works
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.request_team_activation('Veneno Esports','VNN','d',NULL,NULL,'{}',NULL) AS req_a \gset
SELECT t.expect_error(format($$SELECT public.admin_decide_team_request(%L,'approve',NULL)$$, :'req_a'), 'TEAM_FORBIDDEN');
SELECT t.expect_error(format($$SELECT public.create_team_from_request(%L,'Veneno Esports','VNN','none','{}',1::smallint)$$, :'req_a'), 'TEAM_REQUEST_NOT_APPROVED');
SELECT t.ok(public.my_active_team() IS NULL, 'pending request gives no team');
-- another user cannot create a team from A's request (IDOR)
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT t.expect_error(format($$SELECT public.create_team_from_request(%L,'Veneno Esports','VNN','none','{}',1::smallint)$$, :'req_a'), 'TEAM_FORBIDDEN');
-- reject with reason, then a new request is allowed
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT (public.admin_decide_team_request(:'req_a','reject','nome duplicado')).status = 'rejected' AS rej \gset
SELECT t.ok(:'rej'::boolean, 'rejected');
SELECT t.expect_error(format($$SELECT public.admin_decide_team_request(%L,'approve',NULL)$$, :'req_a'), 'TEAM_REQUEST_NOT_PENDING');
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT t.expect_error(format($$SELECT public.create_team_from_request(%L,'Veneno Esports','VNN','none','{}',1::smallint)$$, :'req_a'), 'TEAM_REQUEST_NOT_APPROVED');
SELECT public.request_team_activation('Veneno Esports','VNN','d2',NULL,NULL,'{}',NULL) AS req_a2 \gset
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT public.admin_decide_team_request(:'req_a2','approve',NULL);
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT (public.create_team_from_request(:'req_a2','Veneno Esports','VNN','none','{}',1::smallint)).id AS team_a \gset
SELECT t.ok(public.my_active_team() = :'team_a'::uuid, 'approved request creates the team');
-- the consumed request cannot create a second team
SELECT t.expect_error(format($$SELECT public.create_team_from_request(%L,'Outro Nome',NULL,'none','{}',1::smallint)$$, :'req_a2'), 'TEAM_REQUEST_NOT_APPROVED');
-- the owner cannot change his team status through the admin RPC
SELECT t.expect_error(format($$SELECT public.admin_set_team_state(%L,'suspend','x')$$, :'team_a'), 'TEAM_FORBIDDEN');

-- 3. the admin master joins A's team: he can no longer moderate it
RESET ROLE;
INSERT INTO public.team_members (team_id, user_id, player_id, admin_role, roster_type, consented_at, consent_version)
SELECT :'team_a', '00000000-0000-0000-0000-0000000000aa', id, 'player', 'starter', now(), 1 FROM public.player_profiles WHERE user_id = '00000000-0000-0000-0000-0000000000aa';
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT t.expect_error(format($$SELECT public.admin_set_team_state(%L,'suspend','x')$$, :'team_a'), 'TEAM_SELF_DECISION');
RESET ROLE;
DELETE FROM public.team_members WHERE user_id = '00000000-0000-0000-0000-0000000000aa';
SET ROLE authenticated;
SELECT (public.admin_set_team_state(:'team_a','suspend','teste')).status = 'suspended' AS sus \gset
SELECT t.ok(:'sus'::boolean, 'admin outside the team can suspend');

-- 4. dissolution: members released at once (player mode), request flow open again
SELECT public.admin_set_team_state(:'team_a','reactivate','ok');
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.archive_team(:'team_a');
SELECT t.ok(public.my_active_team() IS NULL, 'owner back to player mode after dissolution');
-- the former owner no longer reads the dissolved team (RLS); the schedule is checked as superuser
SELECT t.ok((SELECT count(*) FROM public.teams WHERE id = :'team_a') = 0, 'dissolved team hidden from former owner');
RESET ROLE;
SELECT t.ok((SELECT status = 'archived' AND purge_after > now() + interval '29 days' FROM public.teams WHERE id = :'team_a'), 'archived, purge after 30 days');
SET ROLE authenticated;
SELECT public.request_team_activation('Veneno Reborn',NULL,'',NULL,NULL,'{}',NULL) IS NOT NULL AS again \gset
SELECT t.ok(:'again'::boolean, 'can request a new team after dissolution');
-- changes requested: reason required, the requester edits and it goes back to pending
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT public.request_team_activation('Cobra Gaming','CBR','',NULL,NULL,'{}',NULL) AS req_c \gset
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT t.expect_error(format($$SELECT public.admin_decide_team_request(%L,'changes','')$$, :'req_c'), 'TEAM_REASON_REQUIRED');
SELECT (public.admin_decide_team_request(:'req_c','changes','tag diferente')).status = 'changes_requested' AS chg \gset
SELECT t.ok(:'chg'::boolean, 'changes requested');
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT t.expect_error(format($$SELECT public.create_team_from_request(%L,'Cobra Gaming','CBR','none','{}',1::smallint)$$, :'req_c'), 'TEAM_REQUEST_NOT_APPROVED');
SELECT public.update_team_activation_request(:'req_c','Cobra Gaming','CBG','ajustado',NULL,NULL,'{}',NULL);
SELECT t.ok((SELECT status FROM public.team_feature_requests WHERE id = :'req_c') = 'pending', 'resubmitted to pending');
RESET ROLE;
SELECT t.ok((SELECT string_agg(action, ',' ORDER BY at) FROM public.team_admin_events WHERE request_id = :'req_c') = 'request_created,request_changes_requested,request_resubmitted', 'decision history recorded');
SET ROLE authenticated;
-- anon cannot call any decision RPC
RESET ROLE; SET ROLE anon;
SELECT t.expect_error(format($$SELECT public.admin_decide_team_request(%L,'approve',NULL)$$, :'req_m'), 'permission denied');
RESET ROLE;
SELECT 'HARDENING OK';
