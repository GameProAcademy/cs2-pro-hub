-- CS2 PRO TIMES — T7 retention (TEAM_DATA_GOVERNANCE.md §retention, G5): 30 days after a team is
-- dissolved (`archived`), its team-scoped data is purged automatically.
--
-- Purged: applications, invites, recruitment listing, favorites, tryouts, memberships, team
-- profile fields and media (queued for Storage deletion). Kept, anonymized, for audit:
-- `team_admin_events` (no actor, reason or before/after) and `team_roster_history` (no user ids).
-- The `teams` row stays as a tombstone (status `purged`) so the audit rows keep their reference.
-- NEVER touched: matches, match_participants, match_metrics, player_dna_snapshots, player
-- profiles or any other canonical/individual data (team tables do not reference them).
-- Suspended teams are never purged automatically.

ALTER TABLE public.teams DROP CONSTRAINT IF EXISTS teams_status_check;
ALTER TABLE public.teams ADD CONSTRAINT teams_status_check
  CHECK (status IN ('active','suspended','archived','purged'));
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS purged_at timestamptz NULL;
ALTER TABLE public.teams ALTER COLUMN owner_user_id DROP NOT NULL;

-- roster history survives the deletion of memberships (anonymized)
ALTER TABLE public.team_roster_history ALTER COLUMN member_id DROP NOT NULL;
ALTER TABLE public.team_roster_history DROP CONSTRAINT IF EXISTS team_roster_history_member_id_fkey;
ALTER TABLE public.team_roster_history ADD CONSTRAINT team_roster_history_member_id_fkey
  FOREIGN KEY (member_id) REFERENCES public.team_members(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.team_media_purge_queue (
  path text PRIMARY KEY CHECK (char_length(path) <= 300),
  queued_at timestamptz NOT NULL DEFAULT now(),
  attempts smallint NOT NULL DEFAULT 0
);
ALTER TABLE public.team_media_purge_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_media_purge_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.team_media_purge_queue TO service_role;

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
REVOKE ALL ON FUNCTION public.team_retention_run(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_retention_run(int) TO service_role;

-- automatic: hourly (only teams past their 30 days are touched)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'team-retention';
    PERFORM cron.schedule('team-retention', '23 * * * *', 'SELECT public.team_retention_run(50)');
  END IF;
END $$;

-- media cleanup: same native scheduler secret as the pipeline cron (no new secret)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'team-retention-media';
    PERFORM cron.schedule('team-retention-media', '29 * * * *', $job$
      select net.http_post(
        url := 'https://gamepro.network/api/public/team-retention-cron',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization',
                   'Bearer ' || (select token from private.pipeline_scheduler_secret where id = true)),
        body := '{}'::jsonb, timeout_milliseconds := 30000) as request_id;
    $job$);
  END IF;
END $$;
