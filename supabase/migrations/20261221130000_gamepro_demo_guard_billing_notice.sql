-- Missão 3.0 (2026-12-21) — CS2 INSIGHTS. Additive. Owner authorization: section 1.4 of the mission.
--
-- 1) Demo processing protected IN THE DATABASE. The three entry points of the pipeline
--    (reserve_demo_upload, enqueue_demo_job, retry_demo_job) become thin guards in front of the original
--    functions, which are renamed (bodies untouched, byte for byte) and closed to every API role, so a direct
--    SQL call cannot skip the check. The frozen /upload TypeScript files, the parser and the Railway worker
--    are not changed.
--    Rule (public.insights_upload_ok_for):
--      - mode 'open'              → allowed (today's behaviour, unchanged);
--      - admin / admin_master     → allowed;
--      - mode 'gamepro'           → only with cs2pro:all_access ACTIVE and no billing notice. Grace period,
--                                   payment declined, past due, unpaid and disputes block NEW demos.
--    Transition policy: jobs already in the queue when the guard starts blocking are processed normally (the
--    worker only claims queued jobs and is not changed); a new reservation, enqueue or retry is refused with
--    PASS_REQUIRED (42501). Existing demos, matches and reports are never deleted.
--
-- 2) Billing notice from the GamePro Core stored with the entitlements snapshot (global payment popup), and
--    sign-out on effective cancellation (paid access gone, no billing notice) when insights_mode = 'gamepro'.
--    In 'open' mode nothing changes.

-- ── 2. snapshot with billing notice ───────────────────────────────────────────────────────────────────────
ALTER TABLE public.gamepro_entitlements ADD COLUMN IF NOT EXISTS billing jsonb
  CHECK (billing IS NULL OR (jsonb_typeof(billing) = 'object'
         AND billing->>'kind' IN ('payment_declined', 'grace', 'past_due', 'dispute')));
-- Subscription summary for the "Seu Passe" card (plan, status, amount, cycle, renewal, last charges).
ALTER TABLE public.gamepro_entitlements ADD COLUMN IF NOT EXISTS subscription jsonb
  CHECK (subscription IS NULL OR (jsonb_typeof(subscription) = 'object' AND pg_column_size(subscription) < 8192));

