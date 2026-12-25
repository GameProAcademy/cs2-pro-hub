-- READ ONLY. Which of the two known states of the match ownership policies does this database have?
-- Run as postgres. One row per item; the last one is the answer. Catalog only: no row of a user is read.
-- `fingerprint` covers the eight policies of the four tables and both functions, with owner and rights.
BEGIN READ ONLY;
SET LOCAL search_path = '';
WITH pol AS (
  SELECT polrelid::regclass::text t, polname::text p, polpermissive perm,
         concat_ws('|', polrelid::regclass, polname, polcmd, polpermissive, polroles::regrole[], pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)) x, pg_get_expr(polqual, polrelid) q
    FROM pg_policy WHERE polrelid IN ('public.round_events'::regclass, 'public.match_rounds'::regclass, 'public.round_players'::regclass, 'public.match_participants'::regclass)),
fn AS (
  SELECT f.oid::regprocedure::text n, concat_ws('|', pg_get_functiondef(f.oid), f.proowner::regrole,
         (SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') || ':' || a.privilege_type, ',' ORDER BY coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') COLLATE "C") FROM aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a WHERE f.proname = 'caller_canonical_match_ids')) x
    FROM pg_proc f WHERE f.oid IN (to_regprocedure('public.owns_canonical_match(uuid)'), to_regprocedure('private.caller_canonical_match_ids()'))),
f AS (
  SELECT (SELECT count(*) FROM pol WHERE perm AND q LIKE '%private.caller_canonical_match_ids()%') now,
         (SELECT count(*) FROM pol WHERE perm AND q LIKE '%public.owns_canonical_match(match_id)%') before,
         (SELECT count(*) FROM pol) policies, (SELECT count(*) FROM pol WHERE NOT perm) restrictive,
         to_regprocedure('private.caller_canonical_match_ids()') IS NOT NULL helper,
         (SELECT count(*) FROM pg_class WHERE oid IN ('public.round_events'::regclass, 'public.match_rounds'::regclass, 'public.round_players'::regclass, 'public.match_participants'::regclass)
           AND relrowsecurity AND NOT relforcerowsecurity AND relowner = 'postgres'::regrole) rls,
         (SELECT count(*) FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r WHERE has_schema_privilege(r, 'private', 'USAGE')) open_to,
         md5((SELECT string_agg(x, E'\n' ORDER BY x COLLATE "C") FROM pol) || (SELECT string_agg(x, E'\n' ORDER BY x COLLATE "C") FROM fn)) fingerprint)
SELECT * FROM (
  SELECT 1 AS n, 'policies on the four tables' AS item, policies || ', of which ' || restrictive || ' restrictive' AS value FROM f
  UNION ALL SELECT 2, 'read policies with the text of production', now::text FROM f
  UNION ALL SELECT 3, 'read policies with the text before the change', before::text FROM f
  UNION ALL SELECT 4, 'function private.caller_canonical_match_ids()', CASE WHEN helper THEN 'present' ELSE 'absent' END FROM f
  UNION ALL SELECT 5, 'tables with RLS on, not forced, owner postgres', rls::text FROM f
  UNION ALL SELECT 6, 'API roles that can use schema private', open_to::text FROM f
  UNION ALL SELECT 7, 'fingerprint', fingerprint FROM f
  UNION ALL SELECT 8, 'state', CASE WHEN rls <> 4 OR open_to <> 0 THEN 'UNKNOWN: RLS, owner or schema private'
                                    WHEN fingerprint = 'e41647654552bb56d2d2b62d7d710b02' THEN 'RECONCILED: as in production on 2026-12-24'
                                    WHEN fingerprint = '53176d984261fc6d8ca994700fe1c08f' THEN 'HISTORICAL: as the migrations left it before the reconciliation'
                                    ELSE 'UNKNOWN: compare item by item, do not run the migration' END FROM f) z ORDER BY n;
COMMIT;
