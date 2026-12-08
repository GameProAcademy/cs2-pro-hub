-- CS2 PRO TIMES — T9 (plan §10.1, §21.1): demo upload in the team's name and team-match detection.
--
-- `team_demo_uploads` marks an UPLOAD as a team demo. It is recorded SERVER-SIDE when the demo is
-- processed, if the uploader is in an active team, may upload for it (owner or `upload_demo`) and
-- keeps the preference `upload_as_team` on (default). The frozen upload flows are not changed.
-- `team_matches` / `team_match_players` are a READ MODEL of keys only: which canonical match
-- counts as a team match (G5: >= 3 recognized members on the same side) and which members
-- played it. No match data is copied; canonical tables are only READ.
-- Recognition: participant steam_id64 = the member's linked SteamID (player_profiles.steam_id),
-- member active on the match date (joined_at <= played_at < left_at). Teammates = same side in the
-- participant's FIRST round (`round_players.side`; sides swap at halftime), falling back to
-- `match_participants.team`. A participant without any side is never counted (no false merge of
-- both teams).

CREATE OR REPLACE FUNCTION public.team_participant_side(_match_id uuid, _participant_key text, _fallback text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT rp.side FROM public.round_players rp
                    WHERE rp.match_id = _match_id AND rp.participant_key = _participant_key
                      AND rp.side IS NOT NULL
                    ORDER BY rp.round_number LIMIT 1), _fallback)
$$;
REVOKE ALL ON FUNCTION public.team_participant_side(uuid, text, text) FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.team_demo_uploads (
  upload_id uuid PRIMARY KEY REFERENCES public.uploads(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  uploaded_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_demo_uploads_team_idx ON public.team_demo_uploads (team_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.team_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  match_team_label text NULL CHECK (match_team_label IS NULL OR char_length(match_team_label) <= 64),
  recognized_count smallint NOT NULL CHECK (recognized_count BETWEEN 0 AND 10),
  full_lineup boolean NOT NULL DEFAULT false,
  lineup_version smallint NOT NULL DEFAULT 1,
  detected_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, match_id)
);
CREATE INDEX IF NOT EXISTS team_matches_team_idx ON public.team_matches (team_id, detected_at DESC);

CREATE TABLE IF NOT EXISTS public.team_match_players (
  team_match_id uuid NOT NULL REFERENCES public.team_matches(id) ON DELETE CASCADE,
  member_id uuid NULL REFERENCES public.team_members(id) ON DELETE SET NULL,
  participant_id uuid NOT NULL REFERENCES public.match_participants(id) ON DELETE CASCADE,
  player_id uuid NULL REFERENCES public.player_profiles(id) ON DELETE SET NULL,
  PRIMARY KEY (team_match_id, participant_id)
);

ALTER TABLE public.team_demo_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_match_players ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_demo_uploads, public.team_matches, public.team_match_players FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.team_demo_uploads, public.team_matches, public.team_match_players TO authenticated;
GRANT ALL ON public.team_demo_uploads, public.team_matches, public.team_match_players TO service_role;

CREATE POLICY team_demo_uploads_read ON public.team_demo_uploads FOR SELECT TO authenticated
  USING (public.is_team_member(team_id) OR public.is_admin_master(auth.uid()));
CREATE POLICY team_matches_read ON public.team_matches FOR SELECT TO authenticated
  USING (public.is_team_member(team_id) OR public.is_admin_master(auth.uid()));
CREATE POLICY team_match_players_read ON public.team_match_players FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.team_matches tm WHERE tm.id = team_match_id
                 AND (public.is_team_member(tm.team_id) OR public.is_admin_master(auth.uid()))));

ALTER TABLE public.team_members ADD COLUMN IF NOT EXISTS upload_as_team boolean NOT NULL DEFAULT true;

-- service only (pipeline hook): records the uploader's upload as a team demo when eligible
CREATE OR REPLACE FUNCTION public.team_register_upload(_upload_id uuid, _user_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _team uuid;
BEGIN
  SELECT m.team_id INTO _team FROM public.team_members m JOIN public.teams t ON t.id = m.team_id
   WHERE m.user_id = _user_id AND m.left_at IS NULL AND t.status = 'active' AND m.upload_as_team
     AND (m.admin_role = 'owner' OR coalesce((m.permissions->>'upload_demo')::boolean, false));
  IF _team IS NULL THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.uploads WHERE id = _upload_id AND user_id = _user_id) THEN RETURN NULL; END IF;
  INSERT INTO public.team_demo_uploads (upload_id, team_id, uploaded_by) VALUES (_upload_id, _team, _user_id)
  ON CONFLICT (upload_id) DO NOTHING;
  RETURN _team;
