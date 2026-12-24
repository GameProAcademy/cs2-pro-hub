-- Synthetic people and matches on a DISPOSABLE database, and what RLS shows to each of them. psql variable: phase.
-- Prints one line per user and table (number of rows and digest); live.sh compares the output before and after.
\set QUIET on
\pset tuples_only on
\pset format unaligned
SELECT :'phase' = 'before' AS first \gset
\if :first
BEGIN;
SET LOCAL session_replication_role = replica; -- seed only: no triggers and no foreign keys to auth.users
CREATE SCHEMA recon;
CREATE TABLE recon.u AS SELECT i, md5('recon-u' || i)::uuid uid, md5('recon-p' || i)::uuid pid FROM generate_series(1, 16) i;
SELECT setseed(0.42) AS seed \gset
INSERT INTO public.profiles(id) SELECT uid FROM recon.u;
INSERT INTO public.user_roles(user_id, role) SELECT uid, 'admin' FROM recon.u WHERE i = 15; -- staff
INSERT INTO public.player_profiles(id, user_id, public_id) SELECT pid, uid, 'RC' || lpad(i::text, 4, '0') FROM recon.u WHERE i <> 14; -- 14 has no player
CREATE TABLE recon.m AS SELECT i, md5('recon-m' || i)::uuid id, CASE WHEN random() < 0.85 THEN 1 + floor(random() * 13)::int END owner FROM generate_series(1, 60) i;
INSERT INTO public.matches(id, player_id) SELECT m.id, u.pid FROM recon.m LEFT JOIN recon.u ON u.i = m.owner;
INSERT INTO public.match_participants(match_id, participant_key, internal_player_id, source)
  SELECT m.id, 'k' || k, (SELECT pid FROM recon.u WHERE i = r), 'demo' FROM recon.m, generate_series(1, 6) k, LATERAL (SELECT CASE WHEN random() < 0.25 THEN 1 + floor(random() * 13 + k * 0)::int END r) x;
INSERT INTO public.match_rounds(match_id, round_number) SELECT id, r FROM recon.m, generate_series(1, 3) r;
INSERT INTO public.round_players(match_id, round_number, participant_key) SELECT id, r, 'k' || k FROM recon.m, generate_series(1, 3) r, generate_series(1, 6) k;
INSERT INTO public.round_events(match_id, round_number, tick, event_type) SELECT id, r, r * 100, 'kill' FROM recon.m, generate_series(1, 3) r;
INSERT INTO public.demo_jobs(upload_id, user_id, status, match_id) SELECT gen_random_uuid(), uid, 'processed', m.id FROM recon.u, LATERAL (SELECT id FROM recon.m ORDER BY md5(u.i || '/' || id::text) LIMIT 2) m WHERE u.i <> 15;
COMMIT;
\endif

-- The access check needs a sign-in; only here it is replaced, inside a transaction that is undone. User 16 is a blocked account.
BEGIN;
CREATE TEMP TABLE seen(uid uuid, i int, t text, match_id uuid, n bigint) ON COMMIT DROP;
GRANT ALL ON seen TO authenticated;
CREATE OR REPLACE FUNCTION public.caller_account_access() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS
  $f$ SELECT CASE WHEN auth.uid() = md5('recon-u16')::uuid THEN 'none' ELSE 'full' END $f$;
DO $see$
DECLARE u record; t text;
BEGIN
  FOR u IN SELECT * FROM recon.u LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u.uid, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', u.uid::text, true);
    SET LOCAL ROLE authenticated;
    FOREACH t IN ARRAY ARRAY['round_events', 'match_rounds', 'round_players', 'match_participants'] LOOP
      EXECUTE format('INSERT INTO pg_temp.seen SELECT %L, %s, %L, match_id, count(*) FROM public.%I GROUP BY match_id', u.uid, u.i, t, t);
    END LOOP;
    RESET ROLE;
  END LOOP;
END
$see$;
CREATE TEMP TABLE rule ON COMMIT DROP AS SELECT u.i, m.id, false AS one, false AS many FROM recon.u u, recon.m m;
DO $rule$
DECLARE u record;
BEGIN
  FOR u IN SELECT * FROM recon.u LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u.uid, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', u.uid::text, true);
    UPDATE rule SET one = public.owns_canonical_match(id) WHERE i = u.i;
    IF to_regprocedure('private.caller_canonical_match_ids()') IS NOT NULL THEN
      EXECUTE 'UPDATE rule SET many = id IN (SELECT private.caller_canonical_match_ids()) WHERE i = $1' USING u.i;
    ELSE UPDATE rule SET many = one WHERE i = u.i; END IF;
  END LOOP;
END
$rule$;
SELECT 'user', u.i, x.t, coalesce(sum(s.n), 0), count(s.match_id), md5(coalesce(string_agg(s.match_id::text || s.n, ',' ORDER BY s.match_id), ''))
  FROM recon.u u CROSS JOIN unnest(ARRAY['round_events', 'match_rounds', 'round_players', 'match_participants']) x(t) LEFT JOIN seen s ON s.i = u.i AND s.t = x.t GROUP BY u.i, x.t ORDER BY u.i, x.t;
SELECT 'total', (SELECT count(*) FROM recon.u) || ' users,', (SELECT count(*) FROM recon.m) || ' matches,', sum(n) || ' rows seen' FROM seen;
SELECT 'foreign', count(*) FROM seen s JOIN rule r ON r.i = s.i AND r.id = s.match_id WHERE NOT r.one AND NOT (s.i = 15 AND s.t IN ('round_events', 'match_rounds'));
SELECT 'missing', count(*) FROM rule r CROSS JOIN unnest(ARRAY['round_events', 'match_rounds', 'round_players', 'match_participants']) x(t) WHERE r.one AND r.i <> 16 AND NOT EXISTS (SELECT 1 FROM seen s WHERE s.i = r.i AND s.t = x.t AND s.match_id = r.id);
SELECT 'staff', count(*) FROM seen WHERE i = 15 AND t = 'round_events';
SELECT 'blocked', count(*) FROM seen WHERE i = 16;
SELECT 'rule', count(*), count(*) FILTER (WHERE one), count(*) FILTER (WHERE one IS DISTINCT FROM many) FROM rule;
ROLLBACK;
\if :first
\else
DROP SCHEMA recon CASCADE;
\endif
