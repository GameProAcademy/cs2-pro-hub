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
-- ===== T10 / G3 with simulated data =====
-- one team demo (A uploads); match: A B C F1 on CT (round 1), D on T (other side), E outsider on CT
INSERT INTO auth.users VALUES ('00000000-0000-0000-0000-0000000000e9','e9@x') ON CONFLICT DO NOTHING;
INSERT INTO public.uploads (id, user_id) VALUES ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a');
INSERT INTO public.matches (id, player_id, played_at, map) VALUES ('40000000-0000-0000-0000-000000000001',
  (SELECT id FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000a'), now() - interval '1 hour', 'mirage');
INSERT INTO public.match_participants (match_id, participant_key, steam_id64, team, internal_player_id) VALUES
 ('40000000-0000-0000-0000-000000000001','ka','76561198000000000a',NULL,(SELECT id FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000a')),
 ('40000000-0000-0000-0000-000000000001','kb','76561198000000000b',NULL,NULL),
 ('40000000-0000-0000-0000-000000000001','kc','76561198000000000c',NULL,NULL),
 ('40000000-0000-0000-0000-000000000001','kf','765611980000000001',NULL,NULL),
 ('40000000-0000-0000-0000-000000000001','kd','76561198000000000d',NULL,NULL),
 ('40000000-0000-0000-0000-000000000001','ke','76561190000000777',NULL,NULL);
INSERT INTO public.round_players (match_id, round_number, participant_key, side) VALUES
 ('40000000-0000-0000-0000-000000000001',1,'ka','CT'),('40000000-0000-0000-0000-000000000001',1,'kb','CT'),
 ('40000000-0000-0000-0000-000000000001',1,'kc','CT'),('40000000-0000-0000-0000-000000000001',1,'kf','CT'),
 ('40000000-0000-0000-0000-000000000001',1,'kd','T'),('40000000-0000-0000-0000-000000000001',1,'ke','CT');
-- the uploader's own projection (already persisted by the pipeline)
INSERT INTO public.match_metrics (match_id, player_id, rounds_played, kills, deaths, adr, rating) VALUES
 ('40000000-0000-0000-0000-000000000001',(SELECT id FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000a'),24,22,15,88.4,1.21);
INSERT INTO public.player_dna_snapshots (player_id, payload) VALUES ((SELECT id FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000a'), '{"v":1}');
-- F1 opted out of fan-out
UPDATE public.team_members SET fanout_opt_out = true WHERE user_id = '00000000-0000-0000-0000-0000000000f1';
SELECT md5(string_agg(t::text,'|' ORDER BY id)) AS matches_before FROM public.matches t \gset
SELECT md5(string_agg(t::text,'|')) AS a_metrics_before FROM public.match_metrics t WHERE player_id = (SELECT id FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000a') \gset
SELECT md5(string_agg(t::text,'|')) AS dna_before FROM public.player_dna_snapshots t \gset
\set M '{"rounds_played":24,"kills":18,"deaths":16,"assists":4,"adr":79.5,"kast":70.8,"rating":1.05}'
\set F '{"sample_rounds":24,"sample_opening_duels":6,"sample_clutches":2,"extraction_confidence":0.97,"partial_parse":false,"features":{"aim":0.6},"schema_version":3,"analysis_version":"x"}'
-- not a team demo yet -> nothing happens
SELECT t.ok(public.persist_team_member_projection('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',NULL,'00000000-0000-0000-0000-00000000000b','kb','ka',:'M',:'F') = 'skipped:NOT_TEAM_DEMO', 'requires team demo');
SELECT public.team_register_upload('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a');
-- only service_role
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT t.expect_error($$SELECT public.persist_team_member_projection('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',NULL,'00000000-0000-0000-0000-00000000000b','kb','ka','{}','{}')$$, 'permission denied');
RESET ROLE;
-- B and C projected; D other side; F1 opted out; E outsider; A is the uploader; B with C's key refused
SELECT public.persist_team_member_projection('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',NULL,'00000000-0000-0000-0000-00000000000b','kb','ka',:'M',:'F') AS rb \gset
SELECT t.ok(:'rb' LIKE 'projected:%', 'B projected');
SELECT t.ok(public.persist_team_member_projection('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',NULL,'00000000-0000-0000-0000-00000000000c','kc','ka',:'M',:'F') LIKE 'projected:%', 'C projected');
SELECT t.ok(public.persist_team_member_projection('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',NULL,'00000000-0000-0000-0000-00000000000d','kd','ka',:'M',:'F') = 'skipped:OTHER_SIDE', 'D on the other side skipped');
SELECT t.ok(public.persist_team_member_projection('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',NULL,'00000000-0000-0000-0000-0000000000f1','kf','ka',:'M',:'F') = 'skipped:OPTED_OUT', 'F1 opted out');
SELECT t.ok(public.persist_team_member_projection('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',NULL,'00000000-0000-0000-0000-0000000000e9','ke','ka',:'M',:'F') = 'skipped:NOT_MEMBER', 'outsider skipped');
SELECT t.ok(public.persist_team_member_projection('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',NULL,'00000000-0000-0000-0000-00000000000a','ka','ka',:'M',:'F') = 'skipped:IS_UPLOADER', 'uploader untouched');
SELECT t.ok(public.persist_team_member_projection('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',NULL,'00000000-0000-0000-0000-00000000000b','kc','ka',:'M',:'F') = 'skipped:STEAM_MISMATCH', 'wrong participant refused');
-- idempotency: re-run B -> already_present, still one row
SELECT t.ok(public.persist_team_member_projection('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',NULL,'00000000-0000-0000-0000-00000000000b','kb','ka',:'M',:'F') LIKE 'already_present:%', 'idempotent');
SELECT t.ok((SELECT count(*) FROM public.match_metrics WHERE match_id='40000000-0000-0000-0000-000000000001') = 3, 'A + B + C metrics, no duplicates');
SELECT t.ok((SELECT count(*) FROM public.match_features WHERE match_id='40000000-0000-0000-0000-000000000001') = 2, 'features for B and C');
-- ownership: matches row untouched (uploader keeps it), participants linked to the right players
SELECT t.ok((SELECT md5(string_agg(t::text,'|' ORDER BY id)) FROM public.matches t) = :'matches_before', 'matches untouched (ownership)');
SELECT t.ok((SELECT internal_player_id FROM public.match_participants WHERE participant_key='kb' AND match_id='40000000-0000-0000-0000-000000000001') = (SELECT id FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000b'), 'B participant linked to B');
SELECT t.ok((SELECT internal_player_id FROM public.match_participants WHERE participant_key='kd') IS NULL, 'D participant not linked');
SELECT t.ok((SELECT internal_player_id FROM public.match_participants WHERE participant_key='ke') IS NULL, 'outsider participant not linked');
-- uploader metrics and DNA preserved byte for byte
SELECT t.ok((SELECT md5(string_agg(t::text,'|')) FROM public.match_metrics t WHERE player_id = (SELECT id FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000a')) = :'a_metrics_before', 'uploader metrics preserved');
SELECT t.ok((SELECT md5(string_agg(t::text,'|')) FROM public.player_dna_snapshots t) = :'dna_before', 'DNA rows untouched by the RPC (refresh is per member, in the app)');
-- B's metrics are B's (values from his own participant), not the uploader's
SELECT t.ok((SELECT kills = 18 AND adr = 79.5 FROM public.match_metrics WHERE player_id = (SELECT id FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000b')), 'B metrics stored for B');
-- registry: one line per member, with reasons
SELECT t.ok((SELECT string_agg(state || coalesce('/'||reason,''), ',' ORDER BY state, reason) FROM public.team_demo_distributions) = 'projected,projected,skipped/OPTED_OUT,skipped/OTHER_SIDE', 'distribution registry: a retry keeps the first projected evidence');
-- registry visible to members only
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-0000000000e9');
SELECT t.ok((SELECT count(*) FROM public.team_demo_distributions) = 0, 'outsider sees no registry');
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT t.ok((SELECT count(*) FROM public.team_demo_distributions) = 4, 'member sees registry');
RESET ROLE;
-- a participant already claimed by another player is never overwritten
UPDATE public.match_participants SET internal_player_id = gen_random_uuid() WHERE participant_key = 'kf';
UPDATE public.team_members SET fanout_opt_out = false WHERE user_id = '00000000-0000-0000-0000-0000000000f1';
SELECT t.ok(public.persist_team_member_projection('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',NULL,'00000000-0000-0000-0000-0000000000f1','kf','ka',:'M',:'F') = 'skipped:PARTICIPANT_TAKEN', 'claimed participant protected');
-- ===== hardening 20261209060000 =====
-- already_present never overwrites: B's stored row changed by "his own upload" stays as is
UPDATE public.match_metrics SET kills = 99 WHERE player_id = (SELECT id FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000b');
SELECT md5(string_agg(t::text,'|')) AS b_feat_before FROM public.match_features t WHERE player_id = (SELECT id FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000b') \gset
SELECT t.ok(public.persist_team_member_projection('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',NULL,'00000000-0000-0000-0000-00000000000b','kb','ka',:'M',:'F') LIKE 'already_present:%', 'rerun is already_present');
SELECT t.ok((SELECT state FROM public.team_demo_distributions d JOIN public.team_members m ON m.id = d.member_id WHERE m.user_id = '00000000-0000-0000-0000-00000000000b') = 'projected', 'registry keeps projected after a retry');
SELECT t.ok((SELECT kills FROM public.match_metrics WHERE player_id = (SELECT id FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000b')) = 99, 'existing metrics NOT overwritten');
SELECT t.ok((SELECT md5(string_agg(t::text,'|')) FROM public.match_features t WHERE player_id = (SELECT id FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000b')) = :'b_feat_before', 'existing features NOT rewritten');
-- an unverified SteamID (typed into player_profiles) is not trusted: no projection, no recognition
INSERT INTO auth.users VALUES ('00000000-0000-0000-0000-0000000000c9','c9@x') ON CONFLICT DO NOTHING;
INSERT INTO public.player_profiles (user_id, nickname, public_id, steam_id) VALUES ('00000000-0000-0000-0000-0000000000c9','c9','CCC009','76561198000000000z');
INSERT INTO public.team_members (team_id, user_id, player_id, admin_role, roster_type, consented_at, consent_version, joined_at)
SELECT :'team', '00000000-0000-0000-0000-0000000000c9', id, 'player', 'substitute', now(), 1, now() - interval '10 days' FROM public.player_profiles WHERE user_id = '00000000-0000-0000-0000-0000000000c9';
INSERT INTO public.match_participants (match_id, participant_key, steam_id64, team) VALUES ('40000000-0000-0000-0000-000000000001','kz','76561198000000000z',NULL);
INSERT INTO public.round_players (match_id, round_number, participant_key, side) VALUES ('40000000-0000-0000-0000-000000000001',1,'kz','CT');
SELECT t.ok(public.persist_team_member_projection('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',NULL,'00000000-0000-0000-0000-0000000000c9','kz','ka',:'M',:'F') = 'skipped:STEAM_MISMATCH', 'unverified SteamID refused');
SELECT t.ok((SELECT internal_player_id FROM public.match_participants WHERE participant_key='kz') IS NULL, 'unverified participant not claimed');
-- someone typing ANOTHER player's SteamID into his profile gains nothing either
UPDATE public.player_profiles SET steam_id = '76561198000000000d' WHERE user_id = '00000000-0000-0000-0000-0000000000c9';
SELECT t.ok(public.persist_team_member_projection('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',NULL,'00000000-0000-0000-0000-0000000000c9','kd','ka',:'M',:'F') = 'skipped:STEAM_MISMATCH', 'impersonated SteamID refused');
-- recognition counts verified members only: A B C F1 = 4 on CT (c9 and its typed SteamID ignored)
SELECT public.team_detect_match(:'team', '40000000-0000-0000-0000-000000000001') IS NOT NULL AS det \gset
SELECT t.ok((SELECT recognized_count FROM public.team_matches WHERE team_id = :'team' AND match_id = '40000000-0000-0000-0000-000000000001') = 4, 'recognition ignores unverified SteamIDs');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.team_match_players tmp JOIN public.team_members m ON m.id = tmp.member_id WHERE m.user_id = '00000000-0000-0000-0000-0000000000c9'), 'unverified member not in the lineup');
SELECT 'T10 SCENARIOS PASSED' AS result;
