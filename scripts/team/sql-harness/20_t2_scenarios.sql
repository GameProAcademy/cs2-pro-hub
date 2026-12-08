-- T2 invite scenarios. Run after 00_stub, T1 migration, T2 migration (fresh database; 10_t1 not needed).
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
-- setup: A owns an approved+created team (coach_mode dedicated)
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.request_team_activation('Game Pro Academy','GPA','',NULL,NULL,'{}',NULL) AS req \gset
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT public.admin_decide_team_request(:'req','approve',NULL);
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT (public.create_team_from_request(:'req','Game Pro Academy','GPA','dedicated','{igl}',1::smallint)).id AS team \gset
RESET ROLE;
SELECT public_id AS pid_b FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000b' \gset
SELECT public_id AS pid_c FROM public.player_profiles WHERE user_id='00000000-0000-0000-0000-00000000000c' \gset
SET ROLE authenticated;
-- lookup returns nickname only
SELECT t.ok((SELECT nickname FROM public.team_lookup_player(lower(:'pid_b'))) = 'b', 'lookup by public id');
-- outsider cannot invite; owner invites B by public id; duplicate refused; self refused
SELECT t.act('00000000-0000-0000-0000-00000000000d');
SELECT t.expect_error(format($$SELECT public.invite_to_team_by_public_id(%L,%L,'player')$$, :'team', :'pid_b'), 'TEAM_FORBIDDEN');
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.invite_to_team_by_public_id(:'team', :'pid_b', 'player') AS inv_b \gset
SELECT t.expect_error(format($$SELECT public.invite_to_team_by_public_id(%L,%L,'player')$$, :'team', :'pid_b'), 'TEAM_INVITE_ALREADY_PENDING');
SELECT t.expect_error(format($$SELECT public.invite_to_team_by_public_id(%L,'ZZZZZZ','player')$$, :'team'), 'TEAM_INVITE_UNAVAILABLE');
-- token_hash is not readable by clients
SELECT t.expect_error($$SELECT token_hash FROM public.team_invites$$, 'permission denied');
-- D cannot accept B's invite; B sees it; consent enforced; B accepts -> starter
SELECT t.act('00000000-0000-0000-0000-00000000000d');
SELECT t.ok((SELECT count(*) FROM public.team_invites) = 0, 'outsider sees no invites');
SELECT t.expect_error(format($$SELECT public.accept_team_invite(%L,1::smallint)$$, :'inv_b'), 'TEAM_FORBIDDEN');
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT t.ok((SELECT count(*) FROM public.team_invites WHERE status='pending') = 1, 'target sees invite');
SELECT t.expect_error(format($$SELECT public.accept_team_invite(%L,0::smallint)$$, :'inv_b'), 'TEAM_CONSENT_REQUIRED');
SELECT public.accept_team_invite(:'inv_b', 1::smallint);
SELECT t.ok(public.my_active_team() = :'team'::uuid, 'B joined');
SELECT t.ok((SELECT roster_type FROM public.team_members WHERE user_id = auth.uid() AND left_at IS NULL) = 'starter', 'B is starter');
SELECT t.expect_error(format($$SELECT public.accept_team_invite(%L,1::smallint)$$, :'inv_b'), 'TEAM_INVITE_NOT_PENDING');
-- link invite: token hash; C accepts via token; reuse refused
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.create_team_invite_token(:'team','link', repeat('a',64), NULL, 'player');
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT public.accept_team_invite_token(repeat('a',64), 1::smallint);
SELECT t.ok(public.my_active_team() = :'team'::uuid, 'C joined by link');
SELECT t.act('00000000-0000-0000-0000-00000000000d');
SELECT t.expect_error($$SELECT public.accept_team_invite_token(repeat('a',64), 1::smallint)$$, 'TEAM_INVITE_NOT_PENDING');
SELECT t.expect_error($$SELECT public.accept_team_invite_token(repeat('f',64), 1::smallint)$$, 'TEAM_INVITE_INVALID');
-- expired token
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.create_team_invite_token(:'team','email', repeat('b',64), repeat('c',64), 'coach') AS inv_e \gset
RESET ROLE; UPDATE public.team_invites SET expires_at = now() - interval '1 minute' WHERE id = :'inv_e'; SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000d');
SELECT t.expect_error($$SELECT public.accept_team_invite_token(repeat('b',64), 1::smallint)$$, 'TEAM_INVITE_EXPIRED');
-- dedicated coach via new email invite; then second coach refused
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.create_team_invite_token(:'team','email', repeat('d',64), repeat('e',64), 'coach');
SELECT t.act('00000000-0000-0000-0000-00000000000d');
SELECT public.accept_team_invite_token(repeat('d',64), 1::smallint);
SELECT t.ok((SELECT admin_role FROM public.team_members WHERE user_id = auth.uid() AND left_at IS NULL) = 'coach', 'D is dedicated coach');
-- revoke: player B (no invite permission) cannot revoke; owner can
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.create_team_invite_token(:'team','link', repeat('9',64), NULL, 'player') AS inv_r \gset
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT t.expect_error(format($$SELECT public.revoke_team_invite(%L)$$, :'inv_r'), 'TEAM_FORBIDDEN');
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.revoke_team_invite(:'inv_r');
-- daily limit: 10 per 24h (already created 5) -> 5 more ok, 11th refused
SELECT public.create_team_invite_token(:'team','link', lpad(g::text,64,'1'), NULL, 'player') FROM generate_series(1,5) g;
SELECT t.expect_error(format($$SELECT public.create_team_invite_token(%L,'link',repeat('7',64),NULL,'player')$$, :'team'), 'TEAM_INVITE_LIMIT');
-- preview function not callable by clients
SELECT t.expect_error($$SELECT * FROM public.team_invite_preview(repeat('a',64))$$, 'permission denied');
RESET ROLE;
SELECT t.ok((SELECT team_name FROM public.team_invite_preview(repeat('a',64))) = 'Game Pro Academy', 'preview for server');
SET ROLE anon;
SELECT t.expect_error($$SELECT count(*) FROM public.team_invites$$, 'permission denied');
RESET ROLE;
SELECT 'T2 SCENARIOS PASSED' AS result;
