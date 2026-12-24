-- Dangerous rights of the API roles. Read only: one row per problem, no row means none. psql variable: contract (JSON).
WITH contract AS (SELECT :'contract'::jsonb c),
api(role, name) AS (VALUES (0::oid, 'PUBLIC'), ('anon'::regrole::oid, 'anon'), ('authenticated'::regrole::oid, 'authenticated')),
rel AS (
  SELECT c.oid, n.nspname s, c.relname::text t, api.name AS who, a.privilege_type p
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(c.relacl) a JOIN api ON api.role = a.grantee
   WHERE n.nspname IN ('public', 'private') AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
  UNION  -- rights on single columns
  SELECT c.oid, n.nspname, c.relname::text, api.name, x.privilege_type
    FROM pg_attribute t JOIN pg_class c ON c.oid = t.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(t.attacl) x JOIN api ON api.role = x.grantee
   WHERE n.nspname IN ('public', 'private')),
bad AS (SELECT * FROM rel WHERE p IN ('TRUNCATE', 'REFERENCES', 'TRIGGER')),
fn AS (
  SELECT p.oid::regprocedure::text f, p.proname::text AS name, regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '/\*.*?\*/', '', 'g') src, l.lanname
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_language l ON l.oid = p.prolang, contract
   WHERE contract.c -> 'exposed_schemas' ? n.nspname AND p.prorettype NOT IN ('trigger'::regtype, 'event_trigger'::regtype)
     AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE')))
SELECT 'table right' AS rule, s || '.' || t AS object, who || ': ' || string_agg(p, ', ' ORDER BY p) AS detail
  FROM bad, contract WHERE NOT (s = 'public' AND contract.c -> 'table_exceptions' ? t) GROUP BY s, t, who
UNION ALL
SELECT 'exception no longer needed', k, 'remove it from contract.json' FROM contract, jsonb_object_keys(c -> 'table_exceptions') k
 WHERE to_regclass('public.' || k) IS NOT NULL AND :'exceptions' = 'exact' AND NOT EXISTS (SELECT 1 FROM bad WHERE s = 'public' AND t = k)
UNION ALL
SELECT 'MAINTAIN on another table', s || '.' || t, who FROM rel, contract
 WHERE p = 'MAINTAIN' AND NOT (s = 'public' AND contract.c -> 'maintain_known' ? t)
UNION ALL
SELECT 'default rights on new tables', d.defaclrole::regrole::text || ' in ' || coalesce(nullif(d.defaclnamespace, 0)::regnamespace::text, 'every schema'), api.name || ': ' || string_agg(a.privilege_type, ', ' ORDER BY 1)
  FROM pg_default_acl d, aclexplode(d.defaclacl) a JOIN api ON api.role = a.grantee
 WHERE d.defaclobjtype = 'r' AND d.defaclrole = 'postgres'::regrole AND d.defaclnamespace IN (0, 'public'::regnamespace, 'private'::regnamespace) GROUP BY 2, api.name
UNION ALL
SELECT 'function runs SQL built at run time', f, lanname FROM fn, contract WHERE lanname NOT IN ('sql') AND src ~* '\mexecute\M' AND NOT contract.c -> 'function_exceptions' ? name
UNION ALL
SELECT 'function contains TRUNCATE', f, lanname FROM fn, contract WHERE src ~* '\mtruncate\M' AND NOT contract.c -> 'function_exceptions' ? name
UNION ALL
SELECT 'function reaches schema net', f, lanname FROM fn, contract WHERE src ~* '\mnet\s*\.' AND NOT contract.c -> 'function_exceptions' ? name
UNION ALL
SELECT 'function in an untrusted language', f, lanname FROM fn WHERE lanname NOT IN ('sql', 'plpgsql', 'c', 'internal')
UNION ALL
SELECT 'API role can create in a schema', n.nspname::text, api.name FROM pg_namespace n, api WHERE api.role <> 0 AND n.nspname !~ '^pg_' AND has_schema_privilege(api.role, n.oid, 'CREATE')
UNION ALL
SELECT 'API role has role attributes', rolname::text, concat_ws(', ', CASE WHEN rolsuper THEN 'superuser' END, CASE WHEN rolcanlogin THEN 'login' END, CASE WHEN rolbypassrls THEN 'bypassrls' END, CASE WHEN rolcreaterole THEN 'createrole' END)
  FROM pg_roles WHERE rolname IN ('anon', 'authenticated') AND (rolsuper OR rolcanlogin OR rolbypassrls OR rolcreaterole)
UNION ALL
SELECT 'API role is a member of another role', m.member::regrole::text, m.roleid::regrole::text FROM pg_auth_members m WHERE m.member IN ('anon'::regrole, 'authenticated'::regrole)
ORDER BY 1, 2, 3;
