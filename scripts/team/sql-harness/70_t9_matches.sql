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
SELECT md5(string_agg(t::text,'|' ORDER BY id)) AS mp_before FROM public.match_participants t \gset
-- match 1: A, B, C on side CT + D on T (3 recognized same side) -> team match, not full
INSERT INTO public.matches (id, played_at, map) VALUES ('10000000-0000-0000-0000-000000000001', now() - interval '2 days', 'mirage');
INSERT INTO public.match_participants (match_id, participant_key, steam_id64, team) VALUES
 ('10000000-0000-0000-0000-000000000001','p1','76561198000000000a','CT'),
 ('10000000-0000-0000-0000-000000000001','p2','76561198000000000b','CT'),
 ('10000000-0000-0000-0000-000000000001','p3','76561198000000000c','CT'),
 ('10000000-0000-0000-0000-000000000001','p4','76561198000000000d','T'),
 ('10000000-0000-0000-0000-000000000001','p5','76561190000000099','T');
-- match 2: only A and B -> not a team match
INSERT INTO public.matches (id, played_at, map) VALUES ('10000000-0000-0000-0000-000000000002', now() - interval '1 day', 'inferno');
INSERT INTO public.match_participants (match_id, participant_key, steam_id64, team) VALUES
 ('10000000-0000-0000-0000-000000000002','p1','76561198000000000a','T'),('10000000-0000-0000-0000-000000000002','p2','76561198000000000b','T');
-- match 3: A B C D F1 same side but BEFORE they joined (30 days ago) -> not counted
INSERT INTO public.matches (id, played_at, map) VALUES ('10000000-0000-0000-0000-000000000003', now() - interval '30 days', 'nuke');
INSERT INTO public.match_participants (match_id, participant_key, steam_id64, team) VALUES
 ('10000000-0000-0000-0000-000000000003','p1','76561198000000000a','CT'),('10000000-0000-0000-0000-000000000003','p2','76561198000000000b','CT'),
 ('10000000-0000-0000-0000-000000000003','p3','76561198000000000c','CT'),('10000000-0000-0000-0000-000000000003','p4','76561198000000000d','CT'),
 ('10000000-0000-0000-0000-000000000003','p5','765611980000000001','CT');
-- match 4: full five (A B C D F1) on T yesterday -> full lineup
INSERT INTO public.matches (id, played_at, map) VALUES ('10000000-0000-0000-0000-000000000004', now() - interval '1 day', 'ancient');
INSERT INTO public.match_participants (match_id, participant_key, steam_id64, team) VALUES
 ('10000000-0000-0000-0000-000000000004','p1','76561198000000000a','T'),('10000000-0000-0000-0000-000000000004','p2','76561198000000000b','T'),
 ('10000000-0000-0000-0000-000000000004','p3','76561198000000000c','T'),('10000000-0000-0000-0000-000000000004','p4','76561198000000000d','T'),
 ('10000000-0000-0000-0000-000000000004','p5','765611980000000001','T');
-- match 5: real-data shape — participant.team NULL, sides only in round_players; A B C on CT in round 1
-- (T in round 13 after the swap), D E on T: team match on CT. Match 6: sides unknown -> never counted.
INSERT INTO public.matches (id, played_at, map) VALUES ('10000000-0000-0000-0000-000000000005', now() - interval '1 day', 'anubis'),
 ('10000000-0000-0000-0000-000000000006', now() - interval '1 day', 'dust2');
INSERT INTO public.match_participants (match_id, participant_key, steam_id64, team) VALUES
 ('10000000-0000-0000-0000-000000000005','76561198000000000a','76561198000000000a',NULL),('10000000-0000-0000-0000-000000000005','76561198000000000b','76561198000000000b',NULL),
 ('10000000-0000-0000-0000-000000000005','76561198000000000c','76561198000000000c',NULL),('10000000-0000-0000-0000-000000000005','76561198000000000d','76561198000000000d',NULL),
 ('10000000-0000-0000-0000-000000000006','76561198000000000a','76561198000000000a',NULL),('10000000-0000-0000-0000-000000000006','76561198000000000b','76561198000000000b',NULL),
 ('10000000-0000-0000-0000-000000000006','76561198000000000c','76561198000000000c',NULL),('10000000-0000-0000-0000-000000000006','76561198000000000d','76561198000000000d',NULL);
INSERT INTO public.round_players (match_id, round_number, participant_key, side) VALUES
 ('10000000-0000-0000-0000-000000000005',1,'76561198000000000a','CT'),('10000000-0000-0000-0000-000000000005',1,'76561198000000000b','CT'),
 ('10000000-0000-0000-0000-000000000005',1,'76561198000000000c','CT'),('10000000-0000-0000-0000-000000000005',1,'76561198000000000d','T'),
 ('10000000-0000-0000-0000-000000000005',13,'76561198000000000a','T'),('10000000-0000-0000-0000-000000000005',13,'76561198000000000b','T'),
 ('10000000-0000-0000-0000-000000000005',13,'76561198000000000c','T'),('10000000-0000-0000-0000-000000000005',13,'76561198000000000d','CT');
