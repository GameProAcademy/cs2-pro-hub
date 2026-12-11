-- CS2 PRO Security Program — Phase 9: append-only security event log.
--
-- One narrow table for security-relevant facts (sign-in second step, sessions, uploads, Coach,
-- worker, roles). It never stores passwords, tokens, cookies, secrets, API keys or verification
-- codes: callers pass minimal context, and record_security_event() drops any context key that
-- looks like a credential. Rows cannot be updated; they can only be deleted by the retention
-- job (180 days). Only the service role writes; only the master admin reads (Command Center).
--
-- Rollback: DROP TABLE public.security_events CASCADE; DROP FUNCTION public.record_security_event(
--   text, text, text, text, uuid, uuid, text, text, uuid, text, jsonb);
--   DROP FUNCTION public.security_events_retention(); restore admin_alert_log_kind_check without
--   'security_incident'; cron.unschedule('security-events-retention').

CREATE TABLE IF NOT EXISTS public.security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  event_type text NOT NULL CHECK (event_type ~ '^[a-z0-9_]+(\.[a-z0-9_]+){1,3}$' AND char_length(event_type) <= 64),
  severity text NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  outcome text NOT NULL CHECK (outcome IN ('success', 'failure', 'denied', 'limited', 'error')),
  source text NOT NULL CHECK (source IN ('app', 'db', 'worker', 'auth', 'coach', 'pipeline', 'admin')),
  user_id uuid NULL,
  session_id uuid NULL,
  resource text NULL CHECK (char_length(resource) <= 120),
  request_id text NULL CHECK (char_length(request_id) <= 80),
  job_id uuid NULL,
  client_hash text NULL CHECK (client_hash ~ '^[a-f0-9]{16,64}$'),
  context jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(context) = 'object' AND pg_column_size(context) <= 2048)
);
CREATE INDEX IF NOT EXISTS security_events_time_idx ON public.security_events (occurred_at DESC);
CREATE INDEX IF NOT EXISTS security_events_user_idx ON public.security_events (user_id, occurred_at DESC) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS security_events_type_idx ON public.security_events (event_type, occurred_at DESC);

ALTER TABLE public.security_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.security_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.security_events TO authenticated;
GRANT ALL ON public.security_events TO service_role;

DROP POLICY IF EXISTS security_events_master_read ON public.security_events;
CREATE POLICY security_events_master_read ON public.security_events
  FOR SELECT TO authenticated USING (public.is_admin_master(auth.uid()));
DROP POLICY IF EXISTS account_access_required ON public.security_events;
CREATE POLICY account_access_required ON public.security_events AS RESTRICTIVE
  FOR ALL TO authenticated USING (public.caller_account_access() = 'full');

