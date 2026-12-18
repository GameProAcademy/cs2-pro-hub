-- R5.8.35 rollback: restore the R5.8.34 recorder and assertion bodies and comments. Never applied by
-- the migration chain; run only by an owner-authorized rollback. Fails closed on any other state.
-- No transaction control: like the R5.8.34 rollback it is also EXECUTEd inside disposable probe
-- transactions; an operator wraps it in BEGIN/COMMIT.

DO $r5835rollback$
DECLARE
  _target constant regprocedure := 'public.record_parser_runtime_attestation(text,jsonb,text,text,jsonb,timestamptz,text)'::regprocedure;
  _old constant text[] := ARRAY['_payload->>''git_commit''<>''cccdacc76888f1bbae076f86da1a353ebcf04ff5''', '_payload->>''deployment_id''<>''557fe0a4-50cc-4d34-874a-0cde994a0116''', '_payload->>''railway_project_id''<>''7307eceb-00dc-4b8f-b000-f2779215320e''', '_payload->>''railway_service_id''<>''daa98665-d600-4c1d-b455-7ab71ee3981c''', '_payload->>''railway_environment_id''<>''d6810adb-47df-42b9-938e-818cb7f82c3c''', '_payload->>''semantic_revision''<>''git:cccdacc76888f1bbae076f86da1a353ebcf04ff5''', '_payload->>''build_revision''<>''git:158c9d64c2fd6813094c9805e71b416416ade76d''', '''deployment_evidence''->>''source_commit''<>''158c9d64c2fd6813094c9805e71b416416ade76d''', '_critical_hashes->''services/cs2-demo-parser/worker.py''->>''observed''<>''a360d895a33f8c8d65e048f27685c98fcc20ec37''', '_critical_hashes->''services/cs2-demo-parser/settings.py''->>''observed''<>''12d861a46c71c37329f898daadc78bbcb4f724b2''']::text[];
  _new constant text[] := ARRAY['_payload->>''git_commit''<>''d8d768802cebb1773fec82451e33229ba9ed2f0c''', '_payload->>''deployment_id''<>''5808f41e-e9e2-447a-967e-6973aebcc3a1''', '_payload->>''railway_project_id''<>''aa2176ec-0e35-45f0-8cfa-9f8c0707dca4''', '_payload->>''railway_service_id''<>''706fa246-a263-484f-a986-c74516be862b''', '_payload->>''railway_environment_id''<>''2385d707-795d-4e32-a00b-0afaba0a9b7e''', '_payload->>''semantic_revision''<>''git:d8d768802cebb1773fec82451e33229ba9ed2f0c''', '_payload->>''build_revision''<>''git:d8d768802cebb1773fec82451e33229ba9ed2f0c''', '''deployment_evidence''->>''source_commit''<>''d8d768802cebb1773fec82451e33229ba9ed2f0c''', '_critical_hashes->''services/cs2-demo-parser/worker.py''->>''observed''<>''23a5f8624955181ad9033221cfae00138c7228dc''', '_critical_hashes->''services/cs2-demo-parser/settings.py''->>''observed''<>''8bcadce307bb39895965fa7583fc272e2763b39d''']::text[];
  _definition text;
  _md5 text;
  _before jsonb;
  _after jsonb;
  _j integer;
