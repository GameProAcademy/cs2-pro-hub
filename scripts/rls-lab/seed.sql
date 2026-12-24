-- Synthetic matches for the disposable Supabase of the RLS rehearsal. Run as supabase_admin (local only).
-- Every match carries its number in its id, in the player keys and in the nicknames, so any leak shows up.
BEGIN;
SET LOCAL session_replication_role = replica;   -- no triggers: nothing is queued, mailed or audited
CREATE SCHEMA lab;
CREATE TABLE lab.persona(name text PRIMARY KEY, uid uuid UNIQUE);
INSERT INTO lab.persona VALUES :personas;
CREATE FUNCTION lab.mid(int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('10000000-0000-4000-8000-0000000' || lpad($1::text,5,'0'))::uuid $$;
CREATE FUNCTION lab.pk(int, int) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT '9000' || lpad($1::text,3,'0') || lpad($2::text,2,'0') $$;
CREATE FUNCTION lab.pp(text) RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT p.id FROM public.player_profiles p JOIN lab.persona x ON x.uid = p.user_id WHERE x.name = $1 $$;

INSERT INTO public.profiles(id) SELECT uid FROM lab.persona ON CONFLICT DO NOTHING;
UPDATE public.profiles SET created_at = '2026-10-01', display_name = 'Lab', nickname = 'lab' WHERE id IN (SELECT uid FROM lab.persona);  -- before the onboarding gate
UPDATE public.profiles SET status = 'inactive' WHERE id IN (SELECT uid FROM lab.persona WHERE name LIKE 'inactive%');
INSERT INTO public.account_lifecycle(user_id, deactivation_reason) SELECT uid, CASE name WHEN 'inactive_inactivity' THEN 'inactivity' ELSE 'admin' END FROM lab.persona WHERE name LIKE 'inactive%'
  ON CONFLICT (user_id) DO UPDATE SET deactivation_reason = EXCLUDED.deactivation_reason;
INSERT INTO public.user_roles(user_id, role) SELECT uid, (CASE name WHEN 'staff' THEN 'admin' WHEN 'staff_master' THEN 'admin_master' ELSE 'player' END)::public.app_role FROM lab.persona ON CONFLICT DO NOTHING;
INSERT INTO public.player_profiles(user_id, public_id) SELECT uid, 'LAB' || lpad((row_number() OVER (ORDER BY name))::text,3,'0') FROM lab.persona ON CONFLICT (user_id) DO NOTHING;
UPDATE public.player_profiles SET nickname = 'jogador_lab' WHERE user_id IN (SELECT uid FROM lab.persona);
INSERT INTO public.account_second_factor(user_id) SELECT uid FROM lab.persona WHERE name = 'mfa_email';

CREATE TABLE lab.m(i int PRIMARY KEY, id uuid, owner text, big boolean);
INSERT INTO lab.m SELECT i, lab.mid(i), CASE WHEN i <= 3 THEN 'owner_a' WHEN i <= 5 THEN 'owner_b' WHEN i = 6 THEN 'inactive_inactivity' WHEN i = 7 THEN 'inactive_other'
  WHEN i = 8 THEN 'mfa_email' WHEN i = 9 THEN 'mfa_totp' WHEN i = 10 THEN NULL WHEN i = 11 THEN 'revoked' ELSE 'owner_big' END, i >= 12 FROM generate_series(1,25) i;
INSERT INTO public.matches(id, player_id, map, match_date, played_at, created_at, result, score_player, score_opponent, rounds, data_source, finished, terminal)
  SELECT id, lab.pp(owner), (ARRAY['de_mirage','de_inferno','de_nuke'])[1+i%3], '2026-11-01'::timestamptz + i*interval '1 day', '2026-11-01'::timestamptz + i*interval '1 day', '2026-11-01'::timestamptz + i*interval '1 day',
    'win', 13, 8, 21, 'demo', true, true FROM lab.m;
INSERT INTO public.match_participants(match_id, participant_key, internal_player_id, source, nickname_snapshot, team, is_target_player)
  SELECT id, lab.pk(i,k), CASE WHEN k = 1 THEN lab.pp(owner) WHEN k = 2 AND i IN (1,4) THEN lab.pp('shared') END, 'demo',
    'mk' || lpad(i::text,3,'0') || 'p' || lpad(k::text,2,'0'), CASE WHEN k <= 5 THEN 'team_a' ELSE 'team_b' END, k = 1 FROM lab.m, generate_series(1,10) k;

-- one finished upload per own match, plus one whose content resolved to somebody else's match (D19)
CREATE TABLE lab.j AS SELECT gen_random_uuid() up, uid, name, i, id FROM (
  SELECT p.uid, p.name, m.i, m.id FROM lab.m JOIN lab.persona p ON p.name = m.owner UNION ALL SELECT uid, name, 2, lab.mid(2) FROM lab.persona WHERE name = 'shared_job') z;
INSERT INTO public.uploads(id, user_id, type, file_name, status, created_at) SELECT up, uid, 'demo', 'lab-' || i || '.dem', 'processed', '2026-11-20' FROM lab.j;
INSERT INTO public.demo_jobs(upload_id, user_id, player_id, status, match_id, attachment_state, attachment_method, attachment_confirmation_status, queued_at, finished_at)
  SELECT up, uid, lab.pp(name), 'processed', id, 'attached', 'self_declared_player', 'user_confirmed', '2026-11-20', '2026-11-20' FROM lab.j;
CREATE TABLE lab.own AS SELECT i, id, owner name FROM lab.m WHERE owner IS NOT NULL UNION ALL SELECT 1, lab.mid(1), 'shared' UNION ALL SELECT 4, lab.mid(4), 'shared' UNION ALL SELECT 2, lab.mid(2), 'shared_job';
INSERT INTO public.match_metrics(match_id, player_id, kills, deaths, assists, adr, kast, hs_percent, rating, rounds_played, first_kills, first_deaths, created_at)
  SELECT id, lab.pp(name), 15 + i % 7, 12, 4, 80 + i, 70, 40, 1.1, 21, 2, 2, '2026-11-20' FROM lab.own;
INSERT INTO public.match_features(match_id, player_id, sample_rounds, features) SELECT id, lab.pp(name), 21, '{}' FROM lab.own;

INSERT INTO public.match_rounds(match_id, round_number, winner_side, winning_side, win_reason) SELECT id, r, s, s, 'elimination' FROM lab.m, generate_series(1,21) r, LATERAL (SELECT CASE WHEN r % 3 = 0 THEN 'CT' ELSE 'T' END s) z;
INSERT INTO public.round_players(match_id, round_number, participant_key, internal_player_id, side, survived, kills, deaths, assists, damage, equipment_value)
  SELECT m.id, r, lab.pk(m.i,k), NULL, CASE WHEN (k <= 5) = (r <= 12) THEN 'CT' ELSE 'T' END, (r+k) % 2 = 0, (r+k) % 3, ((r+k) % 2), 0, 60, 3500 FROM lab.m, generate_series(1,21) r, generate_series(1,10) k;
-- volumes per match: production average for the matches of owner_big, about a tenth for the others
INSERT INTO public.round_events(match_id, round_number, tick, event_type, actor_steam_id, weapon, data)
  SELECT m.id, 1 + n*21/v, n*40, 'weapon_fire', lab.pk(m.i, 1 + n%10), (ARRAY['weapon_ak47','weapon_m4a1_silencer','weapon_awp','weapon_deagle'])[1 + (n/10)%4], '{}' FROM lab.m, LATERAL (SELECT CASE WHEN big THEN 3198 ELSE 320 END v) x, LATERAL generate_series(0, v-1) n;
INSERT INTO public.round_events(match_id, round_number, tick, event_type, actor_steam_id, victim_steam_id, weapon, damage, data)
  SELECT m.id, 1 + s*21/v, s*40, 'damage', lab.pk(m.i, 1 + s%10), lab.pk(m.i, 1 + (s + 1 + n%9)%10), (ARRAY['ak47','m4a1','awp','deagle'])[1 + (s/10)%4], 10 + n%80, jsonb_build_object('hitgroup',(ARRAY['head','chest','stomach'])[1+n%3])
  FROM lab.m, LATERAL (SELECT CASE WHEN big THEN 3198 ELSE 320 END v) x, LATERAL generate_series(0, CASE WHEN big THEN 570 ELSE 59 END) n, LATERAL (SELECT (n*53)%v s) y;
INSERT INTO public.round_events(match_id, round_number, tick, time_seconds, event_type, actor_steam_id, victim_steam_id, weapon, headshot, distance, data)
  SELECT m.id, 1 + n*21/v, 1 + n*800, n, 'kill', lab.pk(m.i, 1 + n%10), lab.pk(m.i, 1 + (n + 1 + n%8)%10), 'ak47', n%2 = 0, 10 + n%20, '{"hitgroup":"head","wallbang":false,"noscope":false,"thru_smoke":false,"attacker_in_air":false}'
  FROM lab.m, LATERAL (SELECT CASE WHEN big THEN 148 ELSE 60 END v) x, LATERAL generate_series(0, v-1) n;
REVOKE ALL ON SCHEMA lab FROM PUBLIC;
COMMIT;
ANALYZE;
SELECT count(*) AS round_events FROM public.round_events;
