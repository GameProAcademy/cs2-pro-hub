-- PROPOSAL — NOT APPLIED. Not in supabase/migrations on purpose. Needs the owner's approval.
-- Reads of round_events, round_players, match_participants and match_rounds: the set of matches the caller owns
-- is computed once per scan node instead of calling owns_canonical_match() for every row.
-- Unchanged: owns_canonical_match, is_staff, caller_account_access, MFA, the restrictive
-- account_access_required policies, table grants, arsenal_usage_rows, arsenal_kill_rows,
-- match_result_inputs, and every other policy that calls owns_canonical_match.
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

-- Same three ownership branches as public.owns_canonical_match, returned as a set.
-- No argument: a caller can only ever ask about itself.
CREATE FUNCTION private.caller_canonical_match_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
ROWS 50
AS $function$
  SELECT m.id
    FROM public.player_profiles p
    JOIN public.matches m ON m.player_id = p.id
   WHERE p.user_id = (SELECT auth.uid())
  UNION
  SELECT mp.match_id
    FROM public.player_profiles p
    JOIN public.match_participants mp ON mp.internal_player_id = p.id
   WHERE p.user_id = (SELECT auth.uid())
  UNION
  SELECT j.match_id
    FROM public.demo_jobs j
   WHERE j.user_id = (SELECT auth.uid()) AND j.match_id IS NOT NULL
$function$;

-- Explicit: the owner must be postgres (owner of the tables read, bypassrls). Any other role that
-- cannot do this fails here and the whole transaction is undone.
ALTER FUNCTION private.caller_canonical_match_ids() OWNER TO postgres;

-- EXECUTE is needed because a policy runs as the querying role. `authenticated` has no USAGE on
-- schema private, so the function cannot be called by name, only through the policies.
REVOKE ALL ON FUNCTION private.caller_canonical_match_ids() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION private.caller_canonical_match_ids() TO authenticated;

-- ALTER POLICY: name, command, role and permissive flag stay as they are; only USING changes.
ALTER POLICY round_events_select_own ON public.round_events
  USING (
    (SELECT public.is_staff((SELECT auth.uid())))
    OR match_id IN (SELECT private.caller_canonical_match_ids())
  );

ALTER POLICY match_rounds_select_own ON public.match_rounds
  USING (
    (SELECT public.is_staff((SELECT auth.uid())))
    OR match_id IN (SELECT private.caller_canonical_match_ids())
  );

ALTER POLICY "Players read their round players" ON public.round_players
  USING (match_id IN (SELECT private.caller_canonical_match_ids()));

ALTER POLICY "Players read their match participants" ON public.match_participants
  USING (match_id IN (SELECT private.caller_canonical_match_ids()));

COMMIT;
