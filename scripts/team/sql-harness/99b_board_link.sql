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

-- ===== board ↔ match link =====
INSERT INTO public.matches (id, played_at, map) VALUES
 ('70000000-0000-0000-0000-000000000001', now() - interval '1 day', 'de_mirage'),
 ('70000000-0000-0000-0000-000000000002', now() - interval '1 day', 'de_nuke'),
 ('70000000-0000-0000-0000-000000000003', now() - interval '1 day', 'de_mirage');
INSERT INTO public.team_matches (team_id, match_id, recognized_count) VALUES
 (:'team', '70000000-0000-0000-0000-000000000001', 3), (:'team', '70000000-0000-0000-0000-000000000002', 3);
INSERT INTO public.match_rounds (match_id, round_number) SELECT '70000000-0000-0000-0000-000000000001', g FROM generate_series(1, 24) g;
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.set_team_member_permissions((SELECT id FROM public.team_members WHERE user_id='00000000-0000-0000-0000-00000000000b'), '{"edit_board":true}');
SELECT public.create_team_board('Retake B','de_mirage','ct','retake') AS bd \gset
-- owner links to his team's mirage match, round 12
SELECT public.link_team_board(:'bd', '70000000-0000-0000-0000-000000000001', 12);
SELECT t.ok((SELECT source_match_id = '70000000-0000-0000-0000-000000000001' AND source_round = 12 FROM public.team_boards WHERE id = :'bd'), 'linked');
-- wrong map, round outside the match, match of no team
SELECT t.expect_error(format($$SELECT public.link_team_board(%L,'70000000-0000-0000-0000-000000000002',3)$$, :'bd'), 'TEAM_MAP_MISMATCH');
SELECT t.expect_error(format($$SELECT public.link_team_board(%L,'70000000-0000-0000-0000-000000000001',25)$$, :'bd'), 'TEAM_BAD_ROUND');
SELECT t.expect_error(format($$SELECT public.link_team_board(%L,'70000000-0000-0000-0000-000000000003',1)$$, :'bd'), 'TEAM_BAD_ACTION');
SELECT t.ok((SELECT source_round FROM public.team_boards WHERE id = :'bd') = 12, 'failed calls change nothing');
-- whole-match link (no round) is allowed
SELECT public.link_team_board(:'bd', '70000000-0000-0000-0000-000000000001', NULL);
SELECT t.ok((SELECT source_round IS NULL AND source_match_id IS NOT NULL FROM public.team_boards WHERE id = :'bd'), 'match without round');
-- B (edit_board) can relink; C (no permission) cannot; outsider cannot
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT public.link_team_board(:'bd', '70000000-0000-0000-0000-000000000001', 5);
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT t.ok((SELECT source_round FROM public.team_boards WHERE id = :'bd') = 5, 'member reads the link');
SELECT t.expect_error(format($$SELECT public.link_team_board(%L,NULL,NULL)$$, :'bd'), 'TEAM_FORBIDDEN');
SELECT t.act('00000000-0000-0000-0000-0000000000f2');
SELECT t.ok((SELECT count(*) FROM public.team_boards WHERE id = :'bd') = 0, 'outsider cannot read the board');
SELECT t.expect_error(format($$SELECT public.link_team_board(%L,NULL,NULL)$$, :'bd'), 'TEAM_FORBIDDEN');
-- unlink clears both columns
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.link_team_board(:'bd', NULL, 9);
SELECT t.ok((SELECT source_match_id IS NULL AND source_round IS NULL FROM public.team_boards WHERE id = :'bd'), 'unlinked');
RESET ROLE;
SELECT 'BOARD LINK OK';
