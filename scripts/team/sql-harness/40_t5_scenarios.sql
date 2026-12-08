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
SET ROLE authenticated;
-- team of A (published), B public player, C private player
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.request_team_activation('Veneno Esports','VNN','',NULL,NULL,'{}',NULL) AS req \gset
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT public.admin_decide_team_request(:'req','approve',NULL);
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT (public.create_team_from_request(:'req','Veneno Esports','VNN','none','{}',1::smallint)).id AS team \gset
RESET ROLE; UPDATE public.player_profiles SET public_profile = true WHERE user_id = '00000000-0000-0000-0000-00000000000b'; SET ROLE authenticated;
-- LFT: listing requires public profile
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT t.expect_error($$SELECT public.upsert_my_lft_profile('{"status":"looking"}')$$, 'TEAM_PUBLIC_PROFILE_REQUIRED');
SELECT public.upsert_my_lft_profile('{"status":"unavailable","title":"x"}');
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT public.upsert_my_lft_profile('{"status":"looking","primary_role":"awp","days":[1,3],"periods":["night"],"languages":["pt-BR"]}');
SELECT t.expect_error($$SELECT public.upsert_my_lft_profile('{"status":"looking","primary_role":"sniper"}')$$, 'check constraint');
-- not recruiting yet -> apply refused; player cannot set recruitment
SELECT t.expect_error(format($$SELECT public.apply_to_team(%L,'{"role":"awp","message":"Quero entrar no time"}')$$, :'team'), 'TEAM_NOT_RECRUITING');
SELECT t.expect_error(format($$SELECT public.set_team_recruitment(%L,true,'{"starter_slots":2}')$$, :'team'), 'TEAM_FORBIDDEN');
-- owner: recruiting without openings refused; with openings ok; must be public to receive applications
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT t.expect_error(format($$SELECT public.set_team_recruitment(%L,true,'{"roles":["awp"]}')$$, :'team'), 'TEAM_NO_OPENINGS');
SELECT public.set_team_recruitment(:'team', true, '{"roles":["awp","entry"],"starter_slots":9,"score_min":40,"score_max":80,"instructions":"Conte sobre você"}');
SELECT t.ok((SELECT starter_slots FROM public.team_recruitment_listings WHERE team_id = :'team') = 4, 'starter slots capped by roster');
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT t.expect_error(format($$SELECT public.apply_to_team(%L,'{"role":"awp","message":"Quero entrar no time"}')$$, :'team'), 'TEAM_NOT_RECRUITING');
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.set_team_publication(:'team', true);
-- B applies; duplicate refused; short message refused; C cannot see B's application; A sees it
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT public.apply_to_team(:'team','{"role":"awp","message":"Quero entrar no time","days":[1],"periods":["night"]}') AS app \gset
SELECT t.expect_error(format($$SELECT public.apply_to_team(%L,'{"role":"awp","message":"De novo aqui"}')$$, :'team'), 'TEAM_APPLICATION_ALREADY_OPEN');
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT t.ok((SELECT count(*) FROM public.team_applications) = 0, 'outsider sees no applications');
SELECT t.ok((SELECT count(*) FROM public.team_player_preferences) = 1, 'sees only own LFT');
SELECT t.expect_error(format($$SELECT public.decide_team_application(%L,'accepted',NULL)$$, :'app'), 'TEAM_FORBIDDEN');
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT t.ok((SELECT count(*) FROM public.team_applications WHERE team_id = :'team') = 1, 'owner sees application');
SELECT (public.decide_team_application(:'app','in_review','ok')).status = 'in_review' AS r \gset
SELECT t.ok(:'r'::boolean, 'in review');
SELECT (public.decide_team_application(:'app','accepted',NULL)).invite_id IS NOT NULL AS inv \gset
SELECT t.ok(:'inv'::boolean, 'accept issues invite');
SELECT t.expect_error(format($$SELECT public.decide_team_application(%L,'rejected','x')$$, :'app'), 'TEAM_APPLICATION_CLOSED');
-- B accepts the invite with consent and joins as starter
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT public.accept_team_invite((SELECT invite_id FROM public.team_applications WHERE id = :'app'), 1::smallint);
SELECT t.ok(public.my_active_team() = :'team'::uuid, 'B joined via application');
-- applicant cancels own other application path: C cannot apply while private profile? (apply doesn't need LFT) -> C applies, cancels
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT public.apply_to_team(:'team','{"role":"entry","message":"Jogo de entry há anos"}') AS app2 \gset
SELECT public.cancel_team_application(:'app2');
SELECT t.ok((SELECT status FROM public.team_applications WHERE id = :'app2') = 'cancelled', 'cancelled');
RESET ROLE;
SET ROLE anon;
SELECT t.expect_error($$SELECT count(*) FROM public.team_applications$$, 'permission denied');
RESET ROLE;
SELECT 'T5 SCENARIOS PASSED' AS result;
