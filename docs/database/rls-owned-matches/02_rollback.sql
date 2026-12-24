-- Rollback of 01_apply.sql: exact production expressions read on 2026-12-22.
BEGIN;
SET LOCAL lock_timeout = '3s';
-- lock_timeout counts per lock and statement_timeout per statement, so neither limits the whole change.
-- The API gives up at 8 s: this transaction ends (and undoes itself) at 7 s, whatever it is doing.
SET LOCAL transaction_timeout = '7s';
SET LOCAL statement_timeout = '3s';
-- All four locks first, in one statement: no table waits locked while another one is still busy.
LOCK TABLE public.round_events, public.match_rounds, public.round_players, public.match_participants
  IN ACCESS EXCLUSIVE MODE;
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
