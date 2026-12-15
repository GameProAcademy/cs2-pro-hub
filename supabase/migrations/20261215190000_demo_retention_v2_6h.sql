-- Demo retention v2 (owner decision, 2026-12-15, infrastructure migration mission §4):
-- a successfully processed original DEM is kept at most 6 hours after the successful completion
-- (finished_at, UTC) and then enters the EXISTING G.6 verified-delete protocol. No parallel mechanism:
-- the claim (FOR UPDATE SKIP LOCKED + claim token), the gate, Storage absence verification and
-- finish/fail RPCs stay exactly as they are. Only three things change:
--   1. guard_demo_retention_lifecycle: processed -> finished_at + 6 hours, policy demo-retention-v2.
--   2. evaluate_demo_deletion_gate: explicit bound for a processed job whose RAW admission or
--      Canonical persistence is still incomplete — kept for review up to the failure window
--      (72 hours after finished_at), then eligible with reason ELIGIBLE_INCOMPLETE_HARD_LIMIT,
--      so no integrity gate can hold a DEM indefinitely. Failed/blocked/cancelled are unchanged.
--   3. get_demo_cleanup_authority: execution enabled.
-- Only the DEM object is deleted; matches, metrics, RAW evidence, Canonical data and the job/upload
-- rows (with hashes) are never touched by this protocol.

BEGIN;

-- v1 rows stay valid as history; v2 is the live policy.
ALTER TABLE public.demo_jobs DROP CONSTRAINT IF EXISTS demo_jobs_retention_policy_version_check;
ALTER TABLE public.demo_jobs ADD CONSTRAINT demo_jobs_retention_policy_version_check
  CHECK (retention_policy_version IS NULL
         OR retention_policy_version IN ('demo-retention-v1', 'demo-retention-v2'));

CREATE OR REPLACE FUNCTION public.guard_demo_retention_lifecycle()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE _active boolean := NEW.status IN ('pending','processing','cancel_requested');
BEGIN
  IF TG_OP = 'UPDATE' AND _active AND OLD.status IN ('processed','failed','blocked_raw_audit','cancelled') THEN
    IF OLD.storage_delete_verified_at IS NOT NULL THEN RAISE EXCEPTION 'DEMO_EXPIRED' USING ERRCODE = '55000'; END IF;
    IF OLD.cleanup_claim_token IS NOT NULL AND OLD.cleanup_claim_expires_at > now() THEN
      RAISE EXCEPTION 'DEMO_CLEANUP_IN_PROGRESS' USING ERRCODE = '55000';
    END IF;
  END IF;
  IF _active THEN
    NEW.retain_until := NULL; NEW.retention_policy_version := NULL;
    NEW.cleanup_claim_token := NULL; NEW.cleanup_claimed_at := NULL; NEW.cleanup_claim_expires_at := NULL;
    NEW.deletion_reason := NULL;
    IF NEW.storage_delete_verified_at IS NULL AND NEW.storage_deleted_at IS NULL THEN NEW.cleanup_error := NULL; END IF;
  ELSIF NEW.status = 'processed' THEN
    NEW.finished_at := COALESCE(NEW.finished_at, now());
    NEW.retain_until := NEW.finished_at + interval '6 hours';
    NEW.retention_policy_version := 'demo-retention-v2';
  ELSIF NEW.status IN ('failed','blocked_raw_audit') THEN
    NEW.finished_at := COALESCE(NEW.finished_at, now());
    NEW.retain_until := NEW.finished_at + interval '72 hours';
    NEW.retention_policy_version := 'demo-retention-v2';
  ELSIF NEW.status = 'cancelled' THEN
    NEW.finished_at := COALESCE(NEW.finished_at, now());
    NEW.retain_until := NEW.finished_at;
    NEW.retention_policy_version := 'demo-retention-v2';
  END IF;
  RETURN NEW;
END; $function$;

