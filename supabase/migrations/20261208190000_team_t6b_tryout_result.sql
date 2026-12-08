-- CS2 PRO TIMES — T6b (plan §6.7): tryout carries the evaluated role and a result
-- (pending / approved / rejected). Approving never changes the roster: it issues an entry
-- invite that the player accepts (with consent), exactly like an accepted application.

ALTER TABLE public.team_tryouts
  ADD COLUMN IF NOT EXISTS role text NULL
    CHECK (role IS NULL OR role IN ('igl','awp','entry','support','lurker','anchor','rifle','coach')),
  ADD COLUMN IF NOT EXISTS result text NOT NULL DEFAULT 'pending'
    CHECK (result IN ('pending','approved','rejected')),
  ADD COLUMN IF NOT EXISTS invite_id uuid NULL REFERENCES public.team_invites(id) ON DELETE SET NULL;

DROP FUNCTION IF EXISTS public.schedule_team_tryout(uuid, text, timestamptz, uuid, text);
CREATE OR REPLACE FUNCTION public.schedule_team_tryout(_team_id uuid, _public_id text, _at timestamptz,
  _application_id uuid, _notes text, _role text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid uuid; _id uuid; _n int; _r text := _role;
BEGIN
  IF NOT public.team_can(_team_id, 'manage_applications') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.teams WHERE id = _team_id AND status = 'active') THEN
    RAISE EXCEPTION 'TEAM_NOT_ACTIVE' USING ERRCODE = 'P0001';
  END IF;
  IF _at < now() - interval '1 hour' OR _at > now() + interval '60 days' THEN
    RAISE EXCEPTION 'TEAM_BAD_TRYOUT_DATE' USING ERRCODE = '22023';
  END IF;
  IF _application_id IS NOT NULL THEN
    SELECT applicant_user_id, coalesce(_r, role) INTO _uid, _r FROM public.team_applications
     WHERE id = _application_id AND team_id = _team_id
       AND status IN ('sent','viewed','in_review','tryout_invited');
    IF _uid IS NULL THEN RAISE EXCEPTION 'TEAM_APPLICATION_CLOSED' USING ERRCODE = 'P0001'; END IF;
    UPDATE public.team_applications SET status = 'tryout_invited', decided_by = auth.uid(), updated_at = now()
     WHERE id = _application_id;
  ELSE
    _uid := public.team_scout_target(_team_id, _public_id);
  END IF;
  SELECT count(*) INTO _n FROM public.team_tryouts
   WHERE team_id = _team_id AND status = 'scheduled' AND scheduled_at > now();
  IF _n >= 20 THEN RAISE EXCEPTION 'TEAM_TRYOUT_LIMIT' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.team_tryouts (team_id, user_id, application_id, scheduled_at, notes, created_by, role)
  VALUES (_team_id, _uid, _application_id, _at, left(coalesce(_notes, ''), 1000), auth.uid(), _r)
  RETURNING id INTO _id;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.set_team_tryout_result(_tryout_id uuid, _result text, _notes text)
