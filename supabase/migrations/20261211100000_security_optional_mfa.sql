-- CS2 PRO Security Program — Phase 2: OPTIONAL multi-factor authentication (TOTP).
--
-- Owner decision: MFA is voluntary for everyone, administrators included. Nothing here requires a
-- second factor from an account that has not enrolled one: such sessions behave exactly as before.
--
-- An account that DID enrol (a verified factor in auth.mfa_factors) is only served when the
-- session itself reached AAL2 (auth.sessions.aal, written by the auth server after a successful
-- TOTP verification — never by the client). Until then the account access is 'mfa_required':
--   * every RESTRICTIVE policy keyed on caller_account_access() (full / reactivation) denies it;
--   * the PostgREST pre-request hook refuses the request with MFA_REQUIRED (42501);
--   * server functions refuse it through requireActiveAccount (src/lib/security).
-- So a password alone (or a stolen AAL1 session) cannot reach data or admin APIs of an account
-- that chose MFA, whether through the app or by calling the API directly.
--
-- Rollback: re-create both functions exactly as in 20261210120000_security_account_session_access
-- (the 'mfa_required' branch and the second IF are the only differences).

CREATE OR REPLACE FUNCTION public.caller_account_access()
RETURNS text
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH me AS (
    SELECT auth.uid() AS uid, public.caller_session_id() AS sid
  ), state AS (
    SELECT me.uid,
           EXISTS (SELECT 1 FROM auth.sessions s
                    WHERE s.id = me.sid AND s.user_id = me.uid
                      AND (s.not_after IS NULL OR s.not_after > now())) AS live,
           -- The session's own assurance level, as recorded by the auth server.
           (SELECT s.aal::text FROM auth.sessions s
             WHERE s.id = me.sid AND s.user_id = me.uid) AS aal,
           -- The account opted into MFA: at least one VERIFIED factor (unverified = enrolment
           -- in progress, which must not lock the account).
           EXISTS (SELECT 1 FROM auth.mfa_factors f
                    WHERE f.user_id = me.uid AND f.status::text = 'verified') AS mfa_enrolled,
           (SELECT p.status::text FROM public.profiles p WHERE p.id = me.uid) AS status,
           (SELECT l.deactivation_reason FROM public.account_lifecycle l WHERE l.user_id = me.uid) AS reason
      FROM me
  )
  SELECT CASE
    WHEN uid IS NULL OR NOT live THEN 'none'
    WHEN mfa_enrolled AND coalesce(aal, '') <> 'aal2' THEN 'mfa_required'
    WHEN status = 'active' THEN 'full'
    WHEN status = 'inactive' AND reason = 'inactivity' THEN 'reactivation'
    ELSE 'none'
  END
  FROM state
$function$;

CREATE OR REPLACE FUNCTION public.pgrst_check_request()
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  _access text;
BEGIN
  IF current_user <> 'authenticated' THEN
    RETURN;
  END IF;
  _access := public.caller_account_access();
  IF _access = 'none' THEN
    RAISE EXCEPTION 'ACCOUNT_SESSION_INACTIVE' USING ERRCODE = '42501',
      HINT = 'Sign in again.';
  END IF;
  IF _access = 'mfa_required' THEN
    -- Only the caller's own state is revealed (they opted into MFA themselves).
    RAISE EXCEPTION 'MFA_REQUIRED' USING ERRCODE = '42501',
      HINT = 'Verify your authenticator code.';
  END IF;
END $function$;
