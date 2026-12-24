-- Rollback of 01_apply.sql: exact production expressions read on 2026-12-22.
BEGIN;
-- The four locks, all or none. NOWAIT: never waits while holding one, so it cannot deadlock with a reader
-- nor make readers queue behind it; if a table is busy it lets go of everything and tries again.
SET LOCAL statement_timeout = '20s';
DO $lock$
DECLARE give_up constant timestamptz := clock_timestamp() + interval '15 seconds';
BEGIN
  LOOP
    BEGIN
      LOCK TABLE public.round_events, public.match_rounds, public.round_players, public.match_participants
        IN ACCESS EXCLUSIVE MODE NOWAIT;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF clock_timestamp() > give_up THEN
        RAISE EXCEPTION 'tables busy for 15 s: nothing was changed, run again at a quieter moment';
      END IF;
    END;
    PERFORM pg_sleep(0.02);
  END LOOP;
END
$lock$;
-- From here on the tables are locked. The API gives up at 8 s: this transaction ends, and undoes itself,
-- 7 s after this line whatever it is doing.
SET LOCAL transaction_timeout = '7s';
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '3s';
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