RETURNS public.team_tryouts LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.team_tryouts; _inv uuid;
BEGIN
  SELECT * INTO _t FROM public.team_tryouts WHERE id = _tryout_id FOR UPDATE;
  IF NOT FOUND OR NOT public.team_can(_t.team_id, 'manage_applications') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF _result NOT IN ('pending','approved','rejected') THEN
    RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023';
  END IF;
  IF _t.result = 'approved' AND _result <> 'approved' AND _t.invite_id IS NOT NULL THEN
    RAISE EXCEPTION 'TEAM_TRYOUT_DECIDED' USING ERRCODE = 'P0001';
  END IF;
  IF _result = 'approved' AND _t.invite_id IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.teams WHERE id = _t.team_id AND status = 'active') THEN
      RAISE EXCEPTION 'TEAM_NOT_ACTIVE' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.team_invites (team_id, invited_by, channel, target_user_id, intended_role)
    VALUES (_t.team_id, auth.uid(), 'public_id', _t.user_id,
            CASE WHEN _t.role = 'coach' THEN 'coach' ELSE 'player' END)
    ON CONFLICT DO NOTHING
    RETURNING id INTO _inv;
    IF _inv IS NULL THEN
      SELECT id INTO _inv FROM public.team_invites
       WHERE team_id = _t.team_id AND target_user_id = _t.user_id AND status = 'pending';
    END IF;
    IF _t.application_id IS NOT NULL THEN
      UPDATE public.team_applications SET status = 'accepted', decided_by = auth.uid(),
             invite_id = coalesce(_inv, invite_id), updated_at = now()
       WHERE id = _t.application_id AND status IN ('sent','viewed','in_review','tryout_invited');
    END IF;
  END IF;
  UPDATE public.team_tryouts SET result = _result,
         status = CASE WHEN _result <> 'pending' AND status = 'scheduled' THEN 'done' ELSE status END,
         notes = left(coalesce(_notes, notes), 1000), invite_id = coalesce(_inv, invite_id), updated_at = now()
   WHERE id = _tryout_id RETURNING * INTO _t;
  RETURN _t;
END $$;

-- T5 fix: accepting an application links an already pending invite (ON CONFLICT left it NULL).
CREATE OR REPLACE FUNCTION public.decide_team_application(_application_id uuid, _status text, _note text)
RETURNS public.team_applications LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _a public.team_applications; _inv uuid;
BEGIN
  SELECT * INTO _a FROM public.team_applications WHERE id = _application_id FOR UPDATE;
  IF NOT FOUND OR NOT public.team_can(_a.team_id, 'manage_applications') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF _status NOT IN ('viewed','in_review','tryout_invited','rejected','accepted') THEN
    RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023';
  END IF;
  IF _a.status NOT IN ('sent','viewed','in_review','tryout_invited') THEN
    RAISE EXCEPTION 'TEAM_APPLICATION_CLOSED' USING ERRCODE = 'P0001';
  END IF;
  IF _a.expires_at <= now() AND _status <> 'rejected' THEN
    UPDATE public.team_applications SET status = 'expired', updated_at = now() WHERE id = _a.id;
    RAISE EXCEPTION 'TEAM_APPLICATION_CLOSED' USING ERRCODE = 'P0001';
  END IF;
  IF _status = 'accepted' THEN
    IF NOT EXISTS (SELECT 1 FROM public.teams WHERE id = _a.team_id AND status = 'active') THEN
      RAISE EXCEPTION 'TEAM_NOT_ACTIVE' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.team_invites (team_id, invited_by, channel, target_user_id, intended_role)
    VALUES (_a.team_id, auth.uid(), 'public_id', _a.applicant_user_id,
            CASE WHEN _a.role = 'coach' THEN 'coach' ELSE 'player' END)
    ON CONFLICT DO NOTHING
    RETURNING id INTO _inv;
    -- a pending invite to the same player already exists: link it instead of losing the link
    IF _inv IS NULL THEN
      SELECT id INTO _inv FROM public.team_invites
       WHERE team_id = _a.team_id AND target_user_id = _a.applicant_user_id AND status = 'pending';
    END IF;
  END IF;
  UPDATE public.team_applications SET status = _status, decision_note = nullif(btrim(_note), ''),
         decided_by = auth.uid(), invite_id = coalesce(_inv, invite_id), updated_at = now()
   WHERE id = _a.id RETURNING * INTO _a;
  RETURN _a;
END $$;

DO $$
DECLARE _f text;
BEGIN
  FOREACH _f IN ARRAY ARRAY['public.schedule_team_tryout(uuid, text, timestamptz, uuid, text, text)',
    'public.set_team_tryout_result(uuid, text, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', _f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', _f);
  END LOOP;
END $$;
