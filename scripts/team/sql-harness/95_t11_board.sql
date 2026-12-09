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
-- ===== T11: Tactical Lab =====
-- give B edit_board; C has no permission; F2 outsider
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.set_team_member_permissions((SELECT id FROM public.team_members WHERE user_id='00000000-0000-0000-0000-00000000000b'), '{"edit_board":true}');
SELECT public.create_team_board('Execute B','de_mirage','t','execute') AS board \gset
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT t.expect_error($$SELECT public.create_team_board('X','de_mirage','t','free')$$, 'TEAM_FORBIDDEN');
SELECT t.expect_error(format($$SELECT public.apply_board_ops(%L,'[{"client_op_id":"c-000001","op":"add","shape_id":"s-000001","shape":{"t":"pen"}}]')$$, :'board'), 'TEAM_FORBIDDEN');
SELECT t.ok((SELECT count(*) FROM public.team_boards) = 1, 'member without permission can read the board');
-- owner and B edit concurrently: seqs monotonic, LWW per shape, tombstone, idempotent retry
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.apply_board_ops(:'board', '[{"client_op_id":"a-000001","op":"add","shape_id":"s-000001","shape":{"t":"arrow","c":"t","p":[1,2,3,4]}},{"client_op_id":"a-000002","op":"add","shape_id":"s-000002","shape":{"t":"circle","c":"ct","p":[5,5,9,9]}}]') AS r1 \gset
SELECT t.ok((:'r1'::jsonb->1->>'seq') = '2', 'seq 1..2');
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT public.apply_board_ops(:'board', '[{"client_op_id":"b-000001","op":"update","shape_id":"s-000001","shape":{"t":"arrow","c":"brand","p":[1,2,30,40]}},{"client_op_id":"b-000002","op":"delete","shape_id":"s-000002"}]') AS r2 \gset
SELECT t.ok((:'r2'::jsonb->1->>'seq') = '4', 'seq continues for the other user');
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.apply_board_ops(:'board', '[{"client_op_id":"a-000003","op":"update","shape_id":"s-000002","shape":{"t":"circle","c":"t","p":[1,1,2,2]}}]') AS r3 \gset
SELECT t.ok((:'r3'::jsonb->0->>'status') = 'DELETED', 'editing a deleted shape is rejected');
SELECT public.apply_board_ops(:'board', '[{"client_op_id":"a-000001","op":"add","shape_id":"s-000001","shape":{"t":"arrow","c":"t","p":[1,2,3,4]}}]') AS r4 \gset
SELECT t.ok((:'r4'::jsonb->0->>'status') = 'dup' AND (:'r4'::jsonb->0->>'seq') = '1', 'retry is idempotent');
SELECT t.ok((SELECT shape->>'c' FROM public.team_board_shapes WHERE shape_id='s-000001') = 'brand', 'last writer wins per shape');
SELECT t.ok((SELECT deleted FROM public.team_board_shapes WHERE shape_id='s-000002'), 'delete is a tombstone');
SELECT t.ok((SELECT last_seq FROM public.team_boards WHERE id = :'board') = 4, 'board last_seq');
SELECT t.ok((SELECT count(*) FROM public.team_board_ops WHERE board_id = :'board' AND seq > 2) = 2, 'catch-up after seq');
-- versions and metadata
SELECT public.update_team_board(:'board', '{"title":"Execute B rápido","steps":[{"who":"awp","action":"smoke CT"}]}');
SELECT t.ok(public.save_team_board_version(:'board') = 1, 'version 1');
SELECT t.ok((SELECT jsonb_array_length(shapes) FROM public.team_board_versions WHERE board_id = :'board' AND version = 1) = 1, 'snapshot excludes tombstones');
SELECT t.expect_error(format($$SELECT public.update_team_board(%L,'{"steps":[1,2,3,4,5,6,7,8,9,10,11,12,13]}')$$, :'board'), 'check constraint');
-- realtime topic authorization
SELECT t.ok(public.team_board_topic_allowed('team-board:' || :'board'), 'member allowed on channel');
SELECT t.act('00000000-0000-0000-0000-0000000000f2');
SELECT t.ok(NOT public.team_board_topic_allowed('team-board:' || :'board'), 'outsider refused on channel');
SELECT t.ok(NOT public.team_board_topic_allowed('other:' || :'board'), 'other topics refused');
SELECT t.ok((SELECT count(*) FROM public.team_boards) = 0 AND (SELECT count(*) FROM public.team_board_ops) = 0, 'outsider reads nothing');
SELECT t.expect_error(format($$INSERT INTO public.team_board_ops(board_id,seq,client_op_id,op,shape_id) VALUES (%L,99,'x-000001','add','s-000009')$$, :'board'), 'permission denied');
RESET ROLE;
-- dissolution + purge removes the boards
SET ROLE authenticated; SELECT t.act('00000000-0000-0000-0000-00000000000a'); SELECT public.archive_team(:'team'); RESET ROLE;
UPDATE public.teams SET purge_after = now() - interval '1 minute' WHERE id = :'team';
SELECT public.team_retention_run(5);
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.team_boards) AND NOT EXISTS (SELECT 1 FROM public.team_board_ops), 'boards purged with the team');
SELECT 'T11 SCENARIOS PASSED' AS result;
