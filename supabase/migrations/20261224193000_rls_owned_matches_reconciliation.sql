-- Records in the migration history a change that production ALREADY HAS.
--
-- On 2026-12-24 at 19:33 UTC (16:33 in Brasilia) the read policies of four tables were changed in production by hand,
-- with the owner's approval (docs/database/rls-owned-matches/, pull request #747, commit 4cfc742d). A database built from
-- the migrations did not have that change. This file closes the difference. It looks at the database first:
--   * production's state           -> only reads the catalog: no command, nobody waits;
--   * the state before the change  -> makes the same change, to the same text;
--   * anything else                -> stops with RLS_RECONCILIATION, says what is different and changes nothing.
-- Who sees which match does not change: the function has the same three branches as owns_canonical_match, which stays as
-- it is, like is_staff, caller_account_access, the restrictive account_access_required policies and every grant on tables.
-- Verifier and tests: docs/database/rls-reconciliation/README.md.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '20s';

DO $reconcile$
DECLARE
  -- table, policy, text before, text in production; as PostgreSQL prints it with an empty search_path
  spec constant jsonb := $j$[
    {"t": "public.round_events", "p": "round_events_select_own",
     "before": "(public.is_staff(auth.uid()) OR public.owns_canonical_match(match_id))",
     "now": "(( SELECT public.is_staff(( SELECT auth.uid() AS uid)) AS is_staff) OR (match_id IN ( SELECT private.caller_canonical_match_ids() AS caller_canonical_match_ids)))"},
    {"t": "public.match_rounds", "p": "match_rounds_select_own",
     "before": "(public.is_staff(auth.uid()) OR public.owns_canonical_match(match_id))",
     "now": "(( SELECT public.is_staff(( SELECT auth.uid() AS uid)) AS is_staff) OR (match_id IN ( SELECT private.caller_canonical_match_ids() AS caller_canonical_match_ids)))"},
    {"t": "public.round_players", "p": "Players read their round players",
     "before": "public.owns_canonical_match(match_id)",
     "now": "(match_id IN ( SELECT private.caller_canonical_match_ids() AS caller_canonical_match_ids))"},
    {"t": "public.match_participants", "p": "Players read their match participants",
     "before": "public.owns_canonical_match(match_id)",
     "now": "(match_id IN ( SELECT private.caller_canonical_match_ids() AS caller_canonical_match_ids))"}
  ]$j$;
  -- the reviewed function, as read in production: md5 of pg_get_functiondef
  helper_md5 constant text := 'd3e6b4089bbf045a9b15fef75362daf6';
  owns_md5 constant text := 'cdfe218df6b52e8a053c7bb94089ba08';
  helper oid; s jsonb; r record; q text; k text; problems text[]; n_before int; n_now int; pass int := 0; has_helper boolean;
