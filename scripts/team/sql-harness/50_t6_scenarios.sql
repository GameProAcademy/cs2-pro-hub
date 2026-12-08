\set ON_ERROR_STOP on
-- continues the T5 state: team of A (B starter); C private profile; D becomes a public LFT player
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT id AS team FROM public.teams WHERE slug = 'veneno-esports' \gset
RESET ROLE;
UPDATE public.player_profiles SET public_profile = true WHERE user_id = '00000000-0000-0000-0000-00000000000d';
SELECT public_id AS dpid FROM public.player_profiles WHERE user_id = '00000000-0000-0000-0000-00000000000d' \gset
SELECT public_id AS cpid FROM public.player_profiles WHERE user_id = '00000000-0000-0000-0000-00000000000c' \gset
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000d');
SELECT public.upsert_my_lft_profile('{"status":"looking","primary_role":"entry"}');
-- owner favorites D (idempotent), cannot favorite C (private / not LFT) or unknown ids
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.toggle_team_favorite(:'team', :'dpid', true, 'bom entry');
SELECT public.toggle_team_favorite(:'team', lower(:'dpid'), true, 'bom entry 2');
SELECT t.ok((SELECT count(*) FROM public.team_player_favorites WHERE team_id = :'team') = 1, 'favorite idempotent');
SELECT t.expect_error(format($$SELECT public.toggle_team_favorite(%L,%L,true,'')$$, :'team', :'cpid'), 'TEAM_PLAYER_NOT_FOUND');
SELECT t.expect_error(format($$SELECT public.toggle_team_favorite(%L,'ZZZZZZ',true,'')$$, :'team'), 'TEAM_PLAYER_NOT_FOUND');
-- B (member, no delegated permission) cannot scout; D cannot see the team's shortlist
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT t.expect_error(format($$SELECT public.toggle_team_favorite(%L,%L,true,'')$$, :'team', :'dpid'), 'TEAM_FORBIDDEN');
SELECT t.ok((SELECT count(*) FROM public.team_player_favorites) = 0, 'member without permission sees no shortlist');
SELECT t.act('00000000-0000-0000-0000-00000000000d');
SELECT t.ok((SELECT count(*) FROM public.team_player_favorites) = 0, 'player never sees being favorited');
SELECT t.ok((SELECT count(*) FROM public.team_tryouts) = 0, 'player cannot read tryout notes table');
-- tryouts: date window, permission, status update
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT t.expect_error(format($$SELECT public.schedule_team_tryout(%L,%L,now()+interval '90 days',NULL,'')$$, :'team', :'dpid'), 'TEAM_BAD_TRYOUT_DATE');
SELECT public.schedule_team_tryout(:'team', :'dpid', now() + interval '2 days', NULL, 'mirage 20h') AS tr \gset
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT t.expect_error(format($$SELECT public.update_team_tryout(%L,'done','x')$$, :'tr'), 'TEAM_FORBIDDEN');
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.update_team_tryout(:'tr', 'done', 'aprovado');
SELECT t.ok((SELECT status FROM public.team_tryouts WHERE id = :'tr') = 'done', 'tryout done');
SELECT t.expect_error(format($$SELECT public.update_team_tryout(%L,'won','x')$$, :'tr'), 'TEAM_BAD_ACTION');
-- unfavorite
SELECT public.toggle_team_favorite(:'team', :'dpid', false, NULL);
SELECT t.ok((SELECT count(*) FROM public.team_player_favorites WHERE team_id = :'team') = 0, 'unfavorited');
-- helper not callable directly; no table writes
SELECT t.expect_error(format($$SELECT public.team_scout_target(%L,%L)$$, :'team', :'dpid'), 'permission denied');
SELECT t.expect_error(format($$INSERT INTO public.team_player_favorites(team_id,user_id) VALUES (%L,'00000000-0000-0000-0000-00000000000d')$$, :'team'), 'permission denied');
RESET ROLE;
SET ROLE anon;
SELECT t.expect_error($$SELECT count(*) FROM public.team_tryouts$$, 'permission denied');
RESET ROLE;
SELECT 'T6 SCENARIOS PASSED' AS result;
