-- cs2.match-result.v1 — read layer. READ ONLY: no table, no copy, no reprocessing.
--
-- For the caller's own matches, one row per match with:
--   * own_keys — the caller's participant keys in that match (via internal_player_id);
--   * rounds   — every canonical round in order: number, recorded winner side, the
--                round-winner-evidence-v1 block (only that key of metadata), win reason, and the
--                side of each participant in that round (from round_players).
-- The result itself is computed by the pure engine src/lib/matchResult/matchResult.ts, so it is
-- always derived from the current evidence (nothing to invalidate) and old matches get a result
-- without any backfill job.
-- SECURITY INVOKER: match_rounds / round_players / match_participants are all gated by
-- owns_canonical_match under RLS, so a foreign match id returns no rounds and no keys.
-- Capped at 200 match ids. Existing indexes cover every lookup:
-- match_rounds (match_id, round_number), round_players (match_id, round_number),
-- match_participants (match_id, participant_key).

CREATE OR REPLACE FUNCTION public.match_result_inputs(p_match_ids uuid[], p_player_ids uuid[])
RETURNS TABLE (match_id uuid, own_keys text[], rounds jsonb)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH ids AS (
    SELECT DISTINCT x AS id FROM unnest(coalesce(p_match_ids, '{}'::uuid[])) AS x LIMIT 200
  )
  SELECT
    ids.id,
    coalesce((
      SELECT array_agg(DISTINCT mp.participant_key ORDER BY mp.participant_key)
      FROM public.match_participants mp
      WHERE mp.match_id = ids.id
        AND mp.internal_player_id = ANY (coalesce(p_player_ids, '{}'::uuid[]))
    ), '{}'::text[]),
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'n', mr.round_number,
          'w', mr.winner_side,
          'm', CASE WHEN mr.metadata ? 'winnerEvidence'
                    THEN jsonb_build_object('winnerEvidence', mr.metadata -> 'winnerEvidence') END,
          'r', mr.win_reason,
          's', coalesce((
            SELECT jsonb_object_agg(rp.participant_key, rp.side)
            FROM public.round_players rp
            WHERE rp.match_id = mr.match_id
              AND rp.round_number = mr.round_number
              AND rp.side IN ('CT', 'T')
          ), '{}'::jsonb)
        )
        ORDER BY mr.round_number
      )
      FROM public.match_rounds mr
      WHERE mr.match_id = ids.id
    )
  FROM ids;
$$;

REVOKE ALL ON FUNCTION public.match_result_inputs(uuid[], uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_result_inputs(uuid[], uuid[]) TO authenticated, service_role;