BEGIN
  PERFORM set_config('search_path', '', true);
  LOOP
    pass := pass + 1; problems := '{}'; n_before := 0; n_now := 0;

    FOR s IN SELECT * FROM jsonb_array_elements(spec) LOOP
      SELECT c.relrowsecurity AS rls, c.relforcerowsecurity AS forced, c.relowner::regrole::text AS owner INTO r FROM pg_class c WHERE c.oid = to_regclass(s ->> 't');
      IF NOT FOUND THEN problems := problems || format('%s does not exist', s ->> 't'); CONTINUE; END IF;
      IF NOT r.rls OR r.forced OR r.owner <> 'postgres' THEN problems := problems || format('%s: RLS or owner', s ->> 't'); END IF;
      SELECT p.polcmd = 'r' AND p.polpermissive AND p.polwithcheck IS NULL AND p.polroles = ARRAY['authenticated'::regrole::oid] AS shape, pg_get_expr(p.polqual, p.polrelid) AS expr
        INTO r FROM pg_policy p WHERE p.polrelid = to_regclass(s ->> 't') AND p.polname = s ->> 'p';
      IF NOT FOUND THEN problems := problems || format('policy "%s" does not exist', s ->> 'p');
      ELSIF NOT r.shape THEN problems := problems || format('policy "%s": command, role or type', s ->> 'p');
      ELSIF r.expr = s ->> 'before' THEN n_before := n_before + 1;
      ELSIF r.expr = s ->> 'now' THEN n_now := n_now + 1;
      ELSE problems := problems || format('policy "%s" has another text: %s', s ->> 'p', r.expr); END IF;
      -- the restrictive policy that blocks accounts: checked, never changed
      q := CASE WHEN s ->> 't' = 'public.match_participants' THEN '(( SELECT public.caller_account_access() AS caller_account_access) = ANY (ARRAY[''full''::text, ''reactivation''::text]))'
                ELSE '(( SELECT public.caller_account_access() AS caller_account_access) = ''full''::text)' END;
      IF NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass(s ->> 't') AND p.polname = 'account_access_required' AND NOT p.polpermissive AND p.polcmd = '*'
                        AND p.polroles = ARRAY['authenticated'::regrole::oid] AND pg_get_expr(p.polqual, p.polrelid) = q AND pg_get_expr(p.polwithcheck, p.polrelid) = q) THEN
        problems := problems || format('%s: account_access_required is not as expected', s ->> 't');
      END IF;
    END LOOP;

    IF md5(pg_get_functiondef(to_regprocedure('public.owns_canonical_match(uuid)'))) IS DISTINCT FROM owns_md5 THEN
      problems := problems || 'owns_canonical_match is another version: the two functions must keep the same rule'::text;
    END IF;
    helper := to_regprocedure('private.caller_canonical_match_ids()'); has_helper := helper IS NOT NULL;
    IF has_helper THEN
      SELECT string_agg(coalesce(g.rolname, 'PUBLIC') || ':' || a.privilege_type || a.is_grantable, ',' ORDER BY g.rolname) INTO k
        FROM pg_proc f, aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a LEFT JOIN pg_roles g ON g.oid = a.grantee WHERE f.oid = helper;
      IF md5(pg_get_functiondef(helper)) <> helper_md5 THEN problems := problems || 'caller_canonical_match_ids has another definition'::text; END IF;
      IF (SELECT proowner FROM pg_proc WHERE oid = helper) <> 'postgres'::regrole OR k IS DISTINCT FROM 'authenticated:EXECUTEfalse,postgres:EXECUTEfalse' THEN
        problems := problems || format('caller_canonical_match_ids has another owner or rights: %s', k);
      END IF;
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) x WHERE has_schema_privilege(x, 'private', 'USAGE')) THEN
      problems := problems || 'schema private is open to an API role'::text;
    END IF;
    IF problems = '{}' AND NOT (n_now = 4 AND has_helper OR n_before = 4 AND NOT has_helper) THEN
      problems := problems || format('half of the change: %s policies before, %s after, function %s', n_before, n_now, CASE WHEN has_helper THEN 'present' ELSE 'absent' END);
    END IF;
    IF problems <> '{}' THEN RAISE EXCEPTION 'RLS_RECONCILIATION: nothing was changed. %', array_to_string(problems, ' | '); END IF;

    IF n_now = 4 THEN
      RAISE NOTICE 'RLS_RECONCILIATION: %', CASE pass WHEN 1 THEN 'already as in production, nothing to do' ELSE 'changed to the state of production' END;
      EXIT;
    ELSIF pass > 1 THEN RAISE EXCEPTION 'RLS_RECONCILIATION: the change had no effect';
    END IF;

    -- the same commands that ran in production
    EXECUTE $helper$
CREATE FUNCTION private.caller_canonical_match_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
ROWS 50
AS $function$
  SELECT m.id
    FROM public.player_profiles p
    JOIN public.matches m ON m.player_id = p.id
   WHERE p.user_id = (SELECT auth.uid())
  UNION
  SELECT mp.match_id
    FROM public.player_profiles p
    JOIN public.match_participants mp ON mp.internal_player_id = p.id
   WHERE p.user_id = (SELECT auth.uid())
  UNION
  SELECT j.match_id
    FROM public.demo_jobs j
   WHERE j.user_id = (SELECT auth.uid()) AND j.match_id IS NOT NULL
$function$
    $helper$;
    REVOKE ALL ON FUNCTION private.caller_canonical_match_ids() FROM PUBLIC, anon, service_role;
    GRANT EXECUTE ON FUNCTION private.caller_canonical_match_ids() TO authenticated;
    ALTER POLICY round_events_select_own ON public.round_events
      USING ((SELECT public.is_staff((SELECT auth.uid()))) OR match_id IN (SELECT private.caller_canonical_match_ids()));
    ALTER POLICY match_rounds_select_own ON public.match_rounds
      USING ((SELECT public.is_staff((SELECT auth.uid()))) OR match_id IN (SELECT private.caller_canonical_match_ids()));
    ALTER POLICY "Players read their round players" ON public.round_players
      USING (match_id IN (SELECT private.caller_canonical_match_ids()));
    ALTER POLICY "Players read their match participants" ON public.match_participants
      USING (match_id IN (SELECT private.caller_canonical_match_ids()));
  END LOOP;
END
$reconcile$;
COMMIT;
