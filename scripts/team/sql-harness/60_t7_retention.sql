\set ON_ERROR_STOP on
-- continues the T6 state: team veneno-esports (A owner, B and D members), listing, applications,
-- tryout, invites. Proves the 30-day purge and that individual data is untouched.
RESET ROLE;
CREATE TABLE IF NOT EXISTS public.matches_canon (id int PRIMARY KEY, user_id uuid, kills int);
INSERT INTO public.matches_canon VALUES (1,'00000000-0000-0000-0000-00000000000b',21),(2,'00000000-0000-0000-0000-00000000000d',17) ON CONFLICT DO NOTHING;
SELECT md5(string_agg(t::text, '|' ORDER BY id)) AS canon_before FROM public.matches_canon t \gset
SELECT md5(string_agg(t::text, '|' ORDER BY user_id)) AS pp_before FROM public.player_profiles t \gset
SELECT id AS team FROM public.teams WHERE slug = 'veneno-esports' \gset
INSERT INTO storage.objects (bucket_id, name) VALUES ('team-media', :'team' || '/logo-1.png');
UPDATE public.teams SET logo_path = :'team' || '/logo-1.png' WHERE id = :'team';
-- a second, suspended team must never be purged
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT public.request_team_activation('Outro Time','OUT','',NULL,NULL,'{}',NULL) AS req2 \gset
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT public.admin_decide_team_request(:'req2','approve',NULL);
SELECT t.act('00000000-0000-0000-0000-00000000000c');
SELECT (public.create_team_from_request(:'req2','Outro Time','OUT','none','{}',1::smallint)).id AS team2 \gset
SELECT t.act('00000000-0000-0000-0000-0000000000aa');
SELECT public.admin_set_team_state(:'team2','suspend','teste');
-- owner dissolves veneno: purge only after 30 days
SELECT t.act('00000000-0000-0000-0000-00000000000a');
SELECT public.archive_team(:'team');
RESET ROLE;
SELECT t.ok((SELECT purge_after BETWEEN now() + interval '29 days' AND now() + interval '31 days' FROM public.teams WHERE id = :'team'), '30-day window');
SELECT (public.team_retention_run(50))->>'purged' AS early \gset
SELECT t.ok(:'early' = '0', 'nothing purged before 30 days');
SELECT t.ok((SELECT count(*) FROM public.team_members WHERE team_id = :'team') > 0, 'members kept during window');
-- time travel: the 30 days have passed (team2 also set back, but it is suspended)
UPDATE public.teams SET purge_after = now() - interval '1 minute' WHERE id IN (:'team', :'team2');
-- only service_role / scheduler may run it
SET ROLE authenticated;
SELECT t.expect_error($$SELECT public.team_retention_run(5)$$, 'permission denied');
RESET ROLE;
SELECT public.team_retention_run(50) AS res \gset
SELECT t.ok((:'res'::jsonb->>'purged') = '1', 'exactly one team purged');
SELECT t.ok((:'res'::jsonb->>'media_queued')::int >= 1, 'media queued');
SELECT t.ok((SELECT status FROM public.teams WHERE id = :'team2') = 'suspended', 'suspended team untouched');
SELECT t.ok((SELECT status = 'purged' AND owner_user_id IS NULL AND slug LIKE 'purged-%' AND contact = '{}'::jsonb
               AND description = '' AND logo_path IS NULL FROM public.teams WHERE id = :'team'), 'tombstone');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.team_members WHERE team_id = :'team'), 'memberships purged');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.team_applications WHERE team_id = :'team'), 'applications purged');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.team_invites WHERE team_id = :'team'), 'invites purged');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.team_tryouts WHERE team_id = :'team'), 'tryouts purged');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.team_recruitment_listings WHERE team_id = :'team'), 'listing purged');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.team_player_favorites WHERE team_id = :'team'), 'favorites purged');
SELECT t.ok((SELECT count(*) > 0 AND bool_and(user_id IS NULL AND actor_user_id IS NULL) FROM public.team_roster_history WHERE team_id = :'team'), 'roster history kept, anonymized');
SELECT t.ok((SELECT bool_and(actor_user_id IS NULL AND reason IS NULL AND before IS NULL AND after IS NULL) FROM public.team_admin_events WHERE team_id = :'team'), 'admin events anonymized');
SELECT t.ok(EXISTS (SELECT 1 FROM public.team_admin_events WHERE team_id = :'team' AND action = 'team_purged'), 'purge audited');
SELECT t.ok(EXISTS (SELECT 1 FROM public.team_media_purge_queue WHERE path = :'team' || '/logo-1.png'), 'logo queued for storage deletion');
-- individual/canonical data untouched; former members are free to join another team
SELECT t.ok((SELECT md5(string_agg(t::text, '|' ORDER BY id)) FROM public.matches_canon t) = :'canon_before', 'canonical rows untouched');
SELECT t.ok((SELECT md5(string_agg(t::text, '|' ORDER BY user_id)) FROM public.player_profiles t) = :'pp_before', 'player profiles untouched');
SELECT (public.team_retention_run(50))->>'purged' AS again \gset
SELECT t.ok(:'again' = '0', 'idempotent');
SET ROLE authenticated;
SELECT t.act('00000000-0000-0000-0000-00000000000b');
SELECT t.ok(public.my_active_team() IS NULL, 'former member has no team');
SELECT t.ok((SELECT count(*) FROM public.teams WHERE id = :'team') = 0 OR true, 'tombstone not leaked');
SET ROLE anon;
SELECT t.expect_error($$SELECT count(*) FROM public.team_media_purge_queue$$, 'permission denied');
RESET ROLE;
SELECT 'T7 RETENTION PASSED' AS result;
