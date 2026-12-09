-- CS2 PRO TIMES — G3 hardening (2026-12-09).
-- 1. `player_profiles.steam_id` is writable by its owner (RLS own row), so it does NOT prove a
--    Steam account. Team recognition (T9) and the team demo fan-out (T10) now use ONLY a SteamID
--    verified by Steam OpenID (`player_identities`: platform STEAM, verified, openid), which users
--    cannot write. Production had 0 profiles with player_profiles.steam_id at the time.
-- 2. `persist_team_member_projection` no longer touches a member who already has the match
--    (`already_present`): his match_metrics, match_features and participant claim stay as they are.
-- The fan-out stays behind TEAM_FANOUT_ENABLED (off). Rollback: re-run the two function bodies
-- from 20261208210000 / 20261208220000 and DROP FUNCTION public.team_verified_steam(uuid).

CREATE OR REPLACE FUNCTION public.team_verified_steam(_player_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.external_id FROM public.player_identities i
   WHERE i.player_id = _player_id AND i.platform = 'STEAM' AND i.is_verified
     AND i.verification_method = 'openid' AND i.identity_status = 'verified'
   ORDER BY i.verified_at DESC NULLS LAST LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.team_verified_steam(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_verified_steam(uuid) TO service_role;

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
      JOIN public.player_profiles pp ON public.team_verified_steam(pp.id) = mp.steam_id64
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
    JOIN public.player_profiles pp ON public.team_verified_steam(pp.id) = mp.steam_id64
    JOIN public.team_members tm ON tm.user_id = pp.user_id AND tm.team_id = _team_id
     AND tm.joined_at <= _at AND (tm.left_at IS NULL OR tm.left_at > _at)
   WHERE mp.match_id = _match_id
     AND public.team_participant_side(mp.match_id, mp.participant_key, mp.team) = _label;
  RETURN _tm;
END $$;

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
  -- only a SteamID verified by Steam OpenID counts (player_profiles.steam_id is user-editable)
  IF _pp.id IS NULL OR _mp.id IS NULL OR _mp.steam_id64 IS NULL
     OR public.team_verified_steam(_pp.id) IS DISTINCT FROM _mp.steam_id64 THEN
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
  -- the member already has this match (his own upload or an earlier distribution): never
  -- overwrite his metrics, features or participant claim; just record it
  IF _existed THEN
    PERFORM public.team_record_distribution(_upload_id, _mem.id, _team, _match_id, _job_id, 'already_present', NULL);
    RETURN 'already_present:' || _pp.id::text;
  END IF;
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
    _match_id, _pp.id, _mp.steam_id64, (_features->>'sample_rounds')::int,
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