BEGIN
  SELECT pg_catalog.jsonb_build_object(
    'owner', pg_catalog.pg_get_userbyid(p.proowner), 'security_definer', p.prosecdef,
    'volatility', p.provolatile, 'strict', p.proisstrict, 'config', p.proconfig::text,
    'acl', p.proacl::text, 'kind', p.prokind, 'language', l.lanname,
    'return_type', pg_catalog.pg_get_function_result(p.oid), 'arg_types', p.proargtypes::text,
    'arg_names', p.proargnames::text, 'parallel', p.proparallel, 'leakproof', p.proleakproof,
    'cost', p.procost, 'rows', p.prorows), pg_catalog.md5(p.prosrc)
    INTO STRICT _before, _md5
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    WHERE p.oid = _target;
  IF _md5 = 'dc84c4578c4d3ba163cbee98ef573285' THEN
    RAISE NOTICE 'R5_8_35_ROLLBACK_ALREADY_AT_TARGET_STATE: %', _target;
    RETURN;
  END IF;
  IF _md5 IS DISTINCT FROM 'c97a7e4f06c6359a13c875363d86f758' THEN
    RAISE EXCEPTION 'R5_8_35_ROLLBACK_UNEXPECTED_PIN_STATE: % md5=%', _target, _md5 USING ERRCODE = '55000';
  END IF;
  _definition := pg_catalog.pg_get_functiondef(_target);
  FOR _j IN 1 .. pg_catalog.array_length(_old, 1) LOOP
    IF (pg_catalog.length(_definition) - pg_catalog.length(pg_catalog.replace(_definition, _old[_j], '')))
         / pg_catalog.length(_old[_j]) <> 1
       OR pg_catalog.strpos(_definition, _new[_j]) <> 0 THEN
      RAISE EXCEPTION 'R5_8_35_ROLLBACK_UNEXPECTED_PIN_STATE: % fragment=%', _target, _j USING ERRCODE = '55000';
    END IF;
    _definition := pg_catalog.replace(_definition, _old[_j], _new[_j]);
  END LOOP;
  EXECUTE _definition;
  SELECT pg_catalog.jsonb_build_object(
    'owner', pg_catalog.pg_get_userbyid(p.proowner), 'security_definer', p.prosecdef,
    'volatility', p.provolatile, 'strict', p.proisstrict, 'config', p.proconfig::text,
    'acl', p.proacl::text, 'kind', p.prokind, 'language', l.lanname,
    'return_type', pg_catalog.pg_get_function_result(p.oid), 'arg_types', p.proargtypes::text,
    'arg_names', p.proargnames::text, 'parallel', p.proparallel, 'leakproof', p.proleakproof,
    'cost', p.procost, 'rows', p.prorows), pg_catalog.md5(p.prosrc)
    INTO STRICT _after, _md5
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    WHERE p.oid = _target;
  IF _md5 IS DISTINCT FROM 'dc84c4578c4d3ba163cbee98ef573285' THEN
    RAISE EXCEPTION 'R5_8_35_ROLLBACK_POSTCONDITION_INVALID: % md5=%', _target, _md5 USING ERRCODE = '55000';
  END IF;
  IF _before IS DISTINCT FROM _after THEN
    RAISE EXCEPTION 'R5_8_35_ROLLBACK_FUNCTION_PROPERTIES_CHANGED: % before=% after=%', _target, _before, _after
      USING ERRCODE = '55000';
  END IF;
  RAISE NOTICE 'R5_8_35_ROLLBACK_REPINNED: %', _target;
END;
$r5835rollback$;

DO $r5835rollback$
DECLARE
  _target constant regprocedure := 'public.assert_verified_parser_provenance(uuid)'::regprocedure;
  _old constant text[] := ARRAY['_p.deployment_id<>''557fe0a4-50cc-4d34-874a-0cde994a0116''', '_p.deployment_commit<>''cccdacc76888f1bbae076f86da1a353ebcf04ff5''', '_p.semantic_revision<>''git:cccdacc76888f1bbae076f86da1a353ebcf04ff5''', '_p.build_revision<>''git:158c9d64c2fd6813094c9805e71b416416ade76d''']::text[];
  _new constant text[] := ARRAY['_p.deployment_id<>''5808f41e-e9e2-447a-967e-6973aebcc3a1''', '_p.deployment_commit<>''d8d768802cebb1773fec82451e33229ba9ed2f0c''', '_p.semantic_revision<>''git:d8d768802cebb1773fec82451e33229ba9ed2f0c''', '_p.build_revision<>''git:d8d768802cebb1773fec82451e33229ba9ed2f0c''']::text[];
  _definition text;
  _md5 text;
  _before jsonb;
  _after jsonb;
  _j integer;
