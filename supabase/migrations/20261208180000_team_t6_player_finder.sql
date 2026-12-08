-- CS2 PRO TIMES — T6 Player Finder: favorites and tryouts.
-- The player directory itself is read server-side as a whitelist (LFT players with a public
-- profile only). Here: per-team shortlist (favorites) and tryouts. No anon access; writes only
-- through SECURITY DEFINER RPCs gated by team permissions (manage_applications or invite).

CREATE TABLE IF NOT EXISTS public.team_player_favorites (
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 300),
  created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.team_tryouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  application_id uuid NULL REFERENCES public.team_applications(id) ON DELETE SET NULL,
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','done','cancelled','no_show')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_tryouts_team_idx ON public.team_tryouts (team_id, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS team_tryouts_user_idx ON public.team_tryouts (user_id, scheduled_at DESC);

ALTER TABLE public.team_player_favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_tryouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_player_favorites, public.team_tryouts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.team_player_favorites, public.team_tryouts TO authenticated;
GRANT ALL ON public.team_player_favorites, public.team_tryouts TO service_role;

-- Favorites are the team's private shortlist: never visible to the favorited player.
CREATE POLICY team_player_favorites_read ON public.team_player_favorites FOR SELECT TO authenticated
  USING (public.team_can(team_id, 'manage_applications') OR public.team_can(team_id, 'invite')
         OR public.is_admin_master(auth.uid()));
-- Notes stay with the team; the player sees his own tryout (date/status) through the server.
CREATE POLICY team_tryouts_read ON public.team_tryouts FOR SELECT TO authenticated
  USING (public.team_can(team_id, 'manage_applications') OR public.is_admin_master(auth.uid()));

CREATE OR REPLACE FUNCTION public.team_scout_target(_team_id uuid, _public_id text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid uuid;
BEGIN
  IF NOT (public.team_can(_team_id, 'manage_applications') OR public.team_can(_team_id, 'invite')) THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  SELECT pp.user_id INTO _uid FROM public.player_profiles pp
    JOIN public.team_player_preferences lp ON lp.user_id = pp.user_id
   WHERE pp.public_id = upper(btrim(_public_id)) AND pp.public_profile
     AND lp.status IN ('looking','open_to_offers','tryout');
  IF _uid IS NULL THEN RAISE EXCEPTION 'TEAM_PLAYER_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  RETURN _uid;
END $$;
REVOKE ALL ON FUNCTION public.team_scout_target(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.toggle_team_favorite(_team_id uuid, _public_id text, _on boolean, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid uuid := public.team_scout_target(_team_id, _public_id);
BEGIN
  IF _on THEN
    INSERT INTO public.team_player_favorites (team_id, user_id, note, created_by)
    VALUES (_team_id, _uid, left(coalesce(btrim(_note), ''), 300), auth.uid())
    ON CONFLICT (team_id, user_id) DO UPDATE SET note = EXCLUDED.note;
  ELSE
    DELETE FROM public.team_player_favorites WHERE team_id = _team_id AND user_id = _uid;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.schedule_team_tryout(_team_id uuid, _public_id text, _at timestamptz,
  _application_id uuid, _notes text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid uuid; _id uuid; _n int;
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
    SELECT applicant_user_id INTO _uid FROM public.team_applications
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
  INSERT INTO public.team_tryouts (team_id, user_id, application_id, scheduled_at, notes, created_by)
  VALUES (_team_id, _uid, _application_id, _at, left(coalesce(_notes, ''), 1000), auth.uid())
  RETURNING id INTO _id;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.update_team_tryout(_tryout_id uuid, _status text, _notes text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.team_tryouts;
BEGIN
  SELECT * INTO _t FROM public.team_tryouts WHERE id = _tryout_id FOR UPDATE;
  IF NOT FOUND OR NOT public.team_can(_t.team_id, 'manage_applications') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF _status NOT IN ('scheduled','done','cancelled','no_show') THEN
    RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023';
  END IF;
  UPDATE public.team_tryouts SET status = _status, notes = left(coalesce(_notes, notes), 1000), updated_at = now()
   WHERE id = _tryout_id;
END $$;

DO $$
DECLARE _f text;
BEGIN
  FOREACH _f IN ARRAY ARRAY['public.toggle_team_favorite(uuid, text, boolean, text)',
    'public.schedule_team_tryout(uuid, text, timestamptz, uuid, text)',
    'public.update_team_tryout(uuid, text, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', _f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', _f);
  END LOOP;
END $$;
