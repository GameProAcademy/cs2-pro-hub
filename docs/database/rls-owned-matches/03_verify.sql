-- Post-application check. READ ONLY: run as postgres, before (expect=current), after (expect=proposal)
-- and after a rollback (expect=current). Returns one row per check; user ids are never returned.
-- For real users it sets local JWT claims inside a read-only transaction, then compares what RLS
-- shows with the untouched rule: caller_account_access() + is_staff() + owns_canonical_match().
-- Change the next line to 'current' to check the state without the proposal.
SELECT set_config('gp_verify.expect', 'proposal', false);
BEGIN READ ONLY;
SET LOCAL statement_timeout = '300s';
--@verify-begin
DO $verify$
DECLARE
  want constant text := current_setting('gp_verify.expect');
  rep jsonb := '[]';
  tabs constant text[] := ARRAY['round_events','round_players','match_participants','match_rounds'];
  t text; r record; u record; txt text; got text; want_txt text; n int; bad int; tested int; ok boolean;
  acc text; staff boolean; owned uuid[]; pids uuid[]; allm uuid[]; vis uuid[]; expd uuid[]; pairs_all jsonb; pairs_own jsonb; d1 text; d2 text;
  helper regprocedure := to_regprocedure('private.caller_canonical_match_ids()');
  c_acc jsonb := '{}'; c_vis int := 0; b_vis int := 0; c_fn int := 0; b_fn int := 0; c_help int := 0; b_help int := 0; pos int := 0; staffpos int := 0;
  slow boolean; last uuid; light constant boolean := coalesce(current_setting('gp_verify.light', true), '') = 'on';
