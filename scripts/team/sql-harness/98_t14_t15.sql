\set ON_ERROR_STOP on
-- fresh DB: team of 6 (A owner + B, C, D, E members, F substitute); simulated canonical matches.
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
INSERT INTO auth.users VALUES ('00000000-0000-0000-0000-0000000000f1','f1@x'),('00000000-0000-0000-0000-0000000000f2','f2@x') ON CONFLICT DO NOTHING;
INSERT INTO public.player_profiles (user_id, nickname, public_id) VALUES
 ('00000000-0000-0000-0000-0000000000f1','f1','FFF001'),('00000000-0000-0000-0000-0000000000f2','f2','FFF002') ON CONFLICT DO NOTHING;
-- linked SteamIDs (simulated)
UPDATE public.player_profiles SET steam_id = '76561198000000000' || right(split_part((SELECT email FROM auth.users u WHERE u.id = user_id),'@',1),1)
 WHERE user_id IN (SELECT id FROM auth.users WHERE email IN ('a@x','b@x','c@x','d@x','f1@x','f2@x'));
-- the same SteamIDs verified by Steam OpenID (the only source the team functions trust)
INSERT INTO public.player_identities (player_id, platform, external_id, is_verified, verification_method, identity_status, verified_at)
SELECT id, 'STEAM', steam_id, true, 'openid', 'verified', now() FROM public.player_profiles WHERE steam_id IS NOT NULL;
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.request_team_activation('Veneno Esports','VNN','',NULL,NULL,'{}',NULL) AS req \gset
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT public.admin_decide_team_request(:'req','approve',NULL);
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT (public.create_team_from_request(:'req','Veneno Esports','VNN','none','{}',1::smallint)).id AS team \gset
-- B, C, D, F1 join through ID invites
RESET ROLE;
SELECT public_id AS bp FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000b' \gset
SELECT public_id AS cp FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000c' \gset
SELECT public_id AS dp FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000d' \gset
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.invite_to_team_by_public_id(:'team', :'bp', 'player') AS ib \gset
SELECT public.invite_to_team_by_public_id(:'team', :'cp', 'player') AS ic \gset
SELECT public.invite_to_team_by_public_id(:'team', :'dp', 'player') AS id_ \gset
SELECT public.invite_to_team_by_public_id(:'team', 'FFF001', 'player') AS if1 \gset
SELECT t.act('00000000-0000-0000-0000-00000000000b'); SELECT public.accept_team_invite(:'ib', 1::smallint);
SELECT t.act('00000000-0000-0000-0000-00000000000c'); SELECT public.accept_team_invite(:'ic', 1::smallint);
SELECT t.act('00000000-0000-0000-0000-00000000000d'); SELECT public.accept_team_invite(:'id_', 1::smallint);
SELECT t.act('00000000-0000-0000-0000-0000000000f1'); SELECT public.accept_team_invite(:'if1', 1::smallint);
RESET ROLE;
-- everyone "joined" 10 days ago so past matches count
UPDATE public.team_members SET joined_at = now() - interval '10 days' WHERE team_id = :'team';
-- ===== T14/T15 =====
INSERT INTO public.matches (id, played_at, map) VALUES ('70000000-0000-0000-0000-000000000001', now() - interval '1 day', 'mirage'),
 ('70000000-0000-0000-0000-000000000002', now() - interval '1 day', 'nuke');
INSERT INTO public.team_matches (team_id, match_id, recognized_count) VALUES (:'team', '70000000-0000-0000-0000-000000000001', 3);
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT t.expect_error($$SELECT public.upsert_team_opponent(NULL,'Rival','RVL','')$$, 'TEAM_FORBIDDEN');
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.upsert_team_opponent(NULL,'Rival Esports','RVL','Jogam rápido no B') AS op \gset
SELECT t.expect_error($$SELECT public.upsert_team_opponent(NULL,'Rival Esports','RV2','')$$, 'TEAM_NAME_TAKEN');
SELECT t.expect_error(format($$SELECT public.link_team_opponent_match(%L,'70000000-0000-0000-0000-000000000002',true)$$, :'op'), 'TEAM_BAD_ACTION');
SELECT public.link_team_opponent_match(:'op','70000000-0000-0000-0000-000000000001',true);
SELECT public.link_team_opponent_match(:'op','70000000-0000-0000-0000-000000000001',true);
SELECT t.ok((SELECT count(*) FROM public.team_opponent_matches) = 1, 'link only own team matches, idempotent');
-- calendar
SELECT t.expect_error($$SELECT public.upsert_team_event(NULL,'{"kind":"practice","title":"Treino","starts_at":"2020-01-01T20:00:00Z"}')$$, 'TEAM_BAD_EVENT_DATE');
SELECT public.upsert_team_event(NULL, jsonb_build_object('kind','match','title','Oficial vs Rival','starts_at', (now() + interval '2 days')::text, 'opponent_id', :'op')) AS ev \gset
SELECT t.expect_error($$SELECT public.upsert_team_event(NULL, jsonb_build_object('kind','match','title','x y','starts_at',(now()+interval '1 day')::text,'ends_at',(now())::text))$$, 'check constraint');
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT t.ok((SELECT count(*) FROM public.team_events) = 1 AND (SELECT count(*) FROM public.team_opponents) = 1, 'members read');
SELECT t.expect_error(format($$SELECT public.delete_team_event(%L)$$, :'ev'), 'TEAM_FORBIDDEN');
SELECT t.act('00000000-0000-0000-0000-0000000000f2');
SELECT t.ok((SELECT count(*) FROM public.team_events) = 0 AND (SELECT count(*) FROM public.team_opponent_matches) = 0, 'outsider reads nothing');
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.delete_team_event(:'ev');
SELECT t.ok((SELECT count(*) FROM public.team_events) = 0, 'staff deletes');
RESET ROLE;
SET ROLE authenticated; SELECT t.act('00000000-0000-0000-0000-00000000000a'); SELECT public.archive_team(:'team'); RESET ROLE;
UPDATE public.teams SET purge_after = now() - interval '1 minute' WHERE id = :'team';
SELECT public.team_retention_run(5);
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.team_opponents) AND NOT EXISTS (SELECT 1 FROM public.team_opponent_matches), 'opponents purged');
SELECT t.ok(EXISTS (SELECT 1 FROM public.matches WHERE id = '70000000-0000-0000-0000-000000000001'), 'canonical match untouched');
SELECT 'T14 T15 SCENARIOS PASSED' AS result;