SELECT md5(string_agg(t::text,'|' ORDER BY id)) AS mp_mid FROM public.match_participants t \gset
SELECT md5(string_agg(t::text,'|' ORDER BY id)) AS m_mid FROM public.matches t \gset
-- detection: outsider forbidden, member allowed; helper not callable directly
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-0000000000f2');
SELECT t.expect_error(format($$SELECT public.team_detect_matches(%L)$$, :'team'), 'TEAM_FORBIDDEN');
SELECT t.expect_error(format($$SELECT public.team_detect_match(%L,'10000000-0000-0000-0000-000000000001')$$, :'team'), 'permission denied');
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT public.team_detect_matches(:'team') AS n \gset
SELECT t.ok(:'n' = '3', 'three team matches detected (1, 4, 5)');
SELECT t.ok((SELECT recognized_count = 3 AND match_team_label = 'CT' FROM public.team_matches WHERE match_id = '10000000-0000-0000-0000-000000000005'), 'side from first round, not merged across halftime');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.team_matches WHERE match_id = '10000000-0000-0000-0000-000000000006'), 'no side info -> not a team match');
SELECT t.ok((SELECT recognized_count = 3 AND NOT full_lineup AND match_team_label = 'CT' FROM public.team_matches WHERE match_id = '10000000-0000-0000-0000-000000000001'), 'match 1: 3 on CT');
SELECT t.ok((SELECT recognized_count = 5 AND full_lineup FROM public.team_matches WHERE match_id = '10000000-0000-0000-0000-000000000004'), 'match 4: full lineup');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.team_matches WHERE match_id IN ('10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003')), '2 players / before joining not counted');
SELECT t.ok((SELECT count(*) FROM public.team_match_players tp JOIN public.team_matches tm ON tm.id = tp.team_match_id WHERE tm.match_id = '10000000-0000-0000-0000-000000000001') = 3, 'only same-side players linked');
-- idempotent
SELECT public.team_detect_matches(:'team');
SELECT t.ok((SELECT count(*) FROM public.team_matches) = 3 AND (SELECT count(*) FROM public.team_match_players) = 11, 'idempotent');
-- outsider sees nothing
SELECT t.act('00000000-0000-0000-0000-0000000000f2');
SELECT t.ok((SELECT count(*) FROM public.team_matches) = 0, 'outsider sees no team matches');
-- canonical untouched
RESET ROLE;
SELECT t.ok((SELECT md5(string_agg(t::text,'|' ORDER BY id)) FROM public.match_participants t) = :'mp_mid', 'participants untouched');
SELECT t.ok((SELECT md5(string_agg(t::text,'|' ORDER BY id)) FROM public.matches t) = :'m_mid', 'matches untouched');
-- team demo upload mark: service-side, only for owner / upload_demo, honouring the preference
INSERT INTO public.uploads (id, user_id) VALUES ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b'),
 ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000a'),
 ('20000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-00000000000a');
INSERT INTO public.demo_jobs (upload_id, user_id, match_id, status) VALUES ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000004','processed');
SELECT t.ok(public.team_register_upload('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b') IS NULL, 'member without upload_demo: not a team demo');
SELECT t.ok(public.team_register_upload('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000b') IS NULL, 'someone else''s upload: refused');
SELECT t.ok(public.team_register_upload('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000a') = :'team'::uuid, 'owner upload marked');
SELECT public.team_register_upload('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000a');
SELECT t.ok((SELECT count(*) FROM public.team_demo_uploads) = 1, 'idempotent mark');
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT t.expect_error($$SELECT public.team_register_upload('20000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-00000000000a')$$, 'permission denied');
SELECT public.set_my_upload_as_team(false);
RESET ROLE;
SELECT t.ok(public.team_register_upload('20000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-00000000000a') IS NULL, 'preference off: not marked');
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT t.expect_error(format($$INSERT INTO public.team_matches(team_id,match_id,recognized_count) VALUES (%L,'10000000-0000-0000-0000-000000000002',3)$$, :'team'), 'permission denied');
RESET ROLE;
SET ROLE anon;
SELECT t.expect_error($$SELECT count(*) FROM public.team_matches$$, 'permission denied');
RESET ROLE;
-- dissolution + purge removes the read model, never the canonical rows
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.archive_team(:'team');
RESET ROLE;
UPDATE public.teams SET purge_after = now() - interval '1 minute' WHERE id = :'team';
SELECT public.team_retention_run(10);
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.team_matches WHERE team_id = :'team') AND NOT EXISTS (SELECT 1 FROM public.team_demo_uploads WHERE team_id = :'team'), 'read model purged');
SELECT t.ok((SELECT md5(string_agg(t::text,'|' ORDER BY id)) FROM public.match_participants t) = :'mp_mid', 'participants untouched after purge');
SELECT t.ok((SELECT count(*) FROM public.uploads) = 3 AND (SELECT count(*) FROM public.demo_jobs) = 1, 'uploads and jobs untouched after purge');
SELECT 'T9 SCENARIOS PASSED' AS result;
