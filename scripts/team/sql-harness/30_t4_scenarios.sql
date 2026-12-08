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
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.request_team_activation('Veneno Esports','VNN','',NULL,NULL,'{}',NULL) AS req \gset
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT public.admin_decide_team_request(:'req','approve',NULL);
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT (public.create_team_from_request(:'req','Veneno Esports','VNN','none','{}',1::smallint)).id AS team \gset
SELECT public.set_team_publication(:'team', true);
SELECT public.set_team_media(:'team', :'team' || '/logo-1796700000000.png', NULL);
SELECT t.expect_error(format($$SELECT public.set_team_media(%L, '../x/logo-1.png', NULL)$$, :'team'), 'TEAM_BAD_MEDIA');
SELECT t.expect_error(format($$SELECT public.set_team_media(%L, %L, NULL)$$, :'team', '00000000-0000-0000-0000-000000000000/logo-1796700000000.png'), 'TEAM_BAD_MEDIA');
SELECT t.act('00000000-0000-0000-0000-00000000000d');
SELECT t.expect_error(format($$SELECT public.set_team_publication(%L, false)$$, :'team'), 'TEAM_FORBIDDEN');
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT public.admin_set_team_state(:'team','block_publish','x');
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT t.expect_error(format($$SELECT public.set_team_publication(%L, true)$$, :'team'), 'TEAM_PUBLISH_BLOCKED');
SELECT public.set_team_publication(:'team', false);
RESET ROLE;
SELECT t.ok((SELECT NOT is_public AND logo_path LIKE '%/logo-1796700000000.png' FROM public.teams WHERE id = :'team'), 'publication and media');
SET ROLE anon;
SELECT t.expect_error(format($$SELECT public.set_team_publication(%L, true)$$, :'team'), 'permission denied');
RESET ROLE;
SELECT 'T4 SCENARIOS PASSED' AS result;
