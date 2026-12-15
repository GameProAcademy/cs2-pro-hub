-- CS2 PRO Data Layer Recovery 1.0: structural fingerprint of the schemas that hold CS2 PRO data.
-- READ-ONLY: catalog reads only; no table data is read. Used identically on the source
-- (production, read-only) and on any restored or migration-built copy, so fingerprints compare
-- like for like. Composed by tools/data-layer-recovery/dlr.py into a full statement.
-- One row per object: category, key (schema-qualified identity), hash (md5 of its definition).
-- Normalisations, each justified by evidence in docs/data-layer-recovery/RESTORE_VALIDATION_REPORT.md:
--   * constraint: "<exact md5>~<md5 without parentheses/spaces>" (a pg_dump round trip flattens nested ANDs);
--   * grants: effective ACL (NULL = the owner's default), grantor ignored, `sandbox_exec` (a Lovable
--     platform role, absent elsewhere) ignored.
raw_objects AS (
  SELECT 'table' AS category, n.nspname || '.' || c.relname AS key,
         md5(coalesce((SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod)
                        || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''),
                        ',' ORDER BY a.attname)
                       FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                       WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped), '')
             || '|rls=' || c.relrowsecurity::text || '|force=' || c.relforcerowsecurity::text) AS hash
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p') AND n.nspname = ANY (:schemas)
    AND NOT (n.nspname = 'pgmq' AND (c.relname LIKE 'q\_%' OR c.relname LIKE 'a\_%'))
  UNION ALL
  SELECT 'queue', n.nspname || '.' || c.relname,
         md5((SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':identity='
                                || a.attidentity::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''),
                                ',' ORDER BY a.attname)
              FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
              WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped))
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p') AND n.nspname = 'pgmq' AND (c.relname LIKE 'q\_%' OR c.relname LIKE 'a\_%')
  UNION ALL
  SELECT 'view', n.nspname || '.' || c.relname, md5(pg_get_viewdef(c.oid, true))
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('v', 'm') AND n.nspname = ANY (:schemas)
  UNION ALL
  SELECT 'sequence', n.nspname || '.' || c.relname, md5(format_type(s.seqtypid, NULL) || ':' || s.seqincrement::text)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_sequence s ON s.seqrelid = c.oid
  WHERE c.relkind = 'S' AND n.nspname = ANY (:schemas)
  UNION ALL
  SELECT 'index', n.nspname || '.' || ic.relname, md5(pg_get_indexdef(ic.oid))
  FROM pg_index i JOIN pg_class ic ON ic.oid = i.indexrelid JOIN pg_class tc ON tc.oid = i.indrelid
  JOIN pg_namespace n ON n.oid = tc.relnamespace
  WHERE n.nspname = ANY (:schemas)
    AND NOT (n.nspname = 'pgmq' AND (tc.relname LIKE 'q\_%' OR tc.relname LIKE 'a\_%'))
  UNION ALL
  SELECT 'constraint', n.nspname || '.' || coalesce(t.relname, '-') || '.' || co.conname,
         md5(co.contype::text || ':' || pg_get_constraintdef(co.oid)) || '~'
           || md5(co.contype::text || ':' || regexp_replace(pg_get_constraintdef(co.oid), '[()[:space:]]', '', 'g'))
  FROM pg_constraint co JOIN pg_namespace n ON n.oid = co.connamespace
  LEFT JOIN pg_class t ON t.oid = co.conrelid
  WHERE n.nspname = ANY (:schemas)
    AND NOT (n.nspname = 'pgmq' AND (t.relname LIKE 'q\_%' OR t.relname LIKE 'a\_%'))
  UNION ALL
  SELECT 'function', n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
         md5(coalesce(p.prosrc, '') || '|' || coalesce(pg_get_function_result(p.oid), '') || '|kind=' || p.prokind::text || '|secdef=' || p.prosecdef::text
             || '|vol=' || p.provolatile::text || '|cfg=' || coalesce(array_to_string(p.proconfig, ';'), '')
             || '|lang=' || l.lanname)
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_language l ON l.oid = p.prolang
  WHERE n.nspname = ANY (:schemas) AND n.nspname <> 'pgmq'
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  UNION ALL
  SELECT 'trigger', n.nspname || '.' || c.relname || '.' || t.tgname, md5(pg_get_triggerdef(t.oid))
  FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE NOT t.tgisinternal AND n.nspname = ANY (:schemas)
  UNION ALL
  SELECT 'policy', n.nspname || '.' || c.relname || '.' || po.polname,
         md5(po.polcmd::text || '|perm=' || po.polpermissive::text || '|roles='
             || coalesce((SELECT string_agg(CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END, ',' ORDER BY 1)
                          FROM unnest(po.polroles) r), '')
             || '|using=' || coalesce(pg_get_expr(po.polqual, po.polrelid), '')
             || '|check=' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), ''))
  FROM pg_policy po JOIN pg_class c ON c.oid = po.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = ANY (:schemas)
  UNION ALL
  SELECT 'type', n.nspname || '.' || ty.typname,
         md5(ty.typtype::text || ':' || coalesce((SELECT string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder)
                                                  FROM pg_enum e WHERE e.enumtypid = ty.oid), ''))
  FROM pg_type ty JOIN pg_namespace n ON n.oid = ty.typnamespace
  WHERE ty.typtype IN ('e', 'd') AND n.nspname = ANY (:schemas)
  UNION ALL
  SELECT 'grant', n.nspname || '.' || c.relname,
         md5(coalesce((SELECT string_agg(regexp_replace(x, '/.*$', ''), ',' ORDER BY x) FROM unnest(coalesce(c.relacl, acldefault(CASE WHEN c.relkind = 'S' THEN 's' ELSE 'r' END::"char", c.relowner))::text[]) x
                       WHERE x NOT LIKE 'sandbox_exec=%'), 'default'))
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm') AND n.nspname = ANY (:schemas)
    AND NOT (n.nspname = 'pgmq' AND (c.relname LIKE 'q\_%' OR c.relname LIKE 'a\_%'))
  UNION ALL
  SELECT 'function_grant', n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
         md5(coalesce((SELECT string_agg(regexp_replace(x, '/.*$', ''), ',' ORDER BY x) FROM unnest(coalesce(p.proacl, acldefault('f', p.proowner))::text[]) x
                       WHERE x NOT LIKE 'sandbox_exec=%'), 'default'))
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = ANY (:schemas) AND n.nspname <> 'pgmq'
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
),
-- Any definition that yields NULL is still an object: never let it drop out of the digest.
objects AS (SELECT category, key, coalesce(hash, 'null') AS hash FROM raw_objects)
