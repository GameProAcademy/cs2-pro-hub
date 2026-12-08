-- CS2 PRO TIMES — T10 / G3 (plan §21): one team demo feeds the individual profile of each
-- teammate who played it. Additive and behind the server flag TEAM_FANOUT_ENABLED (off by default).
--
-- `persist_team_member_projection` (service_role only) writes, for ONE teammate:
--   * match_participants.internal_player_id of that participant (only if empty or already his);
--   * match_metrics / match_features by (match_id, player_id) — same columns and upsert as
--     persist_demo_projection; idempotent.
-- It NEVER writes `matches` (the uploader keeps ownership: player_id, upload_id, scores) and never
-- touches the uploader's rows. Every decision is re-validated here: active team, team demo of this
-- upload, uploader and member active in the team, member consent recorded and not opted out,
-- member's linked SteamID = this participant, same side as the uploader in the first round.
-- `team_demo_distributions` records one line per member and upload (identified / eligible /
-- projected / already_present / skipped / failed) with a reason code.

CREATE TABLE IF NOT EXISTS public.team_demo_distributions (
  upload_id uuid NOT NULL REFERENCES public.uploads(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.team_members(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  match_id uuid NULL REFERENCES public.matches(id) ON DELETE SET NULL,
  job_id uuid NULL REFERENCES public.demo_jobs(id) ON DELETE SET NULL,
  state text NOT NULL CHECK (state IN ('identified','eligible','projected','already_present','skipped','failed')),
  reason text NULL CHECK (reason IS NULL OR reason ~ '^[A-Z_]{3,48}$'),
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (upload_id, member_id)
);
CREATE INDEX IF NOT EXISTS team_demo_distributions_team_idx ON public.team_demo_distributions (team_id, at DESC);
ALTER TABLE public.team_demo_distributions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_demo_distributions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.team_demo_distributions TO authenticated;
GRANT ALL ON public.team_demo_distributions TO service_role;
CREATE POLICY team_demo_distributions_read ON public.team_demo_distributions FOR SELECT TO authenticated
  USING (public.is_team_member(team_id) OR public.is_admin_master(auth.uid()));

CREATE OR REPLACE FUNCTION public.team_record_distribution(_upload_id uuid, _member_id uuid, _team_id uuid,
  _match_id uuid, _job_id uuid, _state text, _reason text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.team_demo_distributions (upload_id, member_id, team_id, match_id, job_id, state, reason, at)
  VALUES (_upload_id, _member_id, _team_id, _match_id, _job_id, _state, _reason, now())
  ON CONFLICT (upload_id, member_id) DO UPDATE SET state = EXCLUDED.state, reason = EXCLUDED.reason,
    match_id = EXCLUDED.match_id, job_id = coalesce(EXCLUDED.job_id, team_demo_distributions.job_id), at = now()
$$;
REVOKE ALL ON FUNCTION public.team_record_distribution(uuid, uuid, uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_record_distribution(uuid, uuid, uuid, uuid, uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.persist_team_member_projection(
  _match_id uuid, _upload_id uuid, _job_id uuid, _member_user_id uuid,
  _participant_key text, _uploader_participant_key text, _metrics jsonb, _features jsonb)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _team uuid; _uploader uuid; _mem public.team_members; _pp public.player_profiles;
  _mp public.match_participants; _side text; _up_side text; _existed boolean;
BEGIN
  -- team demo of this upload, active team, uploader still an active member
  SELECT d.team_id, d.uploaded_by INTO _team, _uploader FROM public.team_demo_uploads d
    JOIN public.teams t ON t.id = d.team_id AND t.status = 'active'
   WHERE d.upload_id = _upload_id;
  IF _team IS NULL THEN RETURN 'skipped:NOT_TEAM_DEMO'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.team_members WHERE team_id = _team AND user_id = _uploader AND left_at IS NULL) THEN
    RETURN 'skipped:UPLOADER_NOT_MEMBER';
  END IF;
  IF _member_user_id = _uploader THEN RETURN 'skipped:IS_UPLOADER'; END IF;

  SELECT * INTO _mem FROM public.team_members
   WHERE team_id = _team AND user_id = _member_user_id AND left_at IS NULL;
  IF NOT FOUND THEN
    PERFORM public.team_record_distribution(_upload_id, (SELECT id FROM public.team_members WHERE team_id = _team AND user_id = _member_user_id ORDER BY joined_at DESC LIMIT 1), _team, _match_id, _job_id, 'skipped', 'NOT_MEMBER')
     WHERE EXISTS (SELECT 1 FROM public.team_members WHERE team_id = _team AND user_id = _member_user_id);
    RETURN 'skipped:NOT_MEMBER';
  END IF;
  IF _mem.consented_at IS NULL THEN
    PERFORM public.team_record_distribution(_upload_id, _mem.id, _team, _match_id, _job_id, 'skipped', 'NO_CONSENT');
    RETURN 'skipped:NO_CONSENT';
  END IF;
  IF _mem.fanout_opt_out THEN
    PERFORM public.team_record_distribution(_upload_id, _mem.id, _team, _match_id, _job_id, 'skipped', 'OPTED_OUT');
    RETURN 'skipped:OPTED_OUT';
  END IF;

  SELECT * INTO _pp FROM public.player_profiles WHERE user_id = _member_user_id;
  SELECT * INTO _mp FROM public.match_participants WHERE match_id = _match_id AND participant_key = _participant_key;
  IF _pp.id IS NULL OR _pp.steam_id IS NULL OR _mp.id IS NULL OR _mp.steam_id64 IS DISTINCT FROM _pp.steam_id THEN
    PERFORM public.team_record_distribution(_upload_id, _mem.id, _team, _match_id, _job_id, 'skipped', 'STEAM_MISMATCH');
    RETURN 'skipped:STEAM_MISMATCH';
  END IF;
  _side := public.team_participant_side(_match_id, _participant_key, _mp.team);
  _up_side := public.team_participant_side(_match_id, _uploader_participant_key,
                (SELECT team FROM public.match_participants WHERE match_id = _match_id AND participant_key = _uploader_participant_key));
  IF _side IS NULL OR _up_side IS NULL OR _side <> _up_side THEN
    PERFORM public.team_record_distribution(_upload_id, _mem.id, _team, _match_id, _job_id, 'skipped', 'OTHER_SIDE');
    RETURN 'skipped:OTHER_SIDE';
  END IF;
  IF _mp.internal_player_id IS NOT NULL AND _mp.internal_player_id <> _pp.id THEN
    PERFORM public.team_record_distribution(_upload_id, _mem.id, _team, _match_id, _job_id, 'skipped', 'PARTICIPANT_TAKEN');
    RETURN 'skipped:PARTICIPANT_TAKEN';
  END IF;

  _existed := EXISTS (SELECT 1 FROM public.match_metrics WHERE match_id = _match_id AND player_id = _pp.id);
  UPDATE public.match_participants SET internal_player_id = _pp.id, updated_at = now()
   WHERE id = _mp.id AND internal_player_id IS NULL;

  INSERT INTO public.match_metrics (
    match_id, player_id, rounds_played, kills, deaths, assists, hs_percent, adr,
    damage_enemy_hp, damage_enemy_hp_method, damage_enemy_hp_excluded_hits,
    kast, damage_taken, damage_efficiency, first_kills, first_deaths,
    opening_attempts, opening_success, opening_success_rate, trade_kills,
    trade_deaths, clutch_attempts, clutch_wins, clutches, multi_kills,
    utility_damage, grenade_damage, flash_assists, ct_rating, t_rating, rating
  ) VALUES (
    _match_id, _pp.id, (_metrics->>'rounds_played')::int,
    (_metrics->>'kills')::int, (_metrics->>'deaths')::int, (_metrics->>'assists')::int,
    (_metrics->>'hs_percent')::numeric, (_metrics->>'adr')::numeric,
    (_metrics->>'damage_enemy_hp')::int, NULLIF(_metrics->>'damage_enemy_hp_method', ''),
    (_metrics->>'damage_enemy_hp_excluded_hits')::int,
    (_metrics->>'kast')::numeric,
    (_metrics->>'damage_taken')::numeric, (_metrics->>'damage_efficiency')::numeric,
    (_metrics->>'first_kills')::int, (_metrics->>'first_deaths')::int,
    (_metrics->>'opening_attempts')::int, (_metrics->>'opening_success')::int,
    (_metrics->>'opening_success_rate')::numeric, (_metrics->>'trade_kills')::int,
    (_metrics->>'trade_deaths')::int, (_metrics->>'clutch_attempts')::int,
    (_metrics->>'clutch_wins')::int, (_metrics->>'clutches')::int,
    (_metrics->>'multi_kills')::int, (_metrics->>'utility_damage')::numeric,
    (_metrics->>'grenade_damage')::numeric, (_metrics->>'flash_assists')::int,
    (_metrics->>'ct_rating')::numeric, (_metrics->>'t_rating')::numeric,
    (_metrics->>'rating')::numeric
  )
  ON CONFLICT (match_id, player_id) DO UPDATE SET
    rounds_played = EXCLUDED.rounds_played, kills = EXCLUDED.kills, deaths = EXCLUDED.deaths,
    assists = EXCLUDED.assists, hs_percent = EXCLUDED.hs_percent, adr = EXCLUDED.adr,
    damage_enemy_hp = EXCLUDED.damage_enemy_hp,
    damage_enemy_hp_method = EXCLUDED.damage_enemy_hp_method,
    damage_enemy_hp_excluded_hits = EXCLUDED.damage_enemy_hp_excluded_hits,
    kast = EXCLUDED.kast, damage_taken = EXCLUDED.damage_taken,
    damage_efficiency = EXCLUDED.damage_efficiency, first_kills = EXCLUDED.first_kills,
    first_deaths = EXCLUDED.first_deaths, opening_attempts = EXCLUDED.opening_attempts,
    opening_success = EXCLUDED.opening_success, opening_success_rate = EXCLUDED.opening_success_rate,
    trade_kills = EXCLUDED.trade_kills, trade_deaths = EXCLUDED.trade_deaths,
    clutch_attempts = EXCLUDED.clutch_attempts, clutch_wins = EXCLUDED.clutch_wins,
    clutches = EXCLUDED.clutches, multi_kills = EXCLUDED.multi_kills,
    utility_damage = EXCLUDED.utility_damage, grenade_damage = EXCLUDED.grenade_damage,
    flash_assists = EXCLUDED.flash_assists, ct_rating = EXCLUDED.ct_rating,
    t_rating = EXCLUDED.t_rating, rating = EXCLUDED.rating;

  DELETE FROM public.match_features WHERE match_id = _match_id AND player_id = _pp.id;
  INSERT INTO public.match_features (
    match_id, player_id, steam_id, sample_rounds, sample_opening_duels,
    sample_clutches, extraction_confidence, partial_parse, features,
    schema_version, analysis_version
  ) VALUES (
    _match_id, _pp.id, _pp.steam_id, (_features->>'sample_rounds')::int,
    (_features->>'sample_opening_duels')::int, (_features->>'sample_clutches')::int,
    (_features->>'extraction_confidence')::numeric,
    COALESCE((_features->>'partial_parse')::boolean, false),
    COALESCE(_features->'features', '{}'::jsonb), (_features->>'schema_version')::int,
    _features->>'analysis_version'
  );

  PERFORM public.team_record_distribution(_upload_id, _mem.id, _team, _match_id, _job_id,
    CASE WHEN _existed THEN 'already_present' ELSE 'projected' END, NULL);
  RETURN CASE WHEN _existed THEN 'already_present' ELSE 'projected' END || ':' || _pp.id::text;
END $$;
REVOKE ALL ON FUNCTION public.persist_team_member_projection(uuid, uuid, uuid, uuid, text, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.persist_team_member_projection(uuid, uuid, uuid, uuid, text, text, jsonb, jsonb) TO service_role;