BEGIN
  SELECT pg_catalog.jsonb_build_object(
    'owner', pg_catalog.pg_get_userbyid(p.proowner), 'security_definer', p.prosecdef,
    'volatility', p.provolatile, 'strict', p.proisstrict, 'config', p.proconfig::text,
    'acl', p.proacl::text, 'kind', p.prokind, 'language', l.lanname,
    'return_type', pg_catalog.pg_get_function_result(p.oid), 'arg_types', p.proargtypes::text,
    'arg_names', p.proargnames::text, 'parallel', p.proparallel, 'leakproof', p.proleakproof,
    'cost', p.procost, 'rows', p.prorows), pg_catalog.md5(p.prosrc)
    INTO STRICT _before, _md5
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    WHERE p.oid = _target;
  IF _md5 = '15c15e439125ef320684d859e6cdf353' THEN
    RAISE NOTICE 'R5_8_35_ROLLBACK_ALREADY_AT_TARGET_STATE: %', _target;
    RETURN;
  END IF;
  IF _md5 IS DISTINCT FROM 'd6299e122f4e781378f338dea1779f56' THEN
    RAISE EXCEPTION 'R5_8_35_ROLLBACK_UNEXPECTED_PIN_STATE: % md5=%', _target, _md5 USING ERRCODE = '55000';
  END IF;
  _definition := pg_catalog.pg_get_functiondef(_target);
  FOR _j IN 1 .. pg_catalog.array_length(_old, 1) LOOP
    IF (pg_catalog.length(_definition) - pg_catalog.length(pg_catalog.replace(_definition, _old[_j], '')))
         / pg_catalog.length(_old[_j]) <> 1
       OR pg_catalog.strpos(_definition, _new[_j]) <> 0 THEN
      RAISE EXCEPTION 'R5_8_35_ROLLBACK_UNEXPECTED_PIN_STATE: % fragment=%', _target, _j USING ERRCODE = '55000';
    END IF;
    _definition := pg_catalog.replace(_definition, _old[_j], _new[_j]);
  END LOOP;
  EXECUTE _definition;
  SELECT pg_catalog.jsonb_build_object(
    'owner', pg_catalog.pg_get_userbyid(p.proowner), 'security_definer', p.prosecdef,
    'volatility', p.provolatile, 'strict', p.proisstrict, 'config', p.proconfig::text,
    'acl', p.proacl::text, 'kind', p.prokind, 'language', l.lanname,
    'return_type', pg_catalog.pg_get_function_result(p.oid), 'arg_types', p.proargtypes::text,
    'arg_names', p.proargnames::text, 'parallel', p.proparallel, 'leakproof', p.proleakproof,
    'cost', p.procost, 'rows', p.prorows), pg_catalog.md5(p.prosrc)
    INTO STRICT _after, _md5
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    WHERE p.oid = _target;
  IF _md5 IS DISTINCT FROM '15c15e439125ef320684d859e6cdf353' THEN
    RAISE EXCEPTION 'R5_8_35_ROLLBACK_POSTCONDITION_INVALID: % md5=%', _target, _md5 USING ERRCODE = '55000';
  END IF;
  IF _before IS DISTINCT FROM _after THEN
    RAISE EXCEPTION 'R5_8_35_ROLLBACK_FUNCTION_PROPERTIES_CHANGED: % before=% after=%', _target, _before, _after
      USING ERRCODE = '55000';
  END IF;
  RAISE NOTICE 'R5_8_35_ROLLBACK_REPINNED: %', _target;
END;
$r5835rollback$;

COMMENT ON FUNCTION public.record_parser_runtime_attestation(text,jsonb,text,text,jsonb,timestamptz,text)
  IS 'R5.8.34 re-pinned recorder: Railway deployment 5808f41e-e9e2-447a-967e-6973aebcc3a1 (same build as the R5.8.33 release of d8d76880, Server Parser 2.0, after the rollback drill), demoparser2 0.42.2, semantic git:d8d768802cebb1773fec82451e33229ba9ed2f0c, build git:d8d768802cebb1773fec82451e33229ba9ed2f0c, parser.py blob 56eabe888484f20ab76d3b2c840bf74954357ea9, adapter.py blob b95b430f3783e7f637c8321eff0f86618a1525a6, raw_evidence.py blob cdf8df739470498075eb1175e71902862ef856d4, settings.py blob 8bcadce307bb39895965fa7583fc272e2763b39d, approved workflow blob f5e8ffb19d03dca410591f8d2fd38dc47a3ca485.';
COMMENT ON FUNCTION public.assert_verified_parser_provenance(uuid)
  IS 'R5.8.34 re-pinned provenance assertion: Railway deployment 5808f41e-e9e2-447a-967e-6973aebcc3a1, demoparser2 0.42.2, semantic git:d8d768802cebb1773fec82451e33229ba9ed2f0c, build git:d8d768802cebb1773fec82451e33229ba9ed2f0c, approved workflow blob f5e8ffb19d03dca410591f8d2fd38dc47a3ca485.';
