-- W6 (17/12/2026), Supabase advisor `anon_security_definer_function_executable`: three SECURITY
-- DEFINER *trigger* functions were executable by anon/authenticated through /rest/v1/rpc. A trigger
-- function cannot be called outside a trigger (PostgreSQL refuses), so this was not exploitable; the
-- grant is removed anyway. Triggers keep firing: EXECUTE on the function is only checked when the
-- trigger is created, never when it fires. Not destructive.
REVOKE ALL ON FUNCTION public.player_profiles_public_id_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.security_events_role_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.security_events_status_change() FROM PUBLIC, anon, authenticated;
