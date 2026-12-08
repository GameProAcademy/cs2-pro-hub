-- CS2 PRO TIMES — T12 (plan §12, §14): collective review sessions and the Team Playbook.
--
-- Reviews: a question + the rounds being reviewed, with AT MOST 2 open actions per session
-- (team decisions, no culprit ranking). Requires `manage_reviews` (owner always). Members read.
-- Playbook: per-user favorites, duplicate (copies shapes into a new board with a fresh op log),
-- link a board to a canonical match/round the team already has in `team_matches`.

CREATE TABLE IF NOT EXISTS public.team_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  question text NOT NULL CHECK (char_length(btrim(question)) BETWEEN 5 AND 300),
  rounds jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(rounds) = 'array' AND jsonb_array_length(rounds) <= 30),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz NULL
);
CREATE INDEX IF NOT EXISTS team_reviews_team_idx ON public.team_reviews (team_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.team_review_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id uuid NOT NULL REFERENCES public.team_reviews(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  text text NOT NULL CHECK (char_length(btrim(text)) BETWEEN 3 AND 200),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','replaced')),
  created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  done_at timestamptz NULL
);
CREATE INDEX IF NOT EXISTS team_review_actions_open_idx ON public.team_review_actions (team_id) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS public.team_board_favorites (
  board_id uuid NOT NULL REFERENCES public.team_boards(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, user_id)
);

ALTER TABLE public.team_boards
  ADD COLUMN IF NOT EXISTS source_match_id uuid NULL REFERENCES public.matches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_round int NULL CHECK (source_round IS NULL OR source_round BETWEEN 1 AND 60);

ALTER TABLE public.team_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_review_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_board_favorites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_reviews, public.team_review_actions, public.team_board_favorites FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.team_reviews, public.team_review_actions, public.team_board_favorites TO authenticated;
GRANT ALL ON public.team_reviews, public.team_review_actions, public.team_board_favorites TO service_role;
CREATE POLICY team_reviews_read ON public.team_reviews FOR SELECT TO authenticated
  USING (public.is_team_member(team_id) OR public.is_admin_master(auth.uid()));
CREATE POLICY team_review_actions_read ON public.team_review_actions FOR SELECT TO authenticated
  USING (public.is_team_member(team_id) OR public.is_admin_master(auth.uid()));
CREATE POLICY team_board_favorites_own ON public.team_board_favorites FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.create_team_review(_question text, _rounds jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _team uuid := public.my_active_team(); _id uuid;
BEGIN
  IF _team IS NULL OR NOT public.team_can(_team, 'manage_reviews') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  -- only rounds of the team's own matches
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(_rounds, '[]'::jsonb)) r
              WHERE NOT EXISTS (SELECT 1 FROM public.team_matches tm WHERE tm.team_id = _team
                                AND tm.match_id::text = r->>'match_id')) THEN
    RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.team_reviews (team_id, question, rounds, created_by)
  VALUES (_team, btrim(_question), coalesce(_rounds, '[]'::jsonb), auth.uid()) RETURNING id INTO _id;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.add_team_review_action(_review_id uuid, _text text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.team_reviews; _id uuid;
BEGIN
  SELECT * INTO _r FROM public.team_reviews WHERE id = _review_id FOR UPDATE;
  IF NOT FOUND OR NOT public.team_can(_r.team_id, 'manage_reviews') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF _r.status <> 'open' THEN RAISE EXCEPTION 'TEAM_REVIEW_CLOSED' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM public.team_review_actions WHERE review_id = _review_id AND status = 'open') >= 2 THEN
    RAISE EXCEPTION 'TEAM_REVIEW_ACTION_LIMIT' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.team_review_actions (review_id, team_id, text, created_by)
  VALUES (_review_id, _r.team_id, btrim(_text), auth.uid()) RETURNING id INTO _id;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.set_team_review_action(_action_id uuid, _status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _a public.team_review_actions;
BEGIN
  SELECT * INTO _a FROM public.team_review_actions WHERE id = _action_id FOR UPDATE;
  IF NOT FOUND OR NOT public.team_can(_a.team_id, 'manage_reviews') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF _status NOT IN ('open','done','replaced') THEN RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023'; END IF;
  IF _status = 'open' AND _a.status <> 'open'
     AND (SELECT count(*) FROM public.team_review_actions WHERE review_id = _a.review_id AND status = 'open') >= 2 THEN
    RAISE EXCEPTION 'TEAM_REVIEW_ACTION_LIMIT' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.team_review_actions SET status = _status,
         done_at = CASE WHEN _status = 'open' THEN NULL ELSE now() END WHERE id = _action_id;
END $$;

CREATE OR REPLACE FUNCTION public.close_team_review(_review_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _team uuid := (SELECT team_id FROM public.team_reviews WHERE id = _review_id);
BEGIN
  IF _team IS NULL OR NOT public.team_can(_team, 'manage_reviews') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  UPDATE public.team_reviews SET status = 'closed', closed_at = now() WHERE id = _review_id;
END $$;

CREATE OR REPLACE FUNCTION public.toggle_team_board_favorite(_board_id uuid, _on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_team_member(public.team_board_team(_board_id)) THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF _on THEN
    INSERT INTO public.team_board_favorites (board_id, user_id) VALUES (_board_id, auth.uid()) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.team_board_favorites WHERE board_id = _board_id AND user_id = auth.uid();
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.duplicate_team_board(_board_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _b public.team_boards; _id uuid; _n bigint;
BEGIN
  SELECT * INTO _b FROM public.team_boards WHERE id = _board_id;
  IF NOT FOUND OR NOT public.team_can(_b.team_id, 'edit_board') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF (SELECT count(*) FROM public.team_boards WHERE team_id = _b.team_id AND NOT archived) >= 200 THEN
    RAISE EXCEPTION 'TEAM_BOARD_LIMIT' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.team_boards (team_id, title, map, level, side, kind, situation, steps, created_by, source_match_id, source_round)
  VALUES (_b.team_id, left(_b.title || ' (cópia)', 80), _b.map, _b.level, _b.side, _b.kind, _b.situation, _b.steps,
          auth.uid(), _b.source_match_id, _b.source_round)
  RETURNING id INTO _id;
  INSERT INTO public.team_board_shapes (board_id, shape_id, shape, deleted, seq, author)
  SELECT _id, s.shape_id, s.shape, false, row_number() OVER (ORDER BY s.seq), auth.uid()
    FROM public.team_board_shapes s WHERE s.board_id = _board_id AND NOT s.deleted;
  INSERT INTO public.team_board_ops (board_id, seq, client_op_id, op, shape_id, shape, author)
  SELECT _id, s.seq, 'dup-' || replace(gen_random_uuid()::text, '-', ''), 'add', s.shape_id, s.shape, auth.uid()
    FROM public.team_board_shapes s WHERE s.board_id = _id;
  SELECT coalesce(max(seq), 0) INTO _n FROM public.team_board_shapes WHERE board_id = _id;
  UPDATE public.team_boards SET last_seq = _n WHERE id = _id;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.link_team_board(_board_id uuid, _match_id uuid, _round int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _team uuid := public.team_board_team(_board_id);
BEGIN
  IF _team IS NULL OR NOT public.team_can(_team, 'edit_board') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF _match_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.team_matches WHERE team_id = _team AND match_id = _match_id) THEN
    RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023';
  END IF;
  UPDATE public.team_boards SET source_match_id = _match_id, source_round = CASE WHEN _match_id IS NULL THEN NULL ELSE _round END,
         updated_at = now() WHERE id = _board_id;
END $$;

-- retention (T7) also purges review sessions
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
  FOREACH _f IN ARRAY ARRAY['public.create_team_review(text, jsonb)', 'public.add_team_review_action(uuid, text)',
    'public.set_team_review_action(uuid, text)', 'public.close_team_review(uuid)',
    'public.toggle_team_board_favorite(uuid, boolean)', 'public.duplicate_team_board(uuid)',
    'public.link_team_board(uuid, uuid, int)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', _f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', _f);
  END LOOP;
END $$;
