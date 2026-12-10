-- CS2 PRO Security Hardening 1.0 — account lifecycle and old sessions (2026-12-10).
--
-- Problem (Lovable security findings "Deactivated users can still read …", "Disabled accounts can
-- still read their own profile"): an access token stays valid until it expires and the refresh token
-- keeps renewing it, and every own-row policy only checks ownership. An account deactivated by an
-- administrator, banned, or signed out everywhere could keep reading its private data.
--
-- Model (unchanged, see docs/mission3/DATA_RETENTION_AND_DELETION.md):
--   active                         → full access;
--   inactive, reason 'inactivity'  → restricted "reactivation" session: upload a demo and reactivate,
--                                    nothing else (route /reactivate, upload pipeline unchanged);
--   inactive, any other reason     → no access (administrator, ban).
--
-- What this migration does:
--   1. public.caller_account_access(): for THE CALLER only (no argument, nothing about anyone else),
--      'full' | 'reactivation' | 'none'. It also requires the token's session_id to still exist in
--      auth.sessions (Supabase: "check that the session_id claim corresponds to a row in
--      auth.sessions"), so a signed-out or revoked session stops working at once, not when the
--      access token expires.
--   2. A RESTRICTIVE policy on every table that holds private account data. Restrictive policies are
--      AND-ed with the existing permissive ones, so no older or future permissive policy can bypass
--      it. The upload/identification tables also accept the 'reactivation' session.
--   3. The same restriction on Storage (avatars: full; demos: full or reactivation).
--   4. Deactivation (any reason) deletes the account's sessions (and with them its refresh tokens).
--
-- Nothing is deleted or rewritten in user data. Idempotent. Rollback: drop the policies named
-- account_access_required / account_access_required_storage, restore account_lifecycle_on_status
-- from 20261209110000, drop the two functions.

CREATE OR REPLACE FUNCTION public.caller_session_id()
RETURNS uuid LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN (auth.jwt() ->> 'session_id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    THEN (auth.jwt() ->> 'session_id')::uuid
  END
$$;

CREATE OR REPLACE FUNCTION public.caller_account_access()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH me AS (
    SELECT auth.uid() AS uid, public.caller_session_id() AS sid
  ), state AS (
    SELECT me.uid,
           EXISTS (SELECT 1 FROM auth.sessions s
                    WHERE s.id = me.sid AND s.user_id = me.uid
                      AND (s.not_after IS NULL OR s.not_after > now())) AS live,
           (SELECT p.status::text FROM public.profiles p WHERE p.id = me.uid) AS status,
           (SELECT l.deactivation_reason FROM public.account_lifecycle l WHERE l.user_id = me.uid) AS reason
      FROM me
  )
  SELECT CASE
    WHEN uid IS NULL OR NOT live THEN 'none'
    WHEN status = 'active' THEN 'full'
    WHEN status = 'inactive' AND reason = 'inactivity' THEN 'reactivation'
    ELSE 'none'
  END
  FROM state
$$;
REVOKE ALL ON FUNCTION public.caller_session_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.caller_account_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_session_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.caller_account_access() TO authenticated, service_role;

-- 2. Restrictive policies. Tables that only exist in some environments are skipped.
DO $$
DECLARE
  t text;
  -- private account / player / team data: full access only
  full_only text[] := ARRAY[
    'adaptive_training_plan_versions','adaptive_training_plans','adaptive_training_sessions',
    'analyses','analysis_findings','coach_conversations','coach_identity','coach_messages',
    'coach_preferences','death_feedback','faceit_sync_jobs','gamers_club_profile_snapshots',
    'gamers_club_sync_jobs','guided_tour_progress','identity_correlation_evidence','match_features',
    'match_flash_assist_provenance','match_metrics','match_rounds','match_series','match_sources',
    'match_trajectories','moment_bookmarks','moment_collection_items','moment_collections',
    'notification_campaign_translations','notification_campaigns','notification_preferences',
    'notification_segments','notifications','player_achievements','player_connections',
    'player_dna_snapshots','player_goal_notes','player_goals','player_identities',
    'player_profile_goals','player_profile_roles','player_score_snapshots',
    'raw_demo_evidence_reports','raw_evidence_artifacts','raw_evidence_chunks','round_events',
    'round_players','round_trajectories','tactical_annotations','team_admin_events',
    'team_applications','team_board_favorites','team_board_ops','team_board_shapes',
    'team_board_versions','team_boards','team_demo_distributions','team_demo_uploads',
    'team_events','team_feature_requests','team_invites','team_match_mvp','team_match_players',
    'team_matches','team_members','team_opponent_matches','team_opponents','team_player_favorites',
    'team_player_preferences','team_recruitment_listings','team_review_actions','team_reviews',
    'team_roster_history','team_tryouts','teams','terms_acceptances','training_plan_items',
    'training_plans','user_roles','admin_audit_logs'];
  -- read by the upload / identification flow, which the reactivation session needs
  reactivation_ok text[] := ARRAY[
    'profiles','player_profiles','player_nickname_history','uploads','demo_jobs',
    'demo_job_dispatch_failures','demo_identity_decisions','demo_problem_reports','matches',
    'match_participants'];
BEGIN
  FOREACH t IN ARRAY full_only LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS account_access_required ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY account_access_required ON public.%I AS RESTRICTIVE FOR ALL TO authenticated '
        'USING ((SELECT public.caller_account_access()) = ''full'') '
        'WITH CHECK ((SELECT public.caller_account_access()) = ''full'')', t);
    END IF;
  END LOOP;
  FOREACH t IN ARRAY reactivation_ok LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS account_access_required ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY account_access_required ON public.%I AS RESTRICTIVE FOR ALL TO authenticated '
        'USING ((SELECT public.caller_account_access()) IN (''full'', ''reactivation'')) '
        'WITH CHECK ((SELECT public.caller_account_access()) IN (''full'', ''reactivation''))', t);
    END IF;
  END LOOP;
END $$;

-- 3. Storage: same rule for every file operation of a signed-in user.
DROP POLICY IF EXISTS account_access_required_storage ON storage.objects;
CREATE POLICY account_access_required_storage ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING (CASE WHEN bucket_id = 'demos'
              THEN (SELECT public.caller_account_access()) IN ('full', 'reactivation')
              ELSE (SELECT public.caller_account_access()) = 'full' END)
  WITH CHECK (CASE WHEN bucket_id = 'demos'
              THEN (SELECT public.caller_account_access()) IN ('full', 'reactivation')
              ELSE (SELECT public.caller_account_access()) = 'full' END);

-- 4. Deactivation ends every session of the account (refresh tokens go with them). The person can
-- still sign in again: an inactivity deactivation then gets the restricted reactivation session,
-- anything else is refused at sign-in (checkSignIn).
CREATE OR REPLACE FUNCTION public.revoke_account_sessions(_user_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
  DELETE FROM auth.sessions WHERE user_id = _user_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.revoke_account_sessions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_account_sessions(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.account_lifecycle_on_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF NEW.status::text = 'inactive' AND OLD.status::text <> 'inactive' THEN
    INSERT INTO public.account_lifecycle (user_id, deactivation_reason, deactivated_at)
    VALUES (NEW.id, coalesce(nullif(current_setting('cs2.deactivation_reason', true), ''), 'admin'), now())
    ON CONFLICT (user_id) DO UPDATE
      SET deactivation_reason = coalesce(nullif(current_setting('cs2.deactivation_reason', true), ''), 'admin'),
          deactivated_at = now(), updated_at = now();
    -- Security Hardening 1.0: old sessions stop at once (see caller_account_access).
    PERFORM public.revoke_account_sessions(NEW.id);
  ELSIF NEW.status::text = 'active' AND OLD.status::text <> 'active' THEN
    UPDATE public.account_lifecycle
       SET deactivation_reason = NULL, deactivated_at = NULL, inactivity_warned_at = NULL,
           reactivated_at = now(), updated_at = now()
     WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END $function$;

-- 5. PostgREST pre-request check: covers every REST request of a signed-in user, including
-- SECURITY DEFINER RPCs (which bypass the policies above). A session in state 'none' (revoked,
-- signed out, administrator deactivation, ban, deleted account) is refused with 403 before the
-- request runs. Anonymous requests and the service role are not affected. The reactivation session
-- keeps working (its limits come from the policies above and from the RPCs themselves).
CREATE OR REPLACE FUNCTION public.pgrst_check_request()
RETURNS void LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
  IF current_user = 'authenticated' AND public.caller_account_access() = 'none' THEN
    RAISE EXCEPTION 'ACCOUNT_SESSION_INACTIVE' USING ERRCODE = '42501',
      HINT = 'Sign in again.';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.pgrst_check_request() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pgrst_check_request() TO anon, authenticated, service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN
    EXECUTE 'ALTER ROLE authenticator SET pgrst.db_pre_request = ''public.pgrst_check_request''';
    NOTIFY pgrst, 'reload config';
  END IF;
END $$;