END $$;
REVOKE ALL ON FUNCTION public.team_register_upload(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_register_upload(uuid, uuid) TO service_role;

-- the member's own preference
CREATE OR REPLACE FUNCTION public.set_my_upload_as_team(_on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.team_members SET upload_as_team = _on WHERE user_id = auth.uid() AND left_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
END $$;

-- detection for one match (called by the pipeline after projection, and by the backfill below)
CREATE OR REPLACE FUNCTION public.team_detect_match(_team_id uuid, _match_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _at timestamptz; _label text; _n int; _tm uuid; _full boolean;
BEGIN
  SELECT coalesce(m.played_at, m.match_date, m.created_at) INTO _at FROM public.matches m WHERE m.id = _match_id;
  IF _at IS NULL THEN RETURN NULL; END IF;
  -- recognized members per side
  SELECT x.side, x.n INTO _label, _n FROM (
    SELECT public.team_participant_side(mp.match_id, mp.participant_key, mp.team) AS side, count(DISTINCT tm.id) n
      FROM public.match_participants mp
      JOIN public.player_profiles pp ON pp.steam_id IS NOT NULL AND pp.steam_id = mp.steam_id64
      JOIN public.team_members tm ON tm.user_id = pp.user_id AND tm.team_id = _team_id
       AND tm.joined_at <= _at AND (tm.left_at IS NULL OR tm.left_at > _at)
     WHERE mp.match_id = _match_id
     GROUP BY 1 HAVING public.team_participant_side(mp.match_id, mp.participant_key, mp.team) IS NOT NULL
     ORDER BY count(DISTINCT tm.id) DESC LIMIT 1) x;
  IF coalesce(_n, 0) < 3 THEN
    DELETE FROM public.team_matches WHERE team_id = _team_id AND match_id = _match_id;
    RETURN NULL;
  END IF;
  _full := _n >= 5;
  INSERT INTO public.team_matches AS t (team_id, match_id, match_team_label, recognized_count, full_lineup, detected_at)
  VALUES (_team_id, _match_id, _label, _n, _full, now())
  ON CONFLICT (team_id, match_id) DO UPDATE SET match_team_label = EXCLUDED.match_team_label,
    recognized_count = EXCLUDED.recognized_count, full_lineup = EXCLUDED.full_lineup,
    lineup_version = t.lineup_version + CASE WHEN t.recognized_count <> EXCLUDED.recognized_count THEN 1 ELSE 0 END,
    detected_at = now()
  RETURNING id INTO _tm;
  DELETE FROM public.team_match_players WHERE team_match_id = _tm;
  INSERT INTO public.team_match_players (team_match_id, member_id, participant_id, player_id)
  SELECT DISTINCT ON (mp.id) _tm, tm.id, mp.id, pp.id
    FROM public.match_participants mp
    JOIN public.player_profiles pp ON pp.steam_id IS NOT NULL AND pp.steam_id = mp.steam_id64
    JOIN public.team_members tm ON tm.user_id = pp.user_id AND tm.team_id = _team_id
     AND tm.joined_at <= _at AND (tm.left_at IS NULL OR tm.left_at > _at)
   WHERE mp.match_id = _match_id
     AND public.team_participant_side(mp.match_id, mp.participant_key, mp.team) = _label;
  RETURN _tm;
END $$;
REVOKE ALL ON FUNCTION public.team_detect_match(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_detect_match(uuid, uuid) TO service_role;

-- on-demand backfill over the members' existing matches (members of the team only)
CREATE OR REPLACE FUNCTION public.team_detect_matches(_team_id uuid)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _m uuid; _n int := 0;
BEGIN
  IF NOT (public.is_team_member(_team_id) OR public.is_admin_master(auth.uid())
          OR coalesce(auth.role(), '') = 'service_role') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  FOR _m IN SELECT DISTINCT mp.match_id
              FROM public.match_participants mp
              JOIN public.player_profiles pp ON pp.steam_id IS NOT NULL AND pp.steam_id = mp.steam_id64
              JOIN public.team_members tm ON tm.user_id = pp.user_id AND tm.team_id = _team_id
             LIMIT 500 LOOP
    IF public.team_detect_match(_team_id, _m) IS NOT NULL THEN _n := _n + 1; END IF;
  END LOOP;
  RETURN _n;
END $$;

-- retention (T7) also purges the T9 read model of a dissolved team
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
  FOREACH _f IN ARRAY ARRAY['public.set_my_upload_as_team(boolean)', 'public.team_detect_matches(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', _f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', _f);
  END LOOP;
END $$;
