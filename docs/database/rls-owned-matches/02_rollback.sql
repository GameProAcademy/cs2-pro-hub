-- Rollback of 01_apply.sql: exact production expressions read on 2026-12-22.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER POLICY round_events_select_own ON public.round_events
  USING (public.is_staff(auth.uid()) OR public.owns_canonical_match(match_id));
ALTER POLICY match_rounds_select_own ON public.match_rounds
  USING (public.is_staff(auth.uid()) OR public.owns_canonical_match(match_id));
ALTER POLICY "Players read their round players" ON public.round_players
  USING (public.owns_canonical_match(match_id));
ALTER POLICY "Players read their match participants" ON public.match_participants
  USING (public.owns_canonical_match(match_id));
DROP FUNCTION private.caller_canonical_match_ids();
COMMIT;
