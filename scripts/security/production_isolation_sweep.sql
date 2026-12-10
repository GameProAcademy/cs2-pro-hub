-- CS2 PRO Security Program — Phase 1: read-only isolation sweep for the OFFICIAL database.
-- Every block runs as a real role with request.jwt.claims set like PostgREST does, and ends with
-- RAISE EXCEPTION, so the transaction is always rolled back (nothing is written).
-- Usage: run each block separately (Lovable Cloud SQL / connector); read the RESULT line.

-- 1) Anonymous visitor: which public tables return rows? Expected: only the public catalog
--    (skills, skill_translations; lessons* when active lessons exist).
DO $t$
DECLARE r record; n bigint; out text := '';
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role','anon')::text, true);
  SET LOCAL ROLE anon;
  FOR r IN SELECT table_name FROM information_schema.tables
            WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1 LOOP
    BEGIN
      EXECUTE format('SELECT count(*) FROM public.%I', r.table_name) INTO n;
      IF n > 0 THEN out := out || r.table_name || '=' || n || ' '; END IF;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
  RAISE EXCEPTION 'RESULT anon-visible: %', out;
END $t$;

-- 2) Signed-in player (live session): rows of OTHER players visible through player_id.
--    Expected: only shared-by-design rows (a canonical match the caller played in; teammates).
--    Replace :uid with a test account that has a live session.
DO $t$
DECLARE r record; n bigint; out text := ''; a uuid := ':uid'; s uuid; pids uuid[];
BEGIN
  SELECT array_agg(id) INTO pids FROM public.player_profiles WHERE user_id = a;
  SELECT id INTO s FROM auth.sessions WHERE user_id = a ORDER BY updated_at DESC NULLS LAST LIMIT 1;
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated', 'aal', 'aal1', 'session_id', s)::text, true);
  SET LOCAL ROLE authenticated;
  FOR r IN SELECT c.table_name FROM information_schema.columns c
             JOIN information_schema.tables t ON t.table_schema = c.table_schema
              AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
            WHERE c.table_schema = 'public' AND c.column_name = 'player_id' AND c.data_type = 'uuid'
            ORDER BY 1 LOOP
    BEGIN
      EXECUTE format('SELECT count(*) FROM public.%I WHERE NOT (player_id = ANY($1))', r.table_name)
        INTO n USING pids;
      IF n > 0 THEN out := out || r.table_name || '=' || n || ' '; END IF;
    EXCEPTION WHEN insufficient_privilege THEN out := out || r.table_name || ':denied '; END;
  END LOOP;
  RAISE EXCEPTION 'RESULT access=% | %', public.caller_account_access(), out;
END $t$;

-- 3) Forged / missing session: a valid user id with a session id that does not exist, and no
--    session id at all. Expected: access=none and zero rows everywhere.
DO $t$
DECLARE a uuid := ':uid'; x text;
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated', 'session_id', gen_random_uuid())::text, true);
  SET LOCAL ROLE authenticated;
  x := 'forged access=' || public.caller_account_access()
    || ' matches=' || (SELECT count(*) FROM public.matches)
    || ' profiles=' || (SELECT count(*) FROM public.profiles);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text, true);
  x := x || ' | no-session access=' || public.caller_account_access()
    || ' matches=' || (SELECT count(*) FROM public.matches);
  RAISE EXCEPTION 'RESULT %', x;
END $t$;
