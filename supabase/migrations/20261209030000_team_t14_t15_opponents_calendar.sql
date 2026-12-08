-- CS2 PRO TIMES — T14 opponents (plan §15) and T15 calendar (plan §17).
--
-- Opponents: name/TAG/notes + links to canonical matches the team ALREADY has in `team_matches`
-- (no scraping, no external sources). The report is computed server-side from those matches only.
-- Calendar: practices, official matches, reviews and tryouts. Members read; owner/coach write.

CREATE TABLE IF NOT EXISTS public.team_opponents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 40),
  tag text NULL CHECK (tag IS NULL OR tag ~ '^[A-Za-z0-9]{1,6}$'),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, name)
);
CREATE TABLE IF NOT EXISTS public.team_opponent_matches (
  opponent_id uuid NOT NULL REFERENCES public.team_opponents(id) ON DELETE CASCADE,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  PRIMARY KEY (opponent_id, match_id)
);
CREATE TABLE IF NOT EXISTS public.team_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('practice','match','review','tryout','other')),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 80),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NULL,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 500),
  opponent_id uuid NULL REFERENCES public.team_opponents(id) ON DELETE SET NULL,
  board_id uuid NULL REFERENCES public.team_boards(id) ON DELETE SET NULL,
  created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS team_events_team_idx ON public.team_events (team_id, starts_at);

ALTER TABLE public.team_opponents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_opponent_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_opponents, public.team_opponent_matches, public.team_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.team_opponents, public.team_opponent_matches, public.team_events TO authenticated;
GRANT ALL ON public.team_opponents, public.team_opponent_matches, public.team_events TO service_role;
CREATE POLICY team_opponents_read ON public.team_opponents FOR SELECT TO authenticated
  USING (public.is_team_member(team_id) OR public.is_admin_master(auth.uid()));
CREATE POLICY team_opponent_matches_read ON public.team_opponent_matches FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.team_opponents o WHERE o.id = opponent_id AND public.is_team_member(o.team_id)));
CREATE POLICY team_events_read ON public.team_events FOR SELECT TO authenticated
  USING (public.is_team_member(team_id) OR public.is_admin_master(auth.uid()));

-- owner or coach of the active team
CREATE OR REPLACE FUNCTION public.team_is_staff(_team_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.team_members m JOIN public.teams t ON t.id = m.team_id
                  WHERE m.team_id = _team_id AND m.user_id = auth.uid() AND m.left_at IS NULL
                    AND t.status = 'active' AND (m.admin_role IN ('owner','coach') OR m.is_coach))
