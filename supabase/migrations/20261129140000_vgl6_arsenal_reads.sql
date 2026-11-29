-- VGL 6.0 — Arsenal read layer. READ ONLY, no new data, no copy of events.
--
-- Two SQL functions over the existing canonical `round_events` (+ `round_players` sides and
-- `match_participants` nicknames) that return, for the caller's own (match, participant) pairs:
--   * arsenal_kill_rows   — every kill where the participant is killer or victim, with the
--                           player_death flags the parser already stores in `data`, the sides of
--                           both players in that round and the other player's nickname snapshot;
--   * arsenal_usage_rows  — the participant's shots grouped by (match, round, side, weapon) and
--                           the participant's damage to other players grouped by (match, round,
--                           side, raw weapon, same-tick shot weapon, hitgroup), team damage
--                           (both sides known and equal) left out and counted apart.
-- SECURITY INVOKER: the caller's RLS applies (round_events / round_players / match_participants
-- are all gated by owns_canonical_match), so a pair for a match the caller does not own returns
-- nothing. The pair list is capped (200). Nothing here writes.
--
-- Index: the same-tick shot lookup and the per-participant filters use
-- (match_id, event_type, actor_steam_id, tick); `round_events` only had (match_id, event_type).

CREATE INDEX IF NOT EXISTS round_events_match_type_actor_tick_idx
  ON public.round_events (match_id, event_type, actor_steam_id, tick);

CREATE OR REPLACE FUNCTION public.arsenal_kill_rows(p_pairs jsonb)
RETURNS TABLE (
  match_id uuid,
  round_number integer,
  tick integer,
  actor text,
  victim text,
  weapon text,
  headshot boolean,
  distance numeric,
  hitgroup text,
  wallbang boolean,
  noscope boolean,
  thru_smoke boolean,
  attacker_in_air boolean,
  actor_side text,
  victim_side text,
  other_name text,
  me text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH p AS (
    SELECT (e->>'m')::uuid AS m, e->>'k' AS k
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_pairs) = 'array' THEN p_pairs ELSE '[]'::jsonb END) e
    WHERE e ? 'm' AND e ? 'k'
    LIMIT 200
  )
  SELECT
    e.match_id,
    e.round_number,
    e.tick,
    e.actor_steam_id,
    e.victim_steam_id,
    e.weapon,
    e.headshot,
    e.distance,
    e.data->>'hitgroup',
    CASE WHEN jsonb_typeof(e.data->'wallbang') = 'boolean' THEN (e.data->>'wallbang')::boolean END,
    CASE WHEN jsonb_typeof(e.data->'noscope') = 'boolean' THEN (e.data->>'noscope')::boolean END,
    CASE WHEN jsonb_typeof(e.data->'thru_smoke') = 'boolean' THEN (e.data->>'thru_smoke')::boolean END,
    CASE WHEN jsonb_typeof(e.data->'attacker_in_air') = 'boolean' THEN (e.data->>'attacker_in_air')::boolean END,
    ra.side,
    rv.side,
    (
      SELECT mp.nickname_snapshot
      FROM public.match_participants mp
      WHERE mp.match_id = e.match_id
        AND mp.participant_key = CASE WHEN e.victim_steam_id = p.k THEN e.actor_steam_id ELSE e.victim_steam_id END
      LIMIT 1
    ),
    p.k
  FROM p
  JOIN public.round_events e
    ON e.match_id = p.m
   AND e.event_type = 'kill'
   AND (e.actor_steam_id = p.k OR e.victim_steam_id = p.k)
  LEFT JOIN public.round_players ra
    ON ra.match_id = e.match_id AND ra.round_number = e.round_number AND ra.participant_key = e.actor_steam_id
  LEFT JOIN public.round_players rv
    ON rv.match_id = e.match_id AND rv.round_number = e.round_number AND rv.participant_key = e.victim_steam_id
  ORDER BY e.match_id, e.tick;
$$;

CREATE OR REPLACE FUNCTION public.arsenal_usage_rows(p_pairs jsonb)
RETURNS TABLE (
  kind text,
  match_id uuid,
  round_number integer,
  side text,
  weapon text,
  shot_weapon text,
  hitgroup text,
  events integer,
  damage numeric
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH p AS (
    SELECT (e->>'m')::uuid AS m, e->>'k' AS k
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_pairs) = 'array' THEN p_pairs ELSE '[]'::jsonb END) e
    WHERE e ? 'm' AND e ? 'k'
    LIMIT 200
  ),
  dmg AS (
    SELECT
      d.match_id,
      d.round_number,
      ra.side AS side,
      d.weapon,
      (
        SELECT s.weapon FROM public.round_events s
        WHERE s.match_id = d.match_id AND s.event_type = 'weapon_fire'
          AND s.actor_steam_id = p.k AND s.tick = d.tick
        LIMIT 1
      ) AS shot_weapon,
      d.data->>'hitgroup' AS hitgroup,
      d.damage,
      (ra.side IS NOT NULL AND rv.side IS NOT NULL AND ra.side = rv.side) AS team
    FROM p
    JOIN public.round_events d
      ON d.match_id = p.m
     AND d.event_type = 'damage'
     AND d.actor_steam_id = p.k
     AND d.victim_steam_id IS NOT NULL
     AND d.victim_steam_id <> p.k
    LEFT JOIN public.round_players ra
      ON ra.match_id = d.match_id AND ra.round_number = d.round_number AND ra.participant_key = p.k
    LEFT JOIN public.round_players rv
      ON rv.match_id = d.match_id AND rv.round_number = d.round_number AND rv.participant_key = d.victim_steam_id
  )
  SELECT 'shot'::text, e.match_id, e.round_number, ra.side, e.weapon, NULL::text, NULL::text,
         count(*)::integer, NULL::numeric
  FROM p
  JOIN public.round_events e
    ON e.match_id = p.m AND e.event_type = 'weapon_fire' AND e.actor_steam_id = p.k
  LEFT JOIN public.round_players ra
    ON ra.match_id = e.match_id AND ra.round_number = e.round_number AND ra.participant_key = p.k
  GROUP BY e.match_id, e.round_number, ra.side, e.weapon
  UNION ALL
  SELECT 'damage'::text, match_id, round_number, side, weapon, shot_weapon, hitgroup,
         count(*)::integer, sum(damage)
  FROM dmg WHERE NOT team
  GROUP BY match_id, round_number, side, weapon, shot_weapon, hitgroup
  UNION ALL
  SELECT 'team_damage'::text, match_id, NULL::integer, NULL::text, NULL::text, NULL::text,
         NULL::text, count(*)::integer, sum(damage)
  FROM dmg WHERE team
  GROUP BY match_id;
$$;

REVOKE ALL ON FUNCTION public.arsenal_kill_rows(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.arsenal_usage_rows(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.arsenal_kill_rows(jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.arsenal_usage_rows(jsonb) TO authenticated, service_role;
