-- R5.8.33 rollback. Use only with explicit release-owner authorization.
-- Restores the exact R5.8.32 recorder and provenance-assertion bodies (deployment c372485e,
-- semantic = build = 4f7466ec, parser.py blob 0a039253, raw_evidence.py blob 3890313e) and the
-- R5.8.32 comments. Both releases have semantic = build, so every commit occurrence maps back one to one.
-- It touches no row, grant, owner, trigger or index; any other state fails closed.
-- Roll the Railway worker back to deployment c372485e (and the service source to 4f7466ec) with this file,
-- and the three app values back to 4f7466ec448ed5736ca337224890cd56aae10b85.
DO $r5833rollback$
DECLARE
  _targets constant regprocedure[] := ARRAY[
    'public.record_parser_runtime_attestation(text,jsonb,text,text,jsonb,timestamptz,text)'::regprocedure,
    'public.assert_verified_parser_provenance(uuid)'::regprocedure
  ];
  _r5832_md5 constant text[] := ARRAY['e477fc605fa2de200f15e956713cdaf3', 'dd1f25ccd089798dc27599106307825d'];
  _r5833_md5 constant text[] := ARRAY['fe6ac66390d7cce23d088d22596232f0', '3dbe4241184fddc8bd728fa55cbcbc2d'];
  _i integer;
  _target regprocedure;
  _definition text;
  _md5 text;
BEGIN
  FOR _i IN 1 .. pg_catalog.array_length(_targets, 1) LOOP
    _target := _targets[_i];
    SELECT pg_catalog.md5(p.prosrc) INTO STRICT _md5 FROM pg_catalog.pg_proc p WHERE p.oid = _target;
    IF _md5 = _r5833_md5[_i] THEN
      _definition := pg_catalog.pg_get_functiondef(_target);
      _definition := pg_catalog.replace(_definition, '6f08f497-8037-457d-adab-7e5c78248aa0', 'c372485e-b6b4-4209-8c6b-c4d16678b52d');
      _definition := pg_catalog.replace(_definition, 'd8d768802cebb1773fec82451e33229ba9ed2f0c', '4f7466ec448ed5736ca337224890cd56aae10b85');
      _definition := pg_catalog.replace(_definition, '56eabe888484f20ab76d3b2c840bf74954357ea9', '0a039253f2425af661c2830d1aa06f4cd67c3e76');
      _definition := pg_catalog.replace(_definition, 'cdf8df739470498075eb1175e71902862ef856d4', '3890313eb4855fc58f9636d9688309e3356790b7');
      EXECUTE _definition;
    ELSIF _md5 <> _r5832_md5[_i] THEN
      RAISE EXCEPTION 'R5_8_33_ROLLBACK_UNEXPECTED_PIN_STATE: % md5=%', _target, _md5 USING ERRCODE = '55000';
    END IF;
    SELECT pg_catalog.md5(p.prosrc) INTO STRICT _md5 FROM pg_catalog.pg_proc p WHERE p.oid = _target;
    IF _md5 IS DISTINCT FROM _r5832_md5[_i] THEN
      RAISE EXCEPTION 'R5_8_33_ROLLBACK_POSTCONDITION_INVALID: % md5=%', _target, _md5 USING ERRCODE = '55000';
    END IF;
  END LOOP;
  COMMENT ON FUNCTION public.record_parser_runtime_attestation(text,jsonb,text,text,jsonb,timestamptz,text)
    IS 'R5.8.32 re-pinned recorder: Railway deployment c372485e-b6b4-4209-8c6b-c4d16678b52d (controlled release of 4f7466ec), demoparser2 0.42.2, semantic git:4f7466ec448ed5736ca337224890cd56aae10b85, build git:4f7466ec448ed5736ca337224890cd56aae10b85, parser.py blob 0a039253f2425af661c2830d1aa06f4cd67c3e76, adapter.py blob b95b430f3783e7f637c8321eff0f86618a1525a6, raw_evidence.py blob 3890313eb4855fc58f9636d9688309e3356790b7, settings.py blob 8bcadce307bb39895965fa7583fc272e2763b39d, approved workflow blob f5e8ffb19d03dca410591f8d2fd38dc47a3ca485.';
  COMMENT ON FUNCTION public.assert_verified_parser_provenance(uuid)
    IS 'R5.8.32 re-pinned provenance assertion: Railway deployment c372485e-b6b4-4209-8c6b-c4d16678b52d, demoparser2 0.42.2, semantic git:4f7466ec448ed5736ca337224890cd56aae10b85, build git:4f7466ec448ed5736ca337224890cd56aae10b85, approved workflow blob f5e8ffb19d03dca410591f8d2fd38dc47a3ca485.';
END;
$r5833rollback$;