BEGIN
  IF want NOT IN ('proposal','current') THEN RAISE EXCEPTION 'gp_verify.expect must be proposal or current'; END IF;
  PERFORM set_config('search_path', 'public, pg_catalog', true);
  -- a full scan is too slow under the per-row policy, and too long while 04_apply_guarded.sql holds
  -- its locks (gp_verify.light): one event type is compared there
  slow := EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.round_events'::regclass AND pg_get_expr(polqual,polrelid) LIKE '%owns_canonical_match%')
    OR light;

  -- 1. helper function -------------------------------------------------------------------------
  IF want = 'current' THEN
    rep := rep || jsonb_build_object('c','helper absent','ok', helper IS NULL, 'd', coalesce(helper::text,'absent'));
  ELSIF helper IS NULL THEN
    rep := rep || jsonb_build_object('c','helper exists','ok', false, 'd','missing');
  ELSE
    SELECT pg_get_userbyid(proowner) o, prosecdef, provolatile::text v, proconfig::text cfg, pronargs, prorettype::regtype::text rt, proretset, md5(prosrc) m,
           (SELECT string_agg(g, ',' ORDER BY g COLLATE "C") FROM (SELECT coalesce(nullif(a.grantee,0)::regrole::text,'PUBLIC')||':'||a.privilege_type g FROM aclexplode(coalesce(p.proacl, acldefault('f',p.proowner))) a) h) acl
      INTO r FROM pg_proc p WHERE p.oid = helper;
    rep := rep || jsonb_build_object('c','helper owner is postgres','ok', r.o='postgres','d',r.o)
      || jsonb_build_object('c','helper is SECURITY DEFINER, STABLE, no argument, SETOF uuid','ok', r.prosecdef AND r.v='s' AND r.pronargs=0 AND r.proretset AND r.rt='uuid','d',format('secdef=%s vol=%s args=%s',r.prosecdef,r.v,r.pronargs))
      || jsonb_build_object('c','helper search_path is empty','ok', r.cfg='{"search_path=\"\""}','d',r.cfg)
      || jsonb_build_object('c','helper body is the reviewed one','ok', r.m='b3ecafe51ef9bf5a79b96cd0a7dafbd4','d',r.m)
      || jsonb_build_object('c','EXECUTE only for postgres and authenticated','ok', r.acl='authenticated:EXECUTE,postgres:EXECUTE','d',r.acl);
    BEGIN
      PERFORM set_config('role','authenticated',true);
      EXECUTE 'SELECT count(*) FROM private.caller_canonical_match_ids()' INTO n;
      PERFORM set_config('role','none',true);
      rep := rep || jsonb_build_object('c','direct call by authenticated is denied','ok',false,'d','call succeeded');
    EXCEPTION WHEN insufficient_privilege THEN
      PERFORM set_config('role','none',true);
      rep := rep || jsonb_build_object('c','direct call by authenticated is denied','ok',true,'d',SQLERRM);
    END;
  END IF;
  SELECT rolbypassrls INTO ok FROM pg_roles WHERE rolname='postgres';
  rep := rep || jsonb_build_object('c','postgres has bypassrls','ok',ok,'d',ok::text)
    || jsonb_build_object('c','no USAGE or CREATE on schema private for anon, authenticated, service_role','ok',
      NOT EXISTS (SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) x WHERE has_schema_privilege(x,'private','USAGE') OR has_schema_privilege(x,'private','CREATE')),'d','');

  -- 2. tables and policies -----------------------------------------------------------------------
  FOREACH t IN ARRAY tabs || ARRAY['matches','player_profiles','demo_jobs'] LOOP
    SELECT c.relrowsecurity rls, c.relforcerowsecurity f, pg_get_userbyid(c.relowner) o,
           EXISTS (SELECT 1 FROM unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE']) p WHERE t = ANY (tabs) AND has_table_privilege('authenticated',c.oid,p)) w,
           has_table_privilege('anon',c.oid,'SELECT') AND t = ANY (tabs) an
      INTO r FROM pg_class c WHERE c.oid = ('public.'||t)::regclass;
    rep := rep || jsonb_build_object('c',t||': RLS on, not forced, owner postgres, no new grant','ok', r.rls AND NOT r.f AND r.o='postgres' AND NOT r.w AND NOT r.an,'d',format('rls=%s forced=%s owner=%s write=%s anon=%s',r.rls,r.f,r.o,r.w,r.an));
  END LOOP;
  FOREACH t IN ARRAY tabs LOOP
    SELECT count(*) INTO n FROM pg_policy WHERE polrelid=('public.'||t)::regclass;
    want_txt := CASE WHEN t='match_participants' THEN '(( SELECT caller_account_access() AS caller_account_access) = ANY (ARRAY[''full''::text, ''reactivation''::text]))'
                     ELSE '(( SELECT caller_account_access() AS caller_account_access) = ''full''::text)' END;
    SELECT count(*) INTO bad FROM pg_policy WHERE polrelid=('public.'||t)::regclass AND polname='account_access_required' AND NOT polpermissive AND polcmd='*'
      AND polroles=ARRAY['authenticated'::regrole::oid] AND pg_get_expr(polqual,polrelid)=want_txt AND pg_get_expr(polwithcheck,polrelid)=want_txt;
    rep := rep || jsonb_build_object('c',t||': two policies, restrictive one intact','ok', n=2 AND bad=1,'d',format('policies=%s restrictive ok=%s',n,bad));
    want_txt := CASE WHEN want='proposal' THEN '(match_id IN ( SELECT private.caller_canonical_match_ids() AS caller_canonical_match_ids))' ELSE 'owns_canonical_match(match_id)' END;
    IF t IN ('round_events','match_rounds') THEN
      want_txt := CASE WHEN want='proposal' THEN '(( SELECT is_staff(( SELECT auth.uid() AS uid)) AS is_staff) OR '||want_txt||')' ELSE '(is_staff(auth.uid()) OR '||want_txt||')' END;
    END IF;
    SELECT pg_get_expr(polqual,polrelid), polpermissive AND polcmd='r' AND polroles=ARRAY['authenticated'::regrole::oid] AND polwithcheck IS NULL
      INTO got, ok FROM pg_policy WHERE polrelid=('public.'||t)::regclass AND polname=CASE t WHEN 'round_events' THEN 'round_events_select_own' WHEN 'match_rounds' THEN 'match_rounds_select_own'
        WHEN 'round_players' THEN 'Players read their round players' ELSE 'Players read their match participants' END;
    rep := rep || jsonb_build_object('c',t||': SELECT policy is the expected one','ok', coalesce(ok AND got=want_txt,false),'d',coalesce(got,'missing'));
  END LOOP;

  -- 3. functions that must not change (md5 of the production source, 2026-12-22) ---------------------
  FOR r IN SELECT * FROM (VALUES ('owns_canonical_match','0ac21d3d4dd14a7751e3d885f93eea26'),('is_staff','c46f72b4820bed529fa0809054f9a838'),
      ('role_lookup_allowed','77bfc34980018e02bacbd82fdfed8ce7'),('caller_account_access','76d48051697d0f1fd987ffc9975da065'),('caller_session_id','565bff888601eac7d7b1b23edab4a0ce'),
      ('arsenal_usage_rows','f516de7165ee7a5a64dbc87626942982'),('arsenal_kill_rows','bb45bdc91401b24ea31eb8d1246b4b4e'),('match_result_inputs','7d14212427c4a5490a7fc3bf7496ef3b')) v(f,m) LOOP
    SELECT string_agg(md5(prosrc),',') INTO got FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=r.f;
    rep := rep || jsonb_build_object('c',r.f||' unchanged','ok', coalesce(got=r.m,false),'d',coalesce(got,'missing'));
  END LOOP;

  -- 4. LIMIT 1 in arsenal_usage_rows: the row picked cannot matter while no tick has two weapons ------
  SELECT count(*) INTO n FROM (SELECT 1 FROM public.round_events WHERE event_type='weapon_fire' AND actor_steam_id IS NOT NULL AND tick IS NOT NULL
     GROUP BY match_id, actor_steam_id, tick HAVING count(DISTINCT coalesce(weapon,'')) > 1) z;
  rep := rep || jsonb_build_object('c','no actor fires two different weapons on one tick','ok', n=0,'d',n||' ticks');

  -- 5. behaviour for every real user -------------------------------------------------------------
  BEGIN
  SELECT coalesce(array_agg(id ORDER BY id),'{}') INTO allm FROM public.matches;
  FOR u IN SELECT p.id uid, s.sid, s.kind FROM public.profiles p
             CROSS JOIN LATERAL (SELECT x.id sid, 'session' kind FROM auth.sessions x WHERE x.user_id=p.id
                                 UNION ALL SELECT NULL, 'no session claim'
                                 UNION ALL SELECT '00000000-0000-4000-8000-000000000000'::uuid, 'unknown session'
                                 UNION ALL (SELECT y.id, 'session of another user' FROM auth.sessions y WHERE y.user_id<>p.id ORDER BY y.id LIMIT 1)) s ORDER BY 1, 3, 2 LOOP
    PERFORM set_config('request.jwt.claim.sub','',true), set_config('request.jwt.claim','',true),
            set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('sub',u.uid,'role','authenticated','session_id',u.sid))::text, true);
    acc := public.caller_account_access(); staff := public.is_staff(u.uid);
    IF last IS DISTINCT FROM u.uid THEN
      SELECT coalesce(array_agg(m ORDER BY m),'{}') INTO owned FROM unnest(allm) m WHERE public.owns_canonical_match(m); last := u.uid;
    END IF;
    c_acc := jsonb_set(c_acc, ARRAY[u.kind||' -> '||acc], to_jsonb(coalesce((c_acc->>(u.kind||' -> '||acc))::int,0)+1));
    IF u.kind <> 'session' AND acc <> 'none' THEN b_vis := b_vis + 1; END IF;
    IF want='proposal' AND helper IS NOT NULL THEN
      c_help := c_help + 1;
      EXECUTE 'SELECT coalesce(array_agg(x ORDER BY x),''{}'') FROM private.caller_canonical_match_ids() x' INTO vis;
      IF vis IS DISTINCT FROM owned THEN b_help := b_help + 1; END IF;
    END IF;
    FOREACH t IN ARRAY tabs LOOP
      expd := CASE WHEN acc='full' OR (acc='reactivation' AND t='match_participants') THEN CASE WHEN staff AND t IN ('round_events','match_rounds') THEN allm ELSE owned END ELSE '{}' END;
      txt := format('SELECT coalesce(jsonb_object_agg(match_id,n),''{}'')::text FROM (SELECT match_id, count(*) n FROM public.%I %s GROUP BY 1) z', t, CASE WHEN slow AND t='round_events' THEN 'WHERE event_type=''kill''' ELSE '' END);
      EXECUTE replace(txt, ' GROUP BY 1', CASE WHEN txt LIKE '%WHERE%' THEN ' AND' ELSE ' WHERE' END||' match_id = ANY ($1) GROUP BY 1') INTO d1 USING expd;
      PERFORM set_config('role','authenticated',true); EXECUTE txt INTO d2; PERFORM set_config('role','none',true);
      c_vis := c_vis + 1; IF d1 IS DISTINCT FROM d2 THEN b_vis := b_vis + 1; END IF;
      IF d2 <> '{}' THEN pos := pos + 1; IF staff THEN staffpos := staffpos + 1; END IF; END IF;
    END LOOP;
    -- functions: every pair of the user plus pairs of 20 other matches; the answer must be the one
    -- the owner of the tables gets for the authorized pairs only
    IF u.kind='session' THEN
      SELECT array_agg(id) INTO pids FROM public.player_profiles WHERE user_id=u.uid;
      SELECT coalesce(jsonb_agg(jsonb_build_object('m',match_id,'k',participant_key) ORDER BY match_id,participant_key),'[]') INTO pairs_own
        FROM (SELECT mp.match_id, mp.participant_key FROM public.match_participants mp JOIN public.player_profiles p ON p.id=mp.internal_player_id
               WHERE p.user_id=u.uid AND acc='full' AND mp.match_id = ANY (owned) ORDER BY 1,2 LIMIT 100) z;
      SELECT pairs_own || coalesce(jsonb_agg(jsonb_build_object('m',match_id,'k',k)),'[]') INTO pairs_all
        FROM (SELECT match_id, min(participant_key) k FROM public.match_participants WHERE match_id <> ALL (owned) AND NOT staff GROUP BY 1 ORDER BY 1 LIMIT 20) z;
      FOREACH txt IN ARRAY ARRAY['arsenal_usage_rows','arsenal_kill_rows','match_result_inputs'] LOOP
        got := CASE WHEN txt='match_result_inputs' THEN
          'SELECT md5(coalesce(string_agg(t::text,''|'' ORDER BY t::text COLLATE "C"),'''')) FROM public.match_result_inputs((SELECT array_agg((e->>''m'')::uuid) FROM jsonb_array_elements($1) e), $2) t WHERE rounds IS NOT NULL'
          ELSE format('SELECT md5(coalesce(string_agg(t::text,''|'' ORDER BY t::text COLLATE "C"),'''')) FROM public.%I($1) t', txt) END;
        EXECUTE got INTO d1 USING pairs_own, pids;
        PERFORM set_config('role','authenticated',true); EXECUTE got INTO d2 USING pairs_all, pids; PERFORM set_config('role','none',true);
        c_fn := c_fn + 1; IF d1 IS DISTINCT FROM d2 THEN b_fn := b_fn + 1; END IF;
      END LOOP;
    END IF;
  END LOOP;
  PERFORM set_config('request.jwt.claims','',true);
  IF want='proposal' THEN
    rep := rep || jsonb_build_object('c','helper equals owns_canonical_match for every user and match','ok', c_help>0 AND b_help=0,'d',format('%s identities x %s matches, %s different',c_help,cardinality(allm),b_help)); END IF;
  rep := rep || jsonb_build_object('c','rows visible per match equal the rule, 4 tables','ok', c_vis>0 AND b_vis=0,'d',format('%s comparisons, %s with rows, %s different',c_vis,pos,b_vis))
    || jsonb_build_object('c','3 functions equal the authorized result, foreign pairs included','ok', b_fn=0 AND c_fn>0,'d',CASE WHEN c_fn=0 THEN 'NO SESSION TO CHECK WITH: sign in with the test account and run again' ELSE format('%s comparisons, %s different',c_fn,b_fn) END);
  FOR r IN SELECT * FROM (VALUES ('a live session with full access','full'),('second factor pending','mfa_required'),('account inactive by inactivity','reactivation')) v(l,k) LOOP
    ok := c_acc ? ('session -> '||r.k);
    rep := rep || jsonb_build_object('c','covered by a real case: '||r.l,'ok', CASE WHEN ok THEN true END,'d',CASE WHEN ok THEN c_acc->>('session -> '||r.k) ELSE 'NOT COVERED: no such session now' END);
  END LOOP;
  rep := rep || jsonb_build_object('c','covered by a real case: staff session','ok', CASE WHEN staffpos>0 THEN true END,'d',CASE WHEN staffpos>0 THEN 'yes' ELSE 'NOT COVERED: no such session now' END)
    || jsonb_build_object('c','access states seen','ok',true,'d',c_acc::text);
  EXCEPTION WHEN OTHERS THEN
    rep := rep || jsonb_build_object('c','behaviour checks finished','ok',false,'d',SQLSTATE||' '||SQLERRM);
  END;
  -- a check that could not be evaluated is a failure; only coverage lines may be unknown
  SELECT jsonb_agg(CASE WHEN x->>'ok' IS NULL AND x->>'c' NOT LIKE 'covered%' THEN x || '{"ok":false}' ELSE x END ORDER BY o) INTO rep FROM jsonb_array_elements(rep) WITH ORDINALITY e(x,o);
  PERFORM set_config('gp_verify.report', rep::text, false);
END
$verify$;
--@verify-end
COMMIT;
SELECT CASE WHEN (x->>'ok') IS NULL THEN 'NOT COVERED' WHEN (x->>'ok')::boolean THEN 'PASS' ELSE 'FAIL' END AS result, x->>'c' AS check, x->>'d' AS detail
  FROM jsonb_array_elements(current_setting('gp_verify.report')::jsonb) WITH ORDINALITY e(x,o)
 ORDER BY (x->>'ok') IS NOT DISTINCT FROM 'false' DESC, o;
