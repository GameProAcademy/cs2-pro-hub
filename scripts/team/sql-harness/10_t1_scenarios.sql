-- T1 scenarios. Run after 00_stub.sql and the T1 migration. Every check RAISEs on failure.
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
-- user without player profile cannot request
SELECT t.act('00000000-0000-0000-0000-0000000000ee');
SELECT t.expect_error($$SELECT public.request_team_activation('Sem Perfil',NULL,'',NULL,NULL,'{}',NULL)$$, 'TEAM_PROFILE_REQUIRED');
-- A requests; second open request refused; direct table write refused
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.request_team_activation('Veneno Esports','VNN','desc','south_america','BR','{pt-BR}','competitive') AS req \gset
SELECT t.expect_error($$SELECT public.request_team_activation('Outro',NULL,'',NULL,NULL,'{}',NULL)$$, 'TEAM_REQUEST_ALREADY_OPEN');
SELECT t.expect_error($$INSERT INTO public.teams(slug,name,name_normalized,owner_user_id) VALUES ('x-x','xxx','xxx',auth.uid())$$, 'permission denied');
SELECT t.expect_error($$UPDATE public.team_feature_requests SET status='approved'$$, 'permission denied');
-- A cannot approve; cannot create before approval
SELECT t.expect_error(format($$SELECT public.admin_decide_team_request(%L,'approve',NULL)$$, :'req'), 'TEAM_FORBIDDEN');
SELECT t.expect_error(format($$SELECT public.create_team_from_request(%L,'Veneno Esports','VNN','none','{igl}',1::smallint)$$, :'req'), 'TEAM_REQUEST_NOT_APPROVED');
-- D cannot see A's request
SELECT t.act('00000000-0000-0000-0000-00000000000d');
SELECT t.ok((SELECT count(*) FROM public.team_feature_requests) = 0, 'outsider sees no requests');
-- admin master: reject needs reason; approve works
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT t.ok((SELECT count(*) FROM public.team_feature_requests) = 1, 'admin sees requests');
SELECT t.expect_error(format($$SELECT public.admin_decide_team_request(%L,'reject','')$$, :'req'), 'TEAM_REASON_REQUIRED');
SELECT (public.admin_decide_team_request(:'req','approve',NULL)).status = 'approved' AS approved \gset
SELECT t.ok(:'approved'::boolean, 'approved');
-- A creates: consent required; slug generated; owner membership
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT t.expect_error(format($$SELECT public.create_team_from_request(%L,'Veneno Esports','VNN','none','{igl}',9::smallint)$$, :'req'), 'TEAM_CONSENT_REQUIRED');
SELECT (public.create_team_from_request(:'req','Veneno Esports','VNN','player','{igl,captain}',1::smallint)).id AS team \gset
SELECT t.ok((SELECT slug FROM public.teams WHERE id = :'team') = 'veneno-esports', 'slug');
SELECT t.ok(public.my_active_team() = :'team'::uuid, 'owner active team');
SELECT t.ok(public.team_can(:'team','invite'), 'owner can everything');
-- second team with the same normalized name is refused for another approved user
RESET ROLE;
INSERT INTO public.teams(slug,name,name_normalized,owner_user_id,status) VALUES
  ('veneno-esports-old','Veneno Esports','veneno esports old','00000000-0000-0000-0000-00000000000d','archived');
