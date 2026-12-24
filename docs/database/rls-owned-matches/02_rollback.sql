-- Rollback of 01_apply.sql: exact production expressions read on 2026-12-22.
BEGIN;
-- Every lock of this change, all or none, before anything is changed.
-- On Supabase, ALTER POLICY run by postgres also locks about 23 tables of auth, storage and realtime
-- (supautils.policy_grants), auth.sessions included: sign-in and the whole API wait while this transaction
-- is open, not only the readers of the four tables. The ALTER POLICY below repeats the role the policy already
-- has, so it changes nothing; it is there to take those locks now. Each lock waits 100 ms at most, far below
-- deadlock_timeout (1 s): if one is not free, everything is released and the attempt is repeated.
SET LOCAL statement_timeout = '20s';
SET LOCAL lock_timeout = '100ms';
DO $lock$
DECLARE give_up constant timestamptz := clock_timestamp() + interval '15 seconds';
BEGIN
  LOOP
    BEGIN
      LOCK TABLE public.round_events, public.match_rounds, public.round_players, public.match_participants
        IN ACCESS EXCLUSIVE MODE NOWAIT;
      ALTER POLICY round_events_select_own ON public.round_events TO authenticated;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF clock_timestamp() > give_up THEN
        RAISE EXCEPTION 'tables busy for 15 s: nothing was changed, run again at a quieter moment';
      END IF;
    END;
    PERFORM pg_sleep(0.05);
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