$$;
REVOKE ALL ON FUNCTION public.team_is_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.team_is_staff(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.upsert_team_opponent(_id uuid, _name text, _tag text, _notes text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _team uuid := public.my_active_team(); _out uuid;
BEGIN
  IF _team IS NULL OR NOT public.team_is_staff(_team) THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  IF _id IS NULL THEN
    IF (SELECT count(*) FROM public.team_opponents WHERE team_id = _team) >= 100 THEN
      RAISE EXCEPTION 'TEAM_OPPONENT_LIMIT' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.team_opponents (team_id, name, tag, notes, created_by)
    VALUES (_team, btrim(_name), nullif(btrim(coalesce(_tag, '')), ''), coalesce(_notes, ''), auth.uid()) RETURNING id INTO _out;
  ELSE
    UPDATE public.team_opponents SET name = btrim(_name), tag = nullif(btrim(coalesce(_tag, '')), ''), notes = coalesce(_notes, '')
     WHERE id = _id AND team_id = _team RETURNING id INTO _out;
    IF _out IS NULL THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  END IF;
  RETURN _out;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'TEAM_NAME_TAKEN' USING ERRCODE = 'P0001';
END $$;

CREATE OR REPLACE FUNCTION public.link_team_opponent_match(_opponent_id uuid, _match_id uuid, _on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _team uuid := (SELECT team_id FROM public.team_opponents WHERE id = _opponent_id);
BEGIN
  IF _team IS NULL OR NOT public.team_is_staff(_team) THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  IF _on THEN
    IF NOT EXISTS (SELECT 1 FROM public.team_matches WHERE team_id = _team AND match_id = _match_id) THEN
      RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.team_opponent_matches (opponent_id, match_id) VALUES (_opponent_id, _match_id) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.team_opponent_matches WHERE opponent_id = _opponent_id AND match_id = _match_id;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.delete_team_opponent(_opponent_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _team uuid := (SELECT team_id FROM public.team_opponents WHERE id = _opponent_id);
BEGIN
  IF _team IS NULL OR NOT public.team_is_staff(_team) THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.team_opponents WHERE id = _opponent_id;
END $$;

CREATE OR REPLACE FUNCTION public.upsert_team_event(_id uuid, _e jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _team uuid := public.my_active_team(); _out uuid; _start timestamptz := (_e->>'starts_at')::timestamptz;
BEGIN
  IF _team IS NULL OR NOT public.team_is_staff(_team) THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  IF _start IS NULL OR _start < now() - interval '1 day' OR _start > now() + interval '180 days' THEN
    RAISE EXCEPTION 'TEAM_BAD_EVENT_DATE' USING ERRCODE = '22023';
  END IF;
  IF (_e->>'opponent_id') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.team_opponents WHERE id = (_e->>'opponent_id')::uuid AND team_id = _team) THEN
    RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023';
  END IF;
  IF (_e->>'board_id') IS NOT NULL AND public.team_board_team((_e->>'board_id')::uuid) IS DISTINCT FROM _team THEN
    RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023';
  END IF;
  IF _id IS NULL THEN
    IF (SELECT count(*) FROM public.team_events WHERE team_id = _team AND starts_at > now()) >= 200 THEN
      RAISE EXCEPTION 'TEAM_EVENT_LIMIT' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.team_events (team_id, kind, title, starts_at, ends_at, notes, opponent_id, board_id, created_by)
    VALUES (_team, _e->>'kind', btrim(_e->>'title'), _start, (_e->>'ends_at')::timestamptz, coalesce(_e->>'notes', ''),
            (_e->>'opponent_id')::uuid, (_e->>'board_id')::uuid, auth.uid())
    RETURNING id INTO _out;
  ELSE
    UPDATE public.team_events SET kind = _e->>'kind', title = btrim(_e->>'title'), starts_at = _start,
           ends_at = (_e->>'ends_at')::timestamptz, notes = coalesce(_e->>'notes', ''),
           opponent_id = (_e->>'opponent_id')::uuid, board_id = (_e->>'board_id')::uuid
     WHERE id = _id AND team_id = _team RETURNING id INTO _out;
    IF _out IS NULL THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  END IF;
  RETURN _out;
END $$;

CREATE OR REPLACE FUNCTION public.delete_team_event(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _team uuid := (SELECT team_id FROM public.team_events WHERE id = _id);
BEGIN
  IF _team IS NULL OR NOT public.team_is_staff(_team) THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.team_events WHERE id = _id;
END $$;

-- retention (T7) also purges opponents and calendar
CREATE OR REPLACE FUNCTION public.team_retention_run(_limit int DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams; _n int := 0; _media int := 0; _c int;
BEGIN
  FOR _t IN SELECT * FROM public.teams
             WHERE status = 'archived' AND purge_after IS NOT NULL AND purge_after <= now()
             ORDER BY purge_after LIMIT greatest(1, least(_limit, 200))
             FOR UPDATE SKIP LOCKED LOOP
    -- media: profile paths and anything stored under the team's folder
    INSERT INTO public.team_media_purge_queue (path)
    SELECT p FROM (
      SELECT _t.logo_path AS p UNION SELECT _t.banner_path
      UNION SELECT o.name FROM storage.objects o
             WHERE o.bucket_id = 'team-media' AND o.name LIKE _t.id::text || '/%'
    ) x WHERE p IS NOT NULL
    ON CONFLICT (path) DO NOTHING;
    GET DIAGNOSTICS _c = ROW_COUNT; _media := _media + _c;

    DELETE FROM public.team_applications WHERE team_id = _t.id;
    DELETE FROM public.team_invites WHERE team_id = _t.id;
    DELETE FROM public.team_recruitment_listings WHERE team_id = _t.id;
    DELETE FROM public.team_player_favorites WHERE team_id = _t.id;
    DELETE FROM public.team_tryouts WHERE team_id = _t.id;
    -- T9 read model and team-upload marks (canonical matches/uploads are never touched)
    DELETE FROM public.team_matches WHERE team_id = _t.id;
    DELETE FROM public.team_demo_uploads WHERE team_id = _t.id;
    -- T11 strategies (boards, shapes, ops, versions cascade)
    DELETE FROM public.team_boards WHERE team_id = _t.id;
    -- T12 reviews and actions
    DELETE FROM public.team_reviews WHERE team_id = _t.id;
    -- T13 coach usage log
    DELETE FROM public.team_coach_usage WHERE team_id = _t.id;
    -- T14/T15 opponents (links cascade) and calendar
    DELETE FROM public.team_opponents WHERE team_id = _t.id;
    DELETE FROM public.team_events WHERE team_id = _t.id;

    UPDATE public.team_roster_history SET user_id = NULL, actor_user_id = NULL WHERE team_id = _t.id;
    DELETE FROM public.team_members WHERE team_id = _t.id;
    UPDATE public.team_admin_events SET actor_user_id = NULL, reason = NULL, before = NULL, after = NULL
     WHERE team_id = _t.id;

    UPDATE public.teams SET
      status = 'purged', purged_at = now(), owner_user_id = NULL,
      slug = 'purged-' || substr(replace(_t.id::text, '-', ''), 1, 12),
      name = 'Purged team', name_normalized = 'purged-' || _t.id::text, tag = NULL,
      description = '', history = '', goals = '', region = NULL, country = NULL, languages = '{}',
      team_type = NULL, logo_path = NULL, banner_path = NULL, contact = '{}'::jsonb,
      is_public = false, recruiting = false, suspended_reason = NULL, updated_at = now()
     WHERE id = _t.id;

    INSERT INTO public.team_admin_events (team_id, actor_kind, action)
    VALUES (_t.id, 'system', 'team_purged');
    _n := _n + 1;
  END LOOP;
  RETURN jsonb_build_object('purged', _n, 'media_queued', _media);
END $$;

DO $$
DECLARE _f text;
BEGIN
  FOREACH _f IN ARRAY ARRAY['public.upsert_team_opponent(uuid, text, text, text)',
    'public.link_team_opponent_match(uuid, uuid, boolean)', 'public.delete_team_opponent(uuid)',
    'public.upsert_team_event(uuid, jsonb)', 'public.delete_team_event(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', _f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', _f);
  END LOOP;
END $$;