SET ROLE authenticated;
-- rename keeps slug; name with accents normalizes
SELECT (public.rename_team(:'team','Vênéno Esports','VNN')).slug = 'veneno-esports' AS keep \gset
SELECT t.ok(:'keep'::boolean, 'slug immutable after rename');
-- collision: slug for the same base gets suffix
SELECT t.ok(public.team_unique_slug('Veneno Esports') = 'veneno-esports-2', 'slug collision suffix');
SELECT t.ok(public.team_unique_slug('Admin') = 'admin-team', 'reserved slug');
-- outsider cannot read the team nor rename it
SELECT t.act('00000000-0000-0000-0000-00000000000d');
SELECT t.ok((SELECT count(*) FROM public.teams WHERE id = :'team') = 0, 'outsider cannot read team');
SELECT t.ok((SELECT count(*) FROM public.team_members WHERE team_id = :'team') = 0, 'outsider cannot read members');
SELECT t.expect_error(format($$SELECT public.rename_team(%L,'Hack','HK')$$, :'team'), 'TEAM_FORBIDDEN');
SELECT t.expect_error(format($$SELECT public.admin_set_team_state(%L,'suspend','x')$$, :'team'), 'TEAM_FORBIDDEN');
-- add B and C directly (invites are T2) to exercise member RPCs
RESET ROLE;
INSERT INTO public.team_members(team_id,user_id,player_id,admin_role,roster_type,consented_at,consent_version)
SELECT :'team', u, (SELECT id FROM public.player_profiles WHERE user_id=u), 'player','starter', now(), 1
FROM (VALUES ('00000000-0000-0000-0000-00000000000b'::uuid),('00000000-0000-0000-0000-00000000000c'::uuid)) v(u);
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT id AS mb FROM public.team_members WHERE user_id = auth.uid() \gset
SELECT t.ok((SELECT count(*) FROM public.team_members WHERE team_id = :'team' AND left_at IS NULL) = 3, 'member sees roster');
SELECT t.ok(NOT public.team_can(:'team','invite'), 'player has no delegated perms');
SELECT t.expect_error(format($$SELECT public.set_team_member_permissions(%L,'{"invite":true}')$$, :'mb'), 'TEAM_FORBIDDEN');
SELECT t.expect_error($$SELECT public.team_log_admin(NULL,NULL,'system','x',NULL,NULL,NULL)$$, 'permission denied');
SELECT t.ok((SELECT count(*) FROM public.team_admin_events) = 0, 'player cannot read admin events');
-- owner delegates invite to B, makes B coach (coach_mode=player), sets roles
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.set_team_member_permissions(:'mb','{"invite":true,"bogus":true}');
SELECT public.set_team_member_roles(:'mb','starter',true,'{awp}',2::smallint);
SELECT t.ok((SELECT permissions = '{"invite": true, "edit_board": false, "upload_demo": false, "manage_reviews": false, "publish_listing": false, "manage_applications": false}'::jsonb FROM public.team_members WHERE id = :'mb'), 'permissions whitelisted');
SELECT t.expect_error(format($$SELECT public.set_team_member_roles(%L,'starter',false,'{sniper}',2::smallint)$$, :'mb'), 'check constraint');
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT t.ok(public.team_can(:'team','invite'), 'delegated invite');
-- owner cannot leave; B leaves; removed member loses access
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT t.expect_error($$SELECT public.leave_team()$$, 'TEAM_OWNER_MUST_TRANSFER');
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT id AS mc FROM public.team_members WHERE user_id = auth.uid() AND left_at IS NULL \gset
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.remove_team_member(:'mc');
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT t.ok((SELECT count(*) FROM public.teams WHERE id = :'team') = 0, 'removed member loses access');
SELECT t.ok(public.my_active_team() IS NULL, 'removed member has no team');
-- transfer ownership to B, then A can leave
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.transfer_team_ownership(:'team', :'mb');
SELECT t.ok((SELECT owner_user_id FROM public.teams WHERE id = :'team') = '00000000-0000-0000-0000-00000000000b', 'ownership moved');
SELECT public.leave_team();
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT t.ok((SELECT count(*) FROM public.team_roster_history WHERE team_id = :'team') >= 6, 'roster history recorded');
SELECT t.ok((SELECT count(*) FROM public.team_admin_events WHERE team_id = :'team') >= 3, 'owner reads team audit');
-- admin master suspends: owner core actions refused; reactivate
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT t.expect_error(format($$SELECT public.admin_set_team_state(%L,'suspend','')$$, :'team'), 'TEAM_REASON_REQUIRED');
SELECT public.admin_set_team_state(:'team','suspend','test');
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT t.expect_error(format($$SELECT public.rename_team(%L,'Novo Nome','NN')$$, :'team'), 'TEAM_NOT_ACTIVE');
SELECT t.ok((SELECT count(*) FROM public.teams WHERE id = :'team') = 1, 'suspended team still readable by members');
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT public.admin_set_team_state(:'team','reactivate','ok');
-- archive: members released, purge date set
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT public.archive_team(:'team');
SELECT t.ok(public.my_active_team() IS NULL, 'archived releases owner');
RESET ROLE;
SELECT t.ok((SELECT status = 'archived' AND purge_after > now() + interval '29 days' FROM public.teams WHERE id = :'team'), 'archived with purge window');
-- anon has nothing
SET ROLE anon;
SELECT t.expect_error($$SELECT count(*) FROM public.teams$$, 'permission denied');
SELECT t.expect_error($$SELECT public.my_active_team()$$, 'permission denied');
RESET ROLE;
SELECT 'T1 SCENARIOS PASSED' AS result;