CREATE OR REPLACE FUNCTION public.gamepro_entitlements_event(_subject text, _data jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  _uid uuid;
  _version bigint;
  _ents jsonb;
  _billing jsonb;
  _subscription jsonb;
  _had_paid boolean;
  _has_paid boolean;
  _done int;
  _signed_out int := 0;
BEGIN
  IF _subject IS NULL OR _subject = '' THEN RAISE EXCEPTION 'SUBJECT_REQUIRED' USING ERRCODE = '22023'; END IF;
  IF coalesce(_data->>'version', '') !~ '^[0-9]{1,19}$' THEN RETURN jsonb_build_object('result', 'invalid'); END IF;
  _version := (_data->>'version')::bigint;
  _ents := CASE WHEN jsonb_typeof(_data->'entitlements') = 'array' THEN _data->'entitlements' END;
  IF _ents IS NULL OR jsonb_array_length(_ents) > 50 THEN RETURN jsonb_build_object('result', 'invalid'); END IF;
  _billing := CASE
    WHEN jsonb_typeof(_data->'billing') = 'object'
         AND _data->'billing'->>'kind' IN ('payment_declined', 'grace', 'past_due', 'dispute')
      THEN jsonb_build_object('kind', _data->'billing'->>'kind', 'grace_until', _data->'billing'->>'grace_until')
  END;
  _subscription := CASE
    WHEN jsonb_typeof(_data->'subscription') = 'object' AND pg_column_size(_data->'subscription') < 8192
      THEN _data->'subscription'
  END;
  SELECT user_id INTO _uid FROM public.gamepro_user_ids_by_subject(_subject) LIMIT 1;
  IF _uid IS NULL THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  SELECT EXISTS (SELECT 1 FROM public.gamepro_entitlements g, jsonb_array_elements(g.entitlements) e
                  WHERE g.user_id = _uid AND e->>'app' = 'cs2pro' AND e->>'status' IN ('active', 'grace'))
    INTO _had_paid;
  INSERT INTO public.gamepro_entitlements AS g (user_id, version, entitlements, billing, subscription, updated_at)
  VALUES (_uid, _version, _ents, _billing, _subscription, now())
  ON CONFLICT (user_id) DO UPDATE
    SET version = excluded.version, entitlements = excluded.entitlements, billing = excluded.billing,
        subscription = excluded.subscription, updated_at = now()
    WHERE g.version < excluded.version;
  GET DIAGNOSTICS _done = ROW_COUNT;
  IF _done = 0 THEN RETURN jsonb_build_object('result', 'stale'); END IF;
  SELECT EXISTS (SELECT 1 FROM jsonb_array_elements(_ents) e
                  WHERE e->>'app' = 'cs2pro' AND e->>'status' IN ('active', 'grace'))
    INTO _has_paid;
  IF _had_paid AND NOT _has_paid AND _billing IS NULL AND public.insights_mode() = 'gamepro'
     AND NOT public.has_role(_uid, 'admin'::public.app_role) AND NOT public.is_admin_master(_uid) THEN
    DELETE FROM auth.sessions WHERE user_id = _uid;
    GET DIAGNOSTICS _signed_out = ROW_COUNT;
  END IF;
  RETURN jsonb_build_object('result', 'updated', 'signed_out', _signed_out);
END $$;
REVOKE EXECUTE ON FUNCTION public.gamepro_entitlements_event(text, jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamepro_entitlements_event(text, jsonb) TO service_role;

-- ── 1. demo guard ─────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.insights_upload_ok_for(_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT _uid IS NOT NULL AND (
    public.insights_mode() = 'open'
    OR public.has_role(_uid, 'admin'::public.app_role)
    OR public.is_admin_master(_uid)
    OR EXISTS (
      SELECT 1 FROM public.gamepro_entitlements g, jsonb_array_elements(g.entitlements) x
       WHERE g.user_id = _uid AND g.billing IS NULL
         AND x->>'app' = 'cs2pro' AND x->>'entitlement' = 'all_access' AND x->>'status' = 'active'));
$$;
REVOKE EXECUTE ON FUNCTION public.insights_upload_ok_for(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.insights_upload_ok_for(uuid) TO service_role;

-- The UI reads its own state (billing notice, mode, whether new demos are allowed).
CREATE OR REPLACE FUNCTION public.my_gamepro_access()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'active', coalesce(jsonb_array_length(g.entitlements) > 0, false),
    'entitlements', coalesce(g.entitlements, '[]'::jsonb),
    'billing', g.billing,
    'subscription', g.subscription,
    'mode', public.insights_mode(),
    'upload_ok', public.insights_upload_ok_for((SELECT auth.uid())),
    'updated_at', g.updated_at)
  FROM (SELECT 1) one
  LEFT JOIN public.gamepro_entitlements g ON g.user_id = (SELECT auth.uid());
$$;
REVOKE EXECUTE ON FUNCTION public.my_gamepro_access() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_gamepro_access() TO authenticated;

-- Original bodies keep running exactly as before, behind the guard. Idempotent: rename only once.
DO $$
BEGIN
  IF to_regprocedure('public.reserve_demo_upload_unguarded(uuid,uuid,text,bigint,text)') IS NULL THEN
    ALTER FUNCTION public.reserve_demo_upload(uuid, uuid, text, bigint, text) RENAME TO reserve_demo_upload_unguarded;
  END IF;
  IF to_regprocedure('public.enqueue_demo_job_unguarded(uuid,uuid)') IS NULL THEN
    ALTER FUNCTION public.enqueue_demo_job(uuid, uuid) RENAME TO enqueue_demo_job_unguarded;
  END IF;
  IF to_regprocedure('public.retry_demo_job_unguarded(uuid,uuid,boolean,text)') IS NULL THEN
    ALTER FUNCTION public.retry_demo_job(uuid, uuid, boolean, text) RENAME TO retry_demo_job_unguarded;
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.reserve_demo_upload_unguarded(uuid, uuid, text, bigint, text)
  FROM public, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.enqueue_demo_job_unguarded(uuid, uuid)
  FROM public, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.retry_demo_job_unguarded(uuid, uuid, boolean, text)
  FROM public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.reserve_demo_upload(_user_id uuid, _upload_id uuid, _file_name text,
  _file_size bigint, _demo_sha256 text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.insights_upload_ok_for(_user_id) THEN
    RAISE EXCEPTION 'PASS_REQUIRED' USING ERRCODE = '42501';
  END IF;
  RETURN public.reserve_demo_upload_unguarded(_user_id, _upload_id, _file_name, _file_size, _demo_sha256);
END $$;

CREATE OR REPLACE FUNCTION public.enqueue_demo_job(_upload_id uuid, _user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.insights_upload_ok_for(_user_id) THEN
    RAISE EXCEPTION 'PASS_REQUIRED' USING ERRCODE = '42501';
  END IF;
  RETURN public.enqueue_demo_job_unguarded(_upload_id, _user_id);
END $$;

CREATE OR REPLACE FUNCTION public.retry_demo_job(_job_id uuid, _user_id uuid,
  _allow_permanent boolean DEFAULT false, _reason text DEFAULT 'user_retry'::text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- 'admin_e2e' is the admin_master support retry (pipeline-admin.functions.ts, requireMaster, server only).
  IF _reason IS DISTINCT FROM 'admin_e2e' AND NOT public.insights_upload_ok_for(_user_id) THEN
    RAISE EXCEPTION 'PASS_REQUIRED' USING ERRCODE = '42501';
  END IF;
  RETURN public.retry_demo_job_unguarded(_job_id, _user_id, _allow_permanent, _reason);
END $$;

-- Same exposure as the originals had: server side only (service_role).
REVOKE EXECUTE ON FUNCTION public.reserve_demo_upload(uuid, uuid, text, bigint, text) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enqueue_demo_job(uuid, uuid) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.retry_demo_job(uuid, uuid, boolean, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_demo_upload(uuid, uuid, text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_demo_job(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.retry_demo_job(uuid, uuid, boolean, text) TO service_role;
