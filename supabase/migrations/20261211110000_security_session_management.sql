-- CS2 PRO Security Program — Phase 5: the account's own sessions and security overview.
--
-- Each function works ONLY on the caller's own rows (auth.uid()) and only for a fully active,
-- verified session (caller_account_access() = 'full': live session, active account, and the second
-- factor verified when the account chose MFA). No token, refresh token or IP address is returned.
-- Ending a session deletes its auth.sessions row (its refresh tokens go with it, ON DELETE CASCADE);
-- the PostgREST hook and requireActiveAccount then refuse that session's access token immediately.
-- "End all other sessions" / "sign out everywhere" use the auth server's own signOut scopes.
--
-- Rollback: DROP FUNCTION public.my_sessions(), public.revoke_my_session(uuid),
--           public.my_security_overview();

CREATE OR REPLACE FUNCTION public.my_sessions()
RETURNS TABLE (id uuid, created_at timestamptz, last_active_at timestamptz, user_agent text,
               aal text, is_current boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF public.caller_account_access() <> 'full' THEN
    RAISE EXCEPTION 'ACCOUNT_SESSION_INACTIVE' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT s.id, s.created_at,
           coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at),
           left(s.user_agent, 300),
           coalesce(s.aal::text, 'aal1'),
           s.id = public.caller_session_id()
      FROM auth.sessions s
     WHERE s.user_id = auth.uid()
       AND (s.not_after IS NULL OR s.not_after > now())
     ORDER BY (s.id = public.caller_session_id()) DESC,
              coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at) DESC
     LIMIT 50;
END $function$;

CREATE OR REPLACE FUNCTION public.revoke_my_session(_session_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE n integer;
BEGIN
  IF public.caller_account_access() <> 'full' THEN
    RAISE EXCEPTION 'ACCOUNT_SESSION_INACTIVE' USING ERRCODE = '42501';
  END IF;
  -- The current session is ended by signing out (the client also clears its own tokens).
  IF _session_id IS NULL OR _session_id = public.caller_session_id() THEN
    RAISE EXCEPTION 'SESSION_IS_CURRENT' USING ERRCODE = '22023';
  END IF;
  DELETE FROM auth.sessions WHERE id = _session_id AND user_id = auth.uid();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n = 1;
END $function$;

CREATE OR REPLACE FUNCTION public.my_security_overview()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE _uid uuid := auth.uid();
BEGIN
  IF public.caller_account_access() <> 'full' THEN
    RAISE EXCEPTION 'ACCOUNT_SESSION_INACTIVE' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'mfaDevices', (SELECT count(*) FROM auth.mfa_factors f
                    WHERE f.user_id = _uid AND f.status::text = 'verified'),
    'activeSessions', (SELECT count(*) FROM auth.sessions s
                        WHERE s.user_id = _uid AND (s.not_after IS NULL OR s.not_after > now())),
    'lastSignInAt', (SELECT p.last_login_at FROM public.profiles p WHERE p.id = _uid));
END $function$;

REVOKE ALL ON FUNCTION public.my_sessions() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_my_session(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_security_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_sessions() TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_my_session(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_security_overview() TO authenticated;
