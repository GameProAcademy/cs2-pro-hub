-- R5.8.34 rollback. Use only with explicit release-owner authorization.
-- Restores the exact R5.8.33 recorder and provenance-assertion bodies (deployment 6f08f497; commit,
-- blobs and parser version are the same in both releases) and the R5.8.33 comments.
-- It touches no row, grant, owner, trigger or index; any other state fails closed.
-- Only useful together with a Railway redeploy that restores a deployment with the R5.8.33 identity.
DO $r5834rollback$
DECLARE
  _targets constant regprocedure[] := ARRAY[
    'public.record_parser_runtime_attestation(text,jsonb,text,text,jsonb,timestamptz,text)'::regprocedure,
    'public.assert_verified_parser_provenance(uuid)'::regprocedure
  ];
  _r5833_md5_prev constant text[] := ARRAY['fe6ac66390d7cce23d088d22596232f0', '3dbe4241184fddc8bd728fa55cbcbc2d'];
  _r5834_md5 constant text[] := ARRAY['dc84c4578c4d3ba163cbee98ef573285', '15c15e439125ef320684d859e6cdf353'];
  _i integer;
  _target regprocedure;
  _definition text;
  _md5 text;
BEGIN
  FOR _i IN 1 .. pg_catalog.array_length(_targets, 1) LOOP
    _target := _targets[_i];
    SELECT pg_catalog.md5(p.prosrc) INTO STRICT _md5 FROM pg_catalog.pg_proc p WHERE p.oid = _target;
    IF _md5 = _r5834_md5[_i] THEN
      _definition := pg_catalog.pg_get_functiondef(_target);
      _definition := pg_catalog.replace(_definition, '5808f41e-e9e2-447a-967e-6973aebcc3a1', '6f08f497-8037-457d-adab-7e5c78248aa0');
      EXECUTE _definition;
    ELSIF _md5 <> _r5833_md5_prev[_i] THEN
      RAISE EXCEPTION 'R5_8_34_ROLLBACK_UNEXPECTED_PIN_STATE: % md5=%', _target, _md5 USING ERRCODE = '55000';
    END IF;
    SELECT pg_catalog.md5(p.prosrc) INTO STRICT _md5 FROM pg_catalog.pg_proc p WHERE p.oid = _target;
    IF _md5 IS DISTINCT FROM _r5833_md5_prev[_i] THEN
      RAISE EXCEPTION 'R5_8_34_ROLLBACK_POSTCONDITION_INVALID: % md5=%', _target, _md5 USING ERRCODE = '55000';
    END IF;
  END LOOP;
  COMMENT ON FUNCTION public.record_parser_runtime_attestation(text,jsonb,text,text,jsonb,timestamptz,text)
    IS 'R5.8.33 re-pinned recorder: Railway deployment 6f08f497-8037-457d-adab-7e5c78248aa0 (controlled release of d8d76880, Server Parser 2.0), demoparser2 0.42.2, semantic git:d8d768802cebb1773fec82451e33229ba9ed2f0c, build git:d8d768802cebb1773fec82451e33229ba9ed2f0c, parser.py blob 56eabe888484f20ab76d3b2c840bf74954357ea9, adapter.py blob b95b430f3783e7f637c8321eff0f86618a1525a6, raw_evidence.py blob cdf8df739470498075eb1175e71902862ef856d4, settings.py blob 8bcadce307bb39895965fa7583fc272e2763b39d, approved workflow blob f5e8ffb19d03dca410591f8d2fd38dc47a3ca485.';
  COMMENT ON FUNCTION public.assert_verified_parser_provenance(uuid)
    IS 'R5.8.33 re-pinned provenance assertion: Railway deployment 6f08f497-8037-457d-adab-7e5c78248aa0, demoparser2 0.42.2, semantic git:d8d768802cebb1773fec82451e33229ba9ed2f0c, build git:d8d768802cebb1773fec82451e33229ba9ed2f0c, approved workflow blob f5e8ffb19d03dca410591f8d2fd38dc47a3ca485.';
END;
$r5834rollback$;
