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
-- ===== T12: reviews and playbook =====
INSERT INTO public.matches (id, played_at, map) VALUES ('60000000-0000-0000-0000-000000000001', now() - interval '1 day', 'mirage'),
 ('60000000-0000-0000-0000-000000000002', now() - interval '1 day', 'nuke');
INSERT INTO public.team_matches (team_id, match_id, recognized_count) VALUES (:'team', '60000000-0000-0000-0000-000000000001', 3);
INSERT INTO public.match_rounds (match_id, round_number) SELECT '60000000-0000-0000-0000-000000000001', g FROM generate_series(1, 13) g;
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT t.expect_error($$SELECT public.create_team_review('Por que perdemos os retakes?', '[]')$$, 'TEAM_FORBIDDEN');
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT t.expect_error($$SELECT public.create_team_review('Rounds de outro time', '[{"match_id":"60000000-0000-0000-0000-000000000002","round":3}]')$$, 'TEAM_BAD_ACTION');
SELECT public.create_team_review('Por que perdemos os retakes?', '[{"match_id":"60000000-0000-0000-0000-000000000001","round":7}]') AS rv \gset
SELECT public.add_team_review_action(:'rv', 'Retake B sempre com 2 flashes') AS a1 \gset
SELECT public.add_team_review_action(:'rv', 'Chamar rotação no 1:00') AS a2 \gset
SELECT t.expect_error(format($$SELECT public.add_team_review_action(%L, 'Terceira ação')$$, :'rv'), 'TEAM_REVIEW_ACTION_LIMIT');
SELECT public.set_team_review_action(:'a1', 'done');
SELECT public.add_team_review_action(:'rv', 'Terceira ação, agora cabe') AS a3 \gset
SELECT t.expect_error(format($$SELECT public.set_team_review_action(%L, 'open')$$, :'a1'), 'TEAM_REVIEW_ACTION_LIMIT');
SELECT t.ok((SELECT count(*) FROM public.team_review_actions WHERE status='open') = 2, 'max 2 open actions');
-- member reads, outsider does not
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT t.ok((SELECT count(*) FROM public.team_reviews) = 1 AND (SELECT count(*) FROM public.team_review_actions) = 3, 'member reads review');
SELECT t.act('00000000-0000-0000-0000-0000000000f2');
SELECT t.ok((SELECT count(*) FROM public.team_reviews) = 0, 'outsider reads nothing');
-- playbook: duplicate, favorite (per user), link only to own team matches
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.create_team_board('Retake B','de_mirage','ct','retake') AS bd \gset
SELECT public.apply_board_ops(:'bd', '[{"client_op_id":"a-000001","op":"add","shape_id":"s-000001","shape":{"t":"smoke","c":"neutral","p":[1,2]}},{"client_op_id":"a-000002","op":"add","shape_id":"s-000002","shape":{"t":"flash","c":"neutral","p":[3,4]}},{"client_op_id":"a-000003","op":"delete","shape_id":"s-000002"}]');
SELECT public.duplicate_team_board(:'bd') AS copy \gset
SELECT t.ok((SELECT count(*) FROM public.team_board_shapes WHERE board_id = :'copy') = 1 AND (SELECT last_seq FROM public.team_boards WHERE id = :'copy') = 1, 'copy without tombstones, fresh seq');
SELECT t.ok((SELECT title FROM public.team_boards WHERE id = :'copy') = 'Retake B (cópia)', 'copy title');
SELECT public.apply_board_ops(:'copy', '[{"client_op_id":"a-000009","op":"add","shape_id":"s-000009","shape":{"t":"he","c":"t","p":[5,5]}}]') AS cp \gset
SELECT t.ok((:'cp'::jsonb->0->>'seq') = '2', 'copy continues its own seq');
SELECT public.toggle_team_board_favorite(:'bd', true);
SELECT t.ok((SELECT count(*) FROM public.team_board_favorites) = 1, 'favorite saved');
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT t.ok((SELECT count(*) FROM public.team_board_favorites) = 0, 'favorites are per user');
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT t.expect_error(format($$SELECT public.link_team_board(%L,'60000000-0000-0000-0000-000000000002',3)$$, :'bd'), 'TEAM_BAD_ACTION');
SELECT public.link_team_board(:'bd', '60000000-0000-0000-0000-000000000001', 7);
SELECT t.ok((SELECT source_round FROM public.team_boards WHERE id = :'bd') = 7, 'linked to own match round');
RESET ROLE;
SELECT 'T12 SCENARIOS PASSED' AS result;