CREATE OR REPLACE FUNCTION public.evaluate_demo_deletion_gate(_job_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE
  _job public.demo_jobs%ROWTYPE; _upload public.uploads%ROWTYPE; _expected_path text;
  _raw_ready boolean := false; _canonical_ready boolean := false; _reason text := 'ELIGIBLE';
BEGIN
  SELECT * INTO _job FROM public.demo_jobs WHERE id = _job_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('eligible', false, 'reason', 'JOB_NOT_FOUND'); END IF;
  SELECT * INTO _upload FROM public.uploads WHERE id = _job.upload_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('eligible', false, 'reason', 'UPLOAD_NOT_FOUND'); END IF;
  _expected_path := _job.user_id::text || '/' || _job.upload_id::text || '.dem';
  IF _job.storage_path IS NULL OR _upload.storage_path IS NULL THEN _reason := 'STORAGE_PATH_MISSING';
  ELSIF _job.storage_path <> _expected_path OR _upload.storage_path <> _expected_path OR _upload.user_id <> _job.user_id THEN
    _reason := 'PATH_OWNERSHIP_MISMATCH';
  ELSIF _job.storage_delete_verified_at IS NOT NULL THEN _reason := 'ALREADY_VERIFIED';
  ELSIF _job.status NOT IN ('processed','failed','blocked_raw_audit','cancelled') THEN _reason := 'JOB_NOT_TERMINAL';
  ELSIF _job.worker_id IS NOT NULL OR (_job.lease_expires_at IS NOT NULL AND _job.lease_expires_at > now()) THEN
    _reason := 'ACTIVE_WORKER_OR_LEASE';
  ELSIF _job.cleanup_claim_token IS NOT NULL AND _job.cleanup_claim_expires_at > now() THEN _reason := 'CLEANUP_ALREADY_CLAIMED';
  ELSIF _job.retain_until IS NULL THEN _reason := 'RETENTION_MISSING';
  ELSIF _job.retain_until > now() THEN _reason := 'RETENTION_ACTIVE';
  ELSIF _job.status = 'processed' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.raw_demo_evidence_reports r
       WHERE r.job_id = _job.id AND r.approved_for_canonical = true AND r.raw_audit_status = 'APPROVED'
    ) OR EXISTS (
      SELECT 1 FROM public.raw_evidence_artifacts a
       WHERE a.job_id = _job.id AND a.upload_id = _job.upload_id AND a.status = 'ready' AND a.raw_status = 'ready'
         AND a.audit_status = 'approved' AND a.root_digest IS NOT NULL
    ) INTO _raw_ready;
    SELECT EXISTS (
      SELECT 1 FROM public.match_sources ms
       WHERE ms.upload_id = _job.upload_id AND ms.source = 'demo' AND ms.match_id = _job.match_id
    ) INTO _canonical_ready;
    IF NOT _raw_ready OR _job.match_id IS NULL OR NOT _canonical_ready THEN
      -- Explicit bound (v2): incomplete persistence is held for review only up to the failure window.
      IF _job.finished_at IS NOT NULL AND _job.finished_at + interval '72 hours' <= now() THEN
        _reason := 'ELIGIBLE_INCOMPLETE_HARD_LIMIT';
      ELSIF NOT _raw_ready THEN _reason := 'RAW_ADMISSION_INCOMPLETE';
      ELSE _reason := 'CANONICAL_PERSISTENCE_INCOMPLETE';
      END IF;
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'eligible', _reason IN ('ELIGIBLE','ELIGIBLE_INCOMPLETE_HARD_LIMIT'), 'reason', _reason,
    'job_id', _job.id, 'upload_id', _job.upload_id, 'user_id', _job.user_id, 'storage_path', _job.storage_path,
    'metadata_mismatch', _job.storage_deleted_at IS NOT NULL AND _job.storage_delete_verified_at IS NULL
  );
END; $function$;

CREATE OR REPLACE FUNCTION public.get_demo_cleanup_authority()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'authority', 'G6_VERIFIED_DELETE_ONLY',
    'execution_enabled', true,
    'legacy_cleanup_disabled', true,
    'retention_policy_version', 'demo-retention-v2'
  );
$function$;

REVOKE ALL ON FUNCTION public.evaluate_demo_deletion_gate(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_demo_deletion_gate(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.get_demo_cleanup_authority() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_demo_cleanup_authority() TO service_role;
REVOKE ALL ON FUNCTION public.guard_demo_retention_lifecycle() FROM PUBLIC, anon, authenticated;

-- Re-stamp not-yet-deleted terminal jobs: touching retain_until fires demo_jobs_retention_lifecycle,
-- which recomputes it from finished_at (status unchanged), so existing demos follow v2
-- (owner: apply to the existing test demos too). No status change, so no queue dispatch.
UPDATE public.demo_jobs
   SET retain_until = retain_until
 WHERE status IN ('processed','failed','blocked_raw_audit','cancelled')
   AND storage_delete_verified_at IS NULL;

COMMIT;
