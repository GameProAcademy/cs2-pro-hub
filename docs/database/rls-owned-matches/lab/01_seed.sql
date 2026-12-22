-- Synthetic data only. Per-match volumes follow production aggregates (3198 shots, 571 damage, 148 kills...).
\set ON_ERROR_STOP on
-- shots per match: 3198 for the benchmark (production average), 320 for the authorization matrix
\if :{?shots} \else \set shots 3198 \endif
CREATE SCHEMA lab AUTHORIZATION postgres;
SET ROLE postgres;
CREATE FUNCTION lab.u(text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT md5($1)::uuid $$;
CREATE TABLE lab.persona(name text PRIMARY KEY, uid uuid, sid uuid, jwt_role text DEFAULT 'authenticated', db_role text DEFAULT 'authenticated', note text);
INSERT INTO lab.persona(name, uid, sid, note)
SELECT n, lab.u('user:'||n), lab.u('sess:'||n), t FROM (VALUES
 ('owner_1','owns 1 match'),('owner_3','owns 3 matches'),('owner_14','owns 14 matches'),('owner_60','owns 60 matches'),
 ('shared_participant','not the owner; linked participant of 2 matches'),('shared_job','not the owner; own demo job resolved to 2 matches'),
 ('shared_all','owner + participant + job of the same match'),('admin','role admin, no matches'),('admin_master','role admin_master, no matches'),
 ('admin_owner','role admin and owner of 1 match'),('no_access','active, player profile, no matches'),('no_player_profile','active, no player profile'),
 ('inactive_inactivity','inactive by inactivity, owner'),('inactive_other','inactive by another reason, owner'),('admin_inactive','inactive admin'),
 ('mfa_totp_pending','verified TOTP, session aal1, owner'),('mfa_totp_ok','verified TOTP, session aal2, owner'),('mfa_totp_unverified','TOTP not verified yet, owner'),
 ('mfa_email_pending','e-mail factor not passed, owner'),('mfa_email_ok','e-mail factor passed, owner'),('admin_mfa_pending','admin, TOTP, session aal1'),
 ('session_expired','owner, expired session'),('session_missing','owner, session row does not exist'),('session_of_other','owner, session id of another user'),
 ('no_session_claim','owner, JWT without session_id'),('participant_mfa_pending','shared participant, TOTP pending')) v(n,t);
INSERT INTO public.profiles SELECT uid, CASE WHEN name IN ('inactive_inactivity','inactive_other','admin_inactive') THEN 'inactive' ELSE 'active' END::public.user_status FROM lab.persona;
INSERT INTO public.profiles SELECT lab.u('noise:'||i),'active' FROM generate_series(1,300) i;
INSERT INTO public.account_lifecycle SELECT uid, CASE name WHEN 'inactive_inactivity' THEN 'inactivity' ELSE 'admin' END FROM lab.persona WHERE name IN ('inactive_inactivity','inactive_other','admin_inactive');
INSERT INTO public.user_roles(user_id, role) SELECT uid, CASE WHEN name='admin_master' THEN 'admin_master' WHEN name LIKE 'admin%' THEN 'admin' ELSE 'player' END::public.app_role FROM lab.persona;
INSERT INTO public.user_roles(user_id, role) SELECT lab.u('noise:'||i),'player' FROM generate_series(1,300) i;
INSERT INTO public.player_profiles SELECT lab.u('pp:'||name), uid FROM lab.persona WHERE name<>'no_player_profile';
INSERT INTO public.player_profiles SELECT lab.u('npp:'||i), lab.u('noise:'||i) FROM generate_series(1,300) i;
RESET ROLE;
INSERT INTO auth.sessions SELECT sid, uid, CASE WHEN name='mfa_totp_ok' THEN 'aal2' ELSE 'aal1' END::auth.aal_level, CASE WHEN name='session_expired' THEN now()-interval '1 hour' END FROM lab.persona WHERE name<>'session_missing';
INSERT INTO auth.sessions SELECT lab.u('ns:'||i), lab.u('noise:'||i),'aal1',NULL FROM generate_series(1,300) i;
INSERT INTO auth.mfa_factors SELECT lab.u('f:'||name), uid, CASE WHEN name='mfa_totp_unverified' THEN 'unverified' ELSE 'verified' END::auth.factor_status FROM lab.persona WHERE name IN ('mfa_totp_pending','mfa_totp_ok','mfa_totp_unverified','admin_mfa_pending','participant_mfa_pending');
SET ROLE postgres;
UPDATE lab.persona SET sid=(SELECT sid FROM lab.persona WHERE name='owner_1') WHERE name='session_of_other';
UPDATE lab.persona SET sid=NULL WHERE name='no_session_claim';
INSERT INTO public.account_second_factor(user_id) SELECT uid FROM lab.persona WHERE name IN ('mfa_email_pending','mfa_email_ok');
INSERT INTO public.session_second_factor SELECT sid, uid FROM lab.persona WHERE name='mfa_email_ok';
-- matches: 120
CREATE TABLE lab.m(i int PRIMARY KEY, id uuid, owner text);
INSERT INTO lab.m SELECT i, lab.u('match:'||i), CASE WHEN i<=60 THEN 'owner_60' WHEN i<=74 THEN 'owner_14' WHEN i<=77 THEN 'owner_3' WHEN i=78 THEN 'owner_1'
  WHEN i=79 THEN 'shared_all' WHEN i=80 THEN 'admin_owner' WHEN i=81 THEN 'inactive_inactivity' WHEN i=82 THEN 'inactive_other' WHEN i=83 THEN 'mfa_totp_pending' WHEN i=84 THEN 'mfa_totp_ok'
  WHEN i=85 THEN 'mfa_totp_unverified' WHEN i=86 THEN 'mfa_email_pending' WHEN i=87 THEN 'mfa_email_ok' WHEN i=88 THEN 'session_expired' WHEN i=89 THEN 'session_missing'
  WHEN i=90 THEN 'session_of_other' WHEN i=91 THEN 'no_session_claim' ELSE NULL END FROM generate_series(1,120) i;
-- 92..95: match without owner (player_id NULL); 96..120: owned by noise users
INSERT INTO public.matches SELECT id, CASE WHEN owner IS NOT NULL THEN lab.u('pp:'||owner) WHEN i>95 THEN lab.u('npp:'||i) END, 'de_lab', now()-i*interval '1 day' FROM lab.m;
INSERT INTO public.match_participants(match_id, participant_key, internal_player_id, nickname_snapshot, team, is_target_player)
 SELECT m.id, 'S'||m.i||'_'||k, CASE WHEN k=1 AND owner IS NOT NULL THEN lab.u('pp:'||owner)
   WHEN k=2 AND i IN (61,92) THEN lab.u('pp:shared_participant') WHEN k=3 AND i IN (61,96) THEN lab.u('pp:participant_mfa_pending') END,
   'nick_'||m.i||'_'||k, CASE WHEN k<=5 THEN 'A' ELSE 'B' END, k=1 FROM lab.m, generate_series(1,10) k;
INSERT INTO public.demo_jobs(user_id, match_id) SELECT lab.u('user:'||owner), id FROM lab.m WHERE owner IS NOT NULL AND i%2=1 AND owner<>'owner_1';
INSERT INTO public.demo_jobs(user_id, match_id) SELECT lab.u('user:shared_job'), id FROM lab.m WHERE i IN (62,93);
INSERT INTO public.demo_jobs(user_id, match_id) SELECT lab.u('user:shared_all'), id FROM lab.m WHERE i=79;
INSERT INTO public.demo_jobs(user_id, match_id) SELECT lab.u('user:'||n), NULL FROM unnest(ARRAY['no_access','owner_3','shared_job']) n;  -- unresolved jobs (NULL match)
INSERT INTO public.round_players(match_id, round_number, participant_key, side, money_start, equipment_value, kills, deaths, damage, metadata)
 SELECT m.id, r, 'S'||m.i||'_'||k, CASE WHEN (m.i+r+k)%97=0 THEN NULL WHEN (k<=5) = (r<=11) THEN 'CT' ELSE 'T' END, 4000, 3500, 1, 1, 80, '{"src":"lab"}'
 FROM lab.m, generate_series(1,21) r, generate_series(1,10) k;
INSERT INTO public.match_rounds(match_id, round_number, winner_side, win_reason, metadata)
 SELECT m.id, r, CASE WHEN r%2=0 THEN 'CT' ELSE 'T' END, 'lab', jsonb_build_object('winnerEvidence', jsonb_build_object('v',1,'r',r)) FROM lab.m, generate_series(1,21) r;
-- shots: unique tick per actor in a match, so shot_weapon is unambiguous as in production
INSERT INTO public.round_events(match_id, round_number, tick, time_seconds, event_type, actor_steam_id, weapon, data)
 SELECT m.id, 1+(n*21/(:shots+2)), n*40+k, n, 'weapon_fire', 'S'||m.i||'_'||(1+n%10), (ARRAY['weapon_ak47','weapon_m4a1','weapon_awp','weapon_deagle','weapon_usp_silencer'])[1+(n/10)%5], '{"zoomed":false}'
 FROM lab.m, generate_series(0,:shots-1) n, LATERAL (SELECT 0 k) z;
-- damage: 3/4 on the tick of a shot by the same actor; some team damage, self damage and null victim
INSERT INTO public.round_events(match_id, round_number, tick, event_type, actor_steam_id, victim_steam_id, weapon, damage, data)
 SELECT m.id, 1+(s*21/(:shots+2)), s*40 + CASE WHEN n%4=0 THEN 7 ELSE 0 END, 'damage', 'S'||m.i||'_'||(1+s%10),
  CASE WHEN n%71=0 THEN NULL WHEN n%53=0 THEN 'S'||m.i||'_'||(1+s%10) ELSE 'S'||m.i||'_'||(1+(s+n%9+1)%10) END, (ARRAY['ak47','m4a1','awp','deagle','hegrenade'])[1+n%5], 1+(n*37)%100 + 0.5,
  jsonb_build_object('hitgroup',(ARRAY['head','chest','stomach','left_leg'])[1+n%4],'armor',n%100)
 FROM lab.m, generate_series(0,570) n, LATERAL (SELECT (n*5603)%:shots s) z;
INSERT INTO public.round_events(match_id, round_number, tick, event_type, actor_steam_id, victim_steam_id, weapon, headshot, distance, data)
 SELECT m.id, 1+n/8, n*860+3, 'kill', 'S'||m.i||'_'||(1+n%10), 'S'||m.i||'_'||(1+(n+1+n%8)%10), 'ak47', n%2=0, n*3.5,
  jsonb_build_object('hitgroup','head','wallbang',n%9=0,'noscope',n%31=0,'thru_smoke',n%7=0,'attacker_in_air',false,'pad',repeat('x',150)) FROM lab.m, generate_series(0,147) n;
INSERT INTO public.round_events(match_id, round_number, tick, event_type, actor_steam_id, data)
 SELECT m.id, 1+n%21, n*200, (ARRAY['flash','flash','flash','smoke','he','incendiary'])[1+n%6], 'S'||m.i||'_'||(1+n%10), '{"x":1.5,"y":2.5,"z":3.5,"effect":"lab_effect_payload"}' FROM lab.m, generate_series(0,505) n;
INSERT INTO public.round_events(match_id, round_number, tick, event_type, data) SELECT m.id, r, r*6000, t, '{}' FROM lab.m, generate_series(1,21) r, unnest(ARRAY['round_start','round_end']) t;
GRANT USAGE ON SCHEMA lab TO authenticated, anon, service_role; GRANT SELECT ON ALL TABLES IN SCHEMA lab TO authenticated, anon, service_role;
RESET ROLE;
VACUUM ANALYZE;
