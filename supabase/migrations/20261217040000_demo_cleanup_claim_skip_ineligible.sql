-- W3 (17/12/2026): the demo cleanup starved.
--
-- claim_demo_cleanup_jobs took the `_limit` OLDEST expired jobs and only then asked the deletion
-- gate about each one. The scheduler calls it with _limit = 10, and the ten oldest expired jobs in
-- cs2pro are permanently ineligible (1 RAW_ADMISSION_INCOMPLETE + 9 CANONICAL_PERSISTENCE_INCOMPLETE),
-- so every run returned 0 claims while 29 jobs were ELIGIBLE (evaluate_demo_deletion_gate). No demo
-- was ever deleted, including new ones after their 6 h retention.
--
-- Fix: scan past ineligible candidates (bounded) and stop once `_limit` jobs are claimed. The gate,
-- the claim columns, the ordering and the grants are unchanged. Not destructive.
CREATE OR REPLACE FUNCTION public.claim_demo_cleanup_jobs(_limit integer DEFAULT 25, _claim_seconds integer DEFAULT 300)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE
  _candidate record; _gate jsonb; _token uuid; _items jsonb := '[]'::jsonb; _claimed integer := 0;
  _wanted integer := LEAST(GREATEST(COALESCE(_limit, 25), 1), 100);
  -- Bounded scan: at most 20 candidates per wanted claim, never more than 1000 rows per call.
  _scan integer := LEAST(LEAST(GREATEST(COALESCE(_limit, 25), 1), 100) * 20, 1000);
BEGIN
  FOR _candidate IN SELECT j.id FROM public.demo_jobs j
    WHERE j.status IN ('processed','failed','blocked_raw_audit','cancelled')
      AND j.storage_delete_verified_at IS NULL AND j.retain_until IS NOT NULL AND j.retain_until <= now()
      AND (j.cleanup_claim_token IS NULL OR j.cleanup_claim_expires_at <= now())
    ORDER BY j.retain_until, j.id FOR UPDATE SKIP LOCKED
    LIMIT _scan
  LOOP
    EXIT WHEN _claimed >= _wanted;
    _gate := public.evaluate_demo_deletion_gate(_candidate.id);
    IF COALESCE((_gate->>'eligible')::boolean, false) THEN
      _token := gen_random_uuid();
      UPDATE public.demo_jobs SET cleanup_claim_token=_token, cleanup_claimed_at=now(),
        cleanup_claim_expires_at=now()+make_interval(secs=>LEAST(GREATEST(COALESCE(_claim_seconds,300),60),900)),
        storage_delete_attempted_at=now(), last_cleanup_attempt_at=now(), cleanup_attempt_count=cleanup_attempt_count+1,
        deletion_reason=CASE WHEN storage_deleted_at IS NOT NULL THEN 'metadata_mismatch' WHEN status='cancelled' THEN 'cancelled' ELSE 'retention_expired' END,
        cleanup_error=CASE WHEN storage_deleted_at IS NOT NULL THEN 'DELETION_METADATA_MISMATCH' ELSE NULL END, updated_at=now()
      WHERE id=_candidate.id AND storage_delete_verified_at IS NULL
        AND (cleanup_claim_token IS NULL OR cleanup_claim_expires_at <= now());
      IF FOUND THEN
        _items := _items || jsonb_build_array(jsonb_build_object(
          'job_id',_gate->>'job_id','upload_id',_gate->>'upload_id','user_id',_gate->>'user_id',
          'storage_path',_gate->>'storage_path','claim_token',_token,
          'metadata_mismatch',COALESCE((_gate->>'metadata_mismatch')::boolean,false)));
        _claimed := _claimed + 1;
      END IF;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('claimed', _claimed, 'items', _items);
END; $function$;

REVOKE ALL ON FUNCTION public.claim_demo_cleanup_jobs(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_demo_cleanup_jobs(integer, integer) TO service_role;
