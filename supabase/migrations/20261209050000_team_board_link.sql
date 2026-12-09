-- CS2 PRO TIMES — board ↔ match link (2026-12-09).
-- `link_team_board` (T12) gains the checks the UI relies on and a realtime notice:
--   * only `edit_board` members of the board's team (unchanged);
--   * the match must be one of the team's own matches (`team_matches`) (unchanged);
--   * the match must be on the board's map (compared without the `de_` prefix);
--   * the round, when given, must exist in that match (`match_rounds`);
--   * the change is broadcast on the board's PRIVATE channel as event `meta`, so every open
--     editor refreshes the link at once (clients in polling mode re-read it on their tick).
-- Same signature and grants. Rollback: re-run the body from 20261209010000_team_t12_review_playbook.sql.

CREATE OR REPLACE FUNCTION public.link_team_board(_board_id uuid, _match_id uuid, _round int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _team uuid := public.team_board_team(_board_id); _map text; _board_map text;
BEGIN
  IF _team IS NULL OR NOT public.team_can(_team, 'edit_board') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF _match_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.team_matches WHERE team_id = _team AND match_id = _match_id) THEN
      RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023';
    END IF;
    SELECT map INTO _map FROM public.matches WHERE id = _match_id;
    SELECT map INTO _board_map FROM public.team_boards WHERE id = _board_id;
    IF regexp_replace(lower(coalesce(_map, '')), '^de_', '') <> regexp_replace(lower(coalesce(_board_map, '')), '^de_', '') THEN
      RAISE EXCEPTION 'TEAM_MAP_MISMATCH' USING ERRCODE = '22023';
    END IF;
    IF _round IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.match_rounds
                                           WHERE match_id = _match_id AND round_number = _round) THEN
      RAISE EXCEPTION 'TEAM_BAD_ROUND' USING ERRCODE = '22023';
    END IF;
  END IF;
  UPDATE public.team_boards SET source_match_id = _match_id,
         source_round = CASE WHEN _match_id IS NULL THEN NULL ELSE _round END,
         updated_at = now() WHERE id = _board_id;
  BEGIN
    PERFORM realtime.send(
      jsonb_build_object('source_match_id', _match_id,
                         'source_round', CASE WHEN _match_id IS NULL THEN NULL ELSE _round END),
      'meta', 'team-board:' || _board_id::text, true);
  EXCEPTION WHEN others THEN NULL; -- polling clients re-read the link
  END;
END $$;
