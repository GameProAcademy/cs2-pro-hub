-- CS2 PRO TIMES — hardening (2026-12-09).
-- An admin master must not decide on his own team: he cannot approve/reject/ask changes on his
-- own team request, nor suspend/reactivate/unblock a team he is a member of. Only these two
-- functions change (same signatures, same grants); no table, policy or data change.
-- Rollback: re-run the two function bodies from 20261208100000_team_t1_foundation.sql.

CREATE OR REPLACE FUNCTION public.admin_decide_team_request(
  _request_id uuid, _decision text, _reason text)
RETURNS public.team_feature_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.team_feature_requests; _new text;
BEGIN
  PERFORM public.team_require_admin_master();
  _new := CASE _decision WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected'
                         WHEN 'changes' THEN 'changes_requested' ELSE NULL END;
  IF _new IS NULL THEN RAISE EXCEPTION 'TEAM_BAD_DECISION' USING ERRCODE = '22023'; END IF;
  IF _new <> 'approved' AND coalesce(btrim(_reason), '') = '' THEN
    RAISE EXCEPTION 'TEAM_REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO _r FROM public.team_feature_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TEAM_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF _r.status <> 'pending' THEN RAISE EXCEPTION 'TEAM_REQUEST_NOT_PENDING' USING ERRCODE = 'P0001'; END IF;
  -- no self-decision: an admin master never approves (or rejects) his own team request
  IF _r.user_id = auth.uid() THEN RAISE EXCEPTION 'TEAM_SELF_DECISION' USING ERRCODE = '42501'; END IF;
  UPDATE public.team_feature_requests SET status = _new, decision_reason = nullif(btrim(_reason), ''),
         decided_by = auth.uid(), decided_at = now(), updated_at = now()
   WHERE id = _request_id RETURNING * INTO _r;
  PERFORM public.team_log_admin(NULL, _request_id, 'admin_master', 'request_' || _new, _reason,
    jsonb_build_object('status','pending'), jsonb_build_object('status', _new));
  RETURN _r;
END $$;

CREATE OR REPLACE FUNCTION public.admin_set_team_state(
  _team_id uuid, _action text, _reason text)
RETURNS public.teams LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams; _before jsonb;
BEGIN
  PERFORM public.team_require_admin_master();
  IF coalesce(btrim(_reason), '') = '' THEN RAISE EXCEPTION 'TEAM_REASON_REQUIRED' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _t FROM public.teams WHERE id = _team_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TEAM_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  -- no self-decision: an admin master never moderates a team he belongs to
  IF EXISTS (SELECT 1 FROM public.team_members m WHERE m.team_id = _team_id AND m.user_id = auth.uid()
                AND m.left_at IS NULL) THEN
    RAISE EXCEPTION 'TEAM_SELF_DECISION' USING ERRCODE = '42501';
  END IF;
  _before := jsonb_build_object('status', _t.status, 'publish_blocked', _t.publish_blocked,
                                'recruiting_blocked', _t.recruiting_blocked);
  IF _action = 'suspend' THEN
    IF _t.status <> 'active' THEN RAISE EXCEPTION 'TEAM_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
    UPDATE public.teams SET status = 'suspended', suspended_at = now(), suspended_reason = _reason,
           updated_at = now() WHERE id = _team_id RETURNING * INTO _t;
  ELSIF _action = 'reactivate' THEN
    IF _t.status <> 'suspended' THEN RAISE EXCEPTION 'TEAM_NOT_SUSPENDED' USING ERRCODE = 'P0001'; END IF;
    UPDATE public.teams SET status = 'active', suspended_at = NULL, suspended_reason = NULL,
           updated_at = now() WHERE id = _team_id RETURNING * INTO _t;
  ELSIF _action IN ('block_publish','unblock_publish') THEN
    UPDATE public.teams SET publish_blocked = (_action = 'block_publish'), updated_at = now()
     WHERE id = _team_id RETURNING * INTO _t;
  ELSIF _action IN ('block_recruiting','unblock_recruiting') THEN
    UPDATE public.teams SET recruiting_blocked = (_action = 'block_recruiting'),
           recruiting = CASE WHEN _action = 'block_recruiting' THEN false ELSE recruiting END,
           updated_at = now() WHERE id = _team_id RETURNING * INTO _t;
  ELSE
    RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023';
  END IF;
  PERFORM public.team_log_admin(_team_id, NULL, 'admin_master', _action, _reason, _before,
    jsonb_build_object('status', _t.status, 'publish_blocked', _t.publish_blocked,
                       'recruiting_blocked', _t.recruiting_blocked));
  RETURN _t;
END $$;
