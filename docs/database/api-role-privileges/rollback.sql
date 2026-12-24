-- Rollback of supabase/migrations/20261224200000_api_roles_least_privilege.sql: the rights read before it.
-- It REOPENS what the migration closed. Use it only if a legitimate feature breaks. Run whole, as postgres.
--
-- It goes ahead only from the exact state the migration leaves: the five tables with the known owner, columns and
-- RLS, the known rights of every role on them, and the known default rights. Anything else means that somebody
-- changed the database afterwards: it stops, says what is different and changes nothing. Then write a specific
-- change instead of forcing this file.
-- One block, one transaction: any failure, before or after the grants, undoes everything.
-- A table created after the migration keeps the rights it was given then.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '10s';

DO $rollback$
DECLARE
  every constant text := 'DELETE,INSERT,MAINTAIN,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE';
  gone constant text[] := ARRAY['MAINTAIN', 'REFERENCES', 'TRIGGER', 'TRUNCATE'];
  -- table, columns in alphabetical order, rights of anon and authenticated after the migration
  spec constant jsonb := $j$[
    {"t": "gamepro_entitlements", "anon": "SELECT", "authenticated": "SELECT",
     "cols": "billing jsonb, entitlements jsonb, subscription jsonb, updated_at timestamp with time zone, user_id uuid, version bigint"},
    {"t": "death_feedback", "anon": "", "authenticated": "DELETE,INSERT,SELECT,UPDATE",
     "cols": "created_at timestamp with time zone, death_tick integer, id uuid, match_id uuid, note text, round_event_id uuid, round_number integer, rule_id text, rules_version text, updated_at timestamp with time zone, user_id uuid, verdict text"},
    {"t": "match_trajectories", "anon": "", "authenticated": "SELECT",
     "cols": "created_at timestamp with time zone, encoding text, match_id uuid, parser_revision text, reason text, schema text, skipped jsonb, status text, step_ticks integer"},
    {"t": "round_trajectories", "anon": "", "authenticated": "SELECT",
     "cols": "created_at timestamp with time zone, dropped_players integer, end_tick integer, first_tick integer, match_id uuid, players jsonb, round_number integer, sample_count integer, step_ticks integer"},
    {"t": "player_goal_notes", "anon": "", "authenticated": "DELETE,INSERT,SELECT,UPDATE",
     "cols": "created_at timestamp with time zone, goal_code text, id uuid, note text, player_id uuid, title text, updated_at timestamp with time zone"}
  ]$j$;
  -- rights on the five tables as "table role: rights", and every other right of the database that a grant here could touch
  rights_sql constant text := $q$SELECT coalesce(jsonb_object_agg(k, v), '{}') FROM (
      SELECT c.relname || ' ' || coalesce(r.rolname, 'PUBLIC') k, string_agg(a.privilege_type || CASE WHEN a.is_grantable THEN ' WITH GRANT OPTION' ELSE '' END, ',' ORDER BY a.privilege_type) v
        FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a LEFT JOIN pg_roles r ON r.oid = a.grantee
       WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY ($1) GROUP BY 1) z$q$;
  rest_sql constant text := $q$SELECT md5(string_agg(x, E'\n' ORDER BY x COLLATE "C")) FROM (
      SELECT concat_ws('|', 'rel', c.oid::regclass, c.relowner, c.relrowsecurity, c.relforcerowsecurity, CASE WHEN c.relnamespace = 'public'::regnamespace AND c.relname = ANY ($1) THEN '' ELSE c.relacl::text END) x FROM pg_class c WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S') AND c.relpersistence <> 't'
      UNION ALL SELECT concat_ws('|', 'default', defaclrole, defaclnamespace, defaclobjtype, defaclacl) FROM pg_default_acl WHERE NOT (defaclrole = 'postgres'::regrole AND defaclnamespace = 'public'::regnamespace AND defaclobjtype = 'r')
      UNION ALL SELECT concat_ws('|', 'policy', polrelid, polname, polcmd, polpermissive, polroles, pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)) FROM pg_policy) z$q$;
  defaults_sql constant text := $q$SELECT coalesce(string_agg(k || ': ' || v, '; ' ORDER BY k), 'none') FROM (
      SELECT coalesce(r.rolname, 'PUBLIC') || CASE WHEN d.defaclnamespace = 0 THEN ' in every schema' ELSE '' END k, string_agg(a.privilege_type || CASE WHEN a.is_grantable THEN ' WITH GRANT OPTION' ELSE '' END, ',' ORDER BY a.privilege_type) v
        FROM pg_default_acl d, aclexplode(d.defaclacl) a LEFT JOIN pg_roles r ON r.oid = a.grantee
       WHERE d.defaclrole = 'postgres'::regrole AND d.defaclobjtype = 'r' AND d.defaclnamespace IN (0, 'public'::regnamespace) GROUP BY 1) z$q$;
  names text[]; s jsonb; c record; got jsonb; want jsonb := '{}'; open jsonb := '{}'; txt text; problems text[] := '{}'; rest text; k text; r text;