-- Tamper protection: no UPDATE ever; DELETE only from the retention job.
CREATE OR REPLACE FUNCTION public.security_events_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $function$
BEGIN
  IF TG_OP IN ('UPDATE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'SECURITY_EVENTS_APPEND_ONLY' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' AND coalesce(current_setting('cs2pro.security_events_retention', true), '') <> 'on' THEN
    RAISE EXCEPTION 'SECURITY_EVENTS_APPEND_ONLY' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS security_events_guard ON public.security_events;
CREATE TRIGGER security_events_guard BEFORE UPDATE OR DELETE ON public.security_events
  FOR EACH ROW EXECUTE FUNCTION public.security_events_guard();
DROP TRIGGER IF EXISTS security_events_no_truncate ON public.security_events;
CREATE TRIGGER security_events_no_truncate BEFORE TRUNCATE ON public.security_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.security_events_guard();

-- Writer: service role only. Credential-looking context keys are dropped, values are bounded.
CREATE OR REPLACE FUNCTION public.record_security_event(
  _event_type text, _severity text, _outcome text, _source text,
  _user_id uuid DEFAULT NULL, _session_id uuid DEFAULT NULL, _resource text DEFAULT NULL,
  _request_id text DEFAULT NULL, _job_id uuid DEFAULT NULL, _client_hash text DEFAULT NULL,
  _context jsonb DEFAULT '{}'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE _id uuid; _clean jsonb := '{}'::jsonb; _k text; _v jsonb;
BEGIN
  IF _context IS NOT NULL AND jsonb_typeof(_context) = 'object' THEN
    FOR _k, _v IN SELECT key, value FROM jsonb_each(_context) LOOP
      CONTINUE WHEN _k ~* '(pass|token|secret|code|otp|cookie|authori|api_?key|bearer|jwt|signature|hmac)';
      CONTINUE WHEN jsonb_typeof(_v) IN ('object', 'array');
      _clean := _clean || jsonb_build_object(left(_k, 40),
        CASE WHEN jsonb_typeof(_v) = 'string' THEN to_jsonb(left(_v #>> '{}', 120)) ELSE _v END);
    END LOOP;
  END IF;
  INSERT INTO public.security_events (event_type, severity, outcome, source, user_id, session_id,
    resource, request_id, job_id, client_hash, context)
  VALUES (_event_type, _severity, _outcome, _source, _user_id, _session_id, left(_resource, 120),
    left(_request_id, 80), _job_id, _client_hash, _clean)
  RETURNING id INTO _id;
  RETURN _id;
END $function$;
REVOKE ALL ON FUNCTION public.record_security_event(text, text, text, text, uuid, uuid, text, text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_security_event(text, text, text, text, uuid, uuid, text, text, uuid, text, jsonb) TO service_role;

-- Retention: 180 days (enough for an investigation window, proportional for 10–1000 accounts).
CREATE OR REPLACE FUNCTION public.security_events_retention()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE n integer;
BEGIN
  PERFORM set_config('cs2pro.security_events_retention', 'on', true);
  DELETE FROM public.security_events WHERE occurred_at < now() - interval '180 days';
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('cs2pro.security_events_retention', '', true);
  RETURN n;
END $function$;
REVOKE ALL ON FUNCTION public.security_events_retention() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_events_retention() TO service_role;

-- Database-side facts: role grants/revocations and account status changes.
CREATE OR REPLACE FUNCTION public.security_events_role_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
  PERFORM public.record_security_event('account.role_changed',
    CASE WHEN coalesce(NEW.role, OLD.role)::text LIKE 'admin%' THEN 'critical' ELSE 'warning' END,
    'success', 'db', coalesce(NEW.user_id, OLD.user_id), NULL, 'user_roles', NULL, NULL, NULL,
    jsonb_build_object('op', lower(TG_OP), 'role', coalesce(NEW.role, OLD.role)::text,
                       'by', auth.uid()));
  RETURN coalesce(NEW, OLD);
END $function$;
DROP TRIGGER IF EXISTS security_events_role_change ON public.user_roles;
CREATE TRIGGER security_events_role_change AFTER INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.security_events_role_change();

CREATE OR REPLACE FUNCTION public.security_events_status_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.record_security_event('account.status_changed', 'warning', 'success', 'db',
      NEW.id, NULL, 'profiles', NULL, NULL, NULL,
      jsonb_build_object('from', OLD.status::text, 'to', NEW.status::text, 'by', auth.uid()));
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS security_events_status_change ON public.profiles;
CREATE TRIGGER security_events_status_change AFTER UPDATE OF status ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.security_events_status_change();

-- Session revocation by the owner (Phase 5) is now recorded as well.
CREATE OR REPLACE FUNCTION public.revoke_my_session(_session_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE n integer;
BEGIN
  IF public.caller_account_access() <> 'full' THEN
    RAISE EXCEPTION 'ACCOUNT_SESSION_INACTIVE' USING ERRCODE = '42501';
  END IF;
  IF _session_id IS NULL OR _session_id = public.caller_session_id() THEN
    RAISE EXCEPTION 'SESSION_IS_CURRENT' USING ERRCODE = '22023';
  END IF;
  DELETE FROM auth.sessions WHERE id = _session_id AND user_id = auth.uid();
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 1 THEN
    PERFORM public.record_security_event('session.revoked', 'info', 'success', 'db', auth.uid(),
      public.caller_session_id(), 'auth.sessions', NULL, NULL, NULL, '{}'::jsonb);
  END IF;
  RETURN n = 1;
END $function$;

-- Security incidents can reach the administrators through the existing alert channel.
ALTER TABLE public.admin_alert_log DROP CONSTRAINT IF EXISTS admin_alert_log_kind_check;
ALTER TABLE public.admin_alert_log ADD CONSTRAINT admin_alert_log_kind_check
  CHECK (kind IN ('team_request', 'team_request_updated', 'security_incident'));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'security-events-retention';
    PERFORM cron.schedule('security-events-retention', '53 3 * * *', 'SELECT public.security_events_retention()');
  END IF;
END $$;
