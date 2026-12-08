-- CS2 PRO TIMES — T13 Team Coach (plan §16): usage log for the hourly limit per team.
-- Only the server writes (service_role); members never read other members' questions.
CREATE TABLE IF NOT EXISTS public.team_coach_usage (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  ok boolean NOT NULL DEFAULT true,
  prompt_version text NOT NULL CHECK (prompt_version = 'team-coach-v1')
);
CREATE INDEX IF NOT EXISTS team_coach_usage_team_idx ON public.team_coach_usage (team_id, at DESC);
ALTER TABLE public.team_coach_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_coach_usage FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.team_coach_usage TO service_role;

-- reserve one message (service only): member of an active team, under the hourly limit
CREATE OR REPLACE FUNCTION public.team_coach_reserve(_team_id uuid, _user_id uuid, _limit int)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.team_members m JOIN public.teams t ON t.id = m.team_id
                  WHERE m.team_id = _team_id AND m.user_id = _user_id AND m.left_at IS NULL AND t.status = 'active') THEN
    RETURN false;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('team-coach:' || _team_id::text));
  IF (SELECT count(*) FROM public.team_coach_usage WHERE team_id = _team_id AND at > now() - interval '1 hour') >= _limit THEN
    RETURN false;
  END IF;
  INSERT INTO public.team_coach_usage (team_id, user_id, prompt_version) VALUES (_team_id, _user_id, 'team-coach-v1');
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.team_coach_reserve(uuid, uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_coach_reserve(uuid, uuid, int) TO service_role;

-- retention (T7) also purges the coach usage log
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