BEGIN
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION 'ROLLBACK_REFUSED: PostgreSQL 17 or later expected'; END IF;
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'ROLLBACK_REFUSED: run as postgres, not %', current_user; END IF;
  SELECT array_agg(x ->> 't') INTO names FROM jsonb_array_elements(spec) x;

  -- 1. the tables are the ones the migration changed
  FOR s IN SELECT * FROM jsonb_array_elements(spec) LOOP
    SELECT o.oid, o.relkind, o.relowner::regrole::text AS owner, o.relrowsecurity, o.relforcerowsecurity,
           (SELECT string_agg(attname || ' ' || format_type(atttypid, atttypmod), ', ' ORDER BY attname COLLATE "C") FROM pg_attribute WHERE attrelid = o.oid AND attnum > 0 AND NOT attisdropped) AS cols,
           (SELECT string_agg(attname, ', ') FROM pg_attribute WHERE attrelid = o.oid AND attacl IS NOT NULL AND NOT attisdropped) AS column_rights
      INTO c FROM pg_class o WHERE o.relnamespace = 'public'::regnamespace AND o.relname = s ->> 't';
    IF NOT FOUND THEN problems := problems || format('%s does not exist', s ->> 't'); CONTINUE; END IF;
    IF c.relkind <> 'r' THEN problems := problems || format('%s is not a table', s ->> 't'); END IF;
    IF c.owner <> 'postgres' THEN problems := problems || format('%s belongs to %s', s ->> 't', c.owner); END IF;
    IF NOT c.relrowsecurity OR c.relforcerowsecurity THEN problems := problems || format('%s: RLS is not as expected', s ->> 't'); END IF;
    IF c.cols IS DISTINCT FROM s ->> 'cols' THEN problems := problems || format('%s has other columns: %s', s ->> 't', c.cols); END IF;
    IF c.column_rights IS NOT NULL THEN problems := problems || format('%s has rights on single columns: %s', s ->> 't', c.column_rights); END IF;
    want := want || jsonb_build_object((s ->> 't') || ' postgres', every, (s ->> 't') || ' service_role', every);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF s ->> r <> '' THEN
        want := want || jsonb_build_object((s ->> 't') || ' ' || r, s ->> r);
        -- what this role had before the migration: the same rights plus the four
        SELECT string_agg(p, ',' ORDER BY p) INTO txt FROM unnest(string_to_array(s ->> r, ',') || gone) p;
        open := open || jsonb_build_object((s ->> 't') || ' ' || r, txt);
      END IF;
    END LOOP;
  END LOOP;

  -- 2. the rights are the ones the migration left, for every role and not only for the two of the API
  EXECUTE rights_sql INTO got USING names;
  FOR k IN SELECT DISTINCT x FROM (SELECT jsonb_object_keys(got) x UNION SELECT jsonb_object_keys(want)) z ORDER BY 1 LOOP
    IF got ->> k IS DISTINCT FROM want ->> k THEN problems := problems || format('%s has [%s], expected [%s]', k, coalesce(got ->> k, 'nothing'), coalesce(want ->> k, 'nothing')); END IF;
  END LOOP;

  -- 3. new tables of postgres in public still give nothing to the API roles, and everything to service_role
  EXECUTE defaults_sql INTO txt;
  IF txt <> format('postgres: %s; service_role: %s', every, every) THEN problems := problems || format('default rights on new tables are [%s]', txt); END IF;

  IF problems <> '{}' THEN
    RAISE EXCEPTION 'ROLLBACK_REFUSED: nothing was changed. The database is not as the migration left it: %', array_to_string(problems, ' | ');
  END IF;

  EXECUTE rest_sql INTO rest USING names;
  GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON public.gamepro_entitlements TO anon, authenticated;
  GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
    ON public.death_feedback, public.match_trajectories, public.round_trajectories, public.player_goal_notes TO authenticated;
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;

  -- 4. the result is exactly the state before the migration, and nothing else moved, not even by somebody else meanwhile
  EXECUTE rights_sql INTO got USING names;
  IF got IS DISTINCT FROM want || open THEN RAISE EXCEPTION 'ROLLBACK_UNDONE: unexpected rights after the grants: %', got; END IF;
  EXECUTE defaults_sql INTO txt;
  IF txt <> format('anon: %1$s; authenticated: %1$s; postgres: %1$s; service_role: %1$s', every) THEN RAISE EXCEPTION 'ROLLBACK_UNDONE: unexpected default rights: %', txt; END IF;
  EXECUTE rest_sql INTO txt USING names;
  IF txt IS DISTINCT FROM rest THEN RAISE EXCEPTION 'ROLLBACK_UNDONE: something else changed at the same time'; END IF;
END
$rollback$;
COMMIT;
