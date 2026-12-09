-- VGL team public profile (2026-12-10): public by default for NEW teams only, existing explicit
-- choices kept, owner-only banner removal. Run after 30_t4_scenarios.sql (team "Veneno Esports",
-- private with a logo) and 20261210090000_team_public_profile_vgl.sql.
\set ON_ERROR_STOP on
SELECT id AS team FROM public.teams WHERE name = 'Veneno Esports' \gset
-- the existing explicit "private" choice survives the migration
SELECT t.ok((SELECT NOT is_public FROM public.teams WHERE id = :'team'), 'existing private team untouched');
SELECT t.ok((SELECT column_default = 'true' FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'teams' AND column_name = 'is_public'), 'default true');
-- the owner adds then removes a banner; the old path comes back for the server to delete
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.set_team_media(:'team', NULL, :'team' || '/banner-1796700000000.webp');
SELECT t.ok(public.clear_team_media(:'team', 'banner') = :'team' || '/banner-1796700000000.webp', 'returns old banner path');
SELECT t.ok(public.clear_team_media(:'team', 'banner') IS NULL, 'second removal is a no-op');
SELECT t.expect_error(format($$SELECT public.clear_team_media(%L, 'avatar')$$, :'team'), 'TEAM_BAD_MEDIA');
-- someone else (not the owner) cannot remove it
SELECT public.set_team_media(:'team', NULL, :'team' || '/banner-1796700000001.webp');
SELECT t.act('00000000-0000-0000-0000-00000000000d');
SELECT t.expect_error(format($$SELECT public.clear_team_media(%L, 'banner')$$, :'team'), 'TEAM_FORBIDDEN');
RESET ROLE;
SELECT t.ok((SELECT banner_path LIKE '%/banner-1796700000001.webp' AND logo_path IS NOT NULL
             FROM public.teams WHERE id = :'team'), 'banner kept after forbidden removal; logo untouched');
SET ROLE anon;
SELECT t.expect_error(format($$SELECT public.clear_team_media(%L, 'banner')$$, :'team'), 'permission denied');
RESET ROLE;
-- a NEW team created through the normal flow starts public
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT public.request_team_activation('Nova Squad','NOV','',NULL,NULL,'{}',NULL) AS req2 \gset
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT public.admin_decide_team_request(:'req2','approve',NULL);
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT (public.create_team_from_request(:'req2','Nova Squad','NOV','none','{}',1::smallint)).id AS team2 \gset
RESET ROLE;
SELECT t.ok((SELECT is_public FROM public.teams WHERE id = :'team2'), 'new team public by default');
SELECT 'VGL PUBLIC PROFILE SCENARIOS PASSED' AS result;
