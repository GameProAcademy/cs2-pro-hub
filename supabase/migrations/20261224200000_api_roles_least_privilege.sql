-- Least privilege for the API roles (anon, authenticated) on tables of schema public.
--
-- The API needs SELECT, INSERT, UPDATE and DELETE, which RLS filters. TRUNCATE is not filtered by RLS, and
-- REFERENCES, TRIGGER and MAINTAIN are never used by an API role. They came from the default privileges of the
-- schema, which gave every right on each new table to both roles.
--   1. Five tables lose those four rights. SELECT, INSERT, UPDATE and DELETE stay exactly as they are.
--   2. Tables created from now on by postgres give nothing to anon or authenticated: a migration must GRANT what
--      the table needs, as the project already does. service_role and the owner keep their default rights.
-- No row, policy, function or sequence is touched. Rollback: docs/database/api-role-privileges/rollback.sql
-- Schema net (pg_net) is not changed: see docs/database/api-role-privileges/README.md.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '10s';

DO $priv$
DECLARE
  tabs constant regclass[] := ARRAY['public.gamepro_entitlements', 'public.death_feedback', 'public.match_trajectories',
    'public.round_trajectories', 'public.player_goal_notes']::regclass[];
  -- MAINTAIN exists since PostgreSQL 17
  rights constant text[] := ARRAY['TRUNCATE', 'REFERENCES', 'TRIGGER']
    || CASE WHEN current_setting('server_version_num')::int >= 170000 THEN ARRAY['MAINTAIN'] ELSE '{}'::text[] END;
  -- what must not change: owner, RLS and rights of every relation, rights on columns, every policy, every other default right
  keep constant text := $q$SELECT md5(string_agg(x, E'\n' ORDER BY x COLLATE "C")) FROM (
      SELECT concat_ws('|', 'rel', c.oid::regclass, c.relowner, c.relrowsecurity, c.relforcerowsecurity) x FROM pg_class c WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S') AND c.relpersistence <> 't'
      UNION ALL SELECT concat_ws('|', 'right', c.oid::regclass, a.grantor, a.grantee, a.privilege_type, a.is_grantable) FROM pg_class c, aclexplode(c.relacl) a
       WHERE c.relpersistence <> 't' AND NOT (c.oid = ANY ($1) AND a.grantee IN ('anon'::regrole, 'authenticated'::regrole) AND a.privilege_type = ANY ($2))
      UNION ALL SELECT concat_ws('|', 'column', attrelid::regclass, attname, attacl) FROM pg_attribute WHERE attacl IS NOT NULL
      UNION ALL SELECT concat_ws('|', 'policy', polrelid::regclass, polname, polcmd, polpermissive, polroles, pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)) FROM pg_policy
      UNION ALL SELECT concat_ws('|', 'default', d.defaclrole, d.defaclnamespace, d.defaclobjtype, a.grantee, a.privilege_type, a.is_grantable) FROM pg_default_acl d, aclexplode(d.defaclacl) a
       WHERE NOT (d.defaclrole = 'postgres'::regrole AND d.defaclnamespace = 'public'::regnamespace AND d.defaclobjtype = 'r' AND a.grantee IN ('anon'::regrole, 'authenticated'::regrole))) z$q$;
  before text; after text; t regclass; left_over text;
BEGIN
  EXECUTE keep INTO before USING tabs, rights;
  FOREACH t IN ARRAY tabs LOOP
    EXECUTE format('REVOKE %s ON TABLE %s FROM anon, authenticated', array_to_string(rights, ', '), t);
  END LOOP;
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;

  -- everything else in the database is what it was
  EXECUTE keep INTO after USING tabs, rights;
  IF before IS DISTINCT FROM after THEN RAISE EXCEPTION 'API_ROLE_PRIVILEGES: something else changed'; END IF;
  SELECT string_agg(concat_ws(' ', r, p, x), ', ') INTO left_over
    FROM unnest(tabs) x, unnest(ARRAY['anon', 'authenticated']) r, unnest(rights) p WHERE has_table_privilege(r, x::oid, p);
  IF left_over IS NOT NULL THEN RAISE EXCEPTION 'API_ROLE_PRIVILEGES: still granted: %', left_over; END IF;
  IF EXISTS (SELECT 1 FROM pg_default_acl d, aclexplode(d.defaclacl) a
              WHERE d.defaclrole = 'postgres'::regrole AND d.defaclobjtype = 'r' AND d.defaclnamespace IN (0, 'public'::regnamespace)
                AND a.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole)) THEN
    RAISE EXCEPTION 'API_ROLE_PRIVILEGES: new tables would still be open to the API roles';
  END IF;
END
$priv$;
COMMIT;
