-- Missão 3 (Frente 3) — Command Center: administrator e-mail alerts.
--
-- * admin_alert_settings: one row, the recipient (configurable by an admin master; seeded with
--   ia@gamepro.academy, the address the owner chose) and an on/off switch.
-- * admin_alert_log: one row per alert occurrence (dedupe_key UNIQUE). An alert is e-mailed only
--   when its row is newly inserted, so a retry, a double click or two server instances never
--   send it twice. The e-mail itself also carries the same idempotency key (email_delivery_logs).
-- Service role only for the tables; the admin RPCs check is_admin_master(auth.uid()).

CREATE TABLE IF NOT EXISTS public.admin_alert_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  recipient text NOT NULL CHECK (recipient ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' AND char_length(recipient) <= 200),
  enabled boolean NOT NULL DEFAULT true,
  updated_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.admin_alert_settings (id, recipient, enabled) VALUES (true, 'ia@gamepro.academy', true)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.admin_alert_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('team_request', 'team_request_updated')),
  dedupe_key text NOT NULL UNIQUE CHECK (char_length(dedupe_key) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  email_status text NULL CHECK (char_length(email_status) <= 60)
);
ALTER TABLE public.admin_alert_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_alert_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_alert_settings, public.admin_alert_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.admin_alert_settings, public.admin_alert_log TO service_role;

CREATE OR REPLACE FUNCTION public.admin_get_alert_settings()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT jsonb_build_object('recipient', recipient, 'enabled', enabled, 'updatedAt', updated_at)
            FROM public.admin_alert_settings WHERE id);
END $$;
REVOKE ALL ON FUNCTION public.admin_get_alert_settings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_alert_settings() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_set_alert_settings(_recipient text, _enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _old public.admin_alert_settings;
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _old FROM public.admin_alert_settings WHERE id;
  UPDATE public.admin_alert_settings
     SET recipient = lower(btrim(_recipient)), enabled = coalesce(_enabled, true),
         updated_by = auth.uid(), updated_at = now()
   WHERE id;
  INSERT INTO public.admin_audit_logs (admin_user_id, action, target_user_id, metadata)
  VALUES (auth.uid(), 'admin_alert_settings_updated', NULL,
          jsonb_build_object('recipient_changed', _old.recipient IS DISTINCT FROM lower(btrim(_recipient)),
                             'enabled', coalesce(_enabled, true)));
  RETURN public.admin_get_alert_settings();
END $$;
REVOKE ALL ON FUNCTION public.admin_set_alert_settings(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_alert_settings(text, boolean) TO authenticated, service_role;

-- claim one alert (service only): returns the recipient when THIS call inserted the row and
-- alerts are enabled; NULL when it was already claimed (dedup) or alerts are off.
CREATE OR REPLACE FUNCTION public.admin_alert_claim(_kind text, _dedupe text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s public.admin_alert_settings; _id bigint;
BEGIN
  SELECT * INTO _s FROM public.admin_alert_settings WHERE id;
  IF NOT FOUND OR NOT _s.enabled THEN RETURN NULL; END IF;
  INSERT INTO public.admin_alert_log (kind, dedupe_key) VALUES (_kind, _dedupe)
  ON CONFLICT (dedupe_key) DO NOTHING RETURNING id INTO _id;
  IF _id IS NULL THEN RETURN NULL; END IF;
  RETURN _s.recipient;
END $$;
REVOKE ALL ON FUNCTION public.admin_alert_claim(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_alert_claim(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_alert_mark(_dedupe text, _status text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.admin_alert_log SET email_status = left(_status, 60) WHERE dedupe_key = _dedupe;
$$;
REVOKE ALL ON FUNCTION public.admin_alert_mark(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_alert_mark(text, text) TO service_role;

-- Command Center: team numbers and pending actions (admin master)
CREATE OR REPLACE FUNCTION public.admin_command_center_teams()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'active', (SELECT count(*) FROM public.teams WHERE status = 'active'),
    'suspended', (SELECT count(*) FROM public.teams WHERE status = 'suspended'),
    'archived', (SELECT count(*) FROM public.teams WHERE status = 'archived'),
    'members', (SELECT count(*) FROM public.team_members m JOIN public.teams t ON t.id = m.team_id
                 WHERE m.left_at IS NULL AND t.status = 'active'),
    'published', (SELECT count(*) FROM public.teams WHERE status = 'active' AND is_public AND NOT publish_blocked),
    'pendingRequests', (SELECT count(*) FROM public.team_feature_requests WHERE status = 'pending'),
    'oldestPendingAt', (SELECT min(created_at) FROM public.team_feature_requests WHERE status = 'pending'),
    'teamDemos7d', (SELECT count(*) FROM public.team_demo_uploads WHERE created_at > now() - interval '7 days'),
    'projected7d', (SELECT count(*) FROM public.team_demo_distributions
                     WHERE state = 'projected' AND at > now() - interval '7 days'),
    'problemReports24h', (SELECT count(*) FROM public.demo_problem_reports WHERE created_at > now() - interval '24 hours')
  );
END $$;
REVOKE ALL ON FUNCTION public.admin_command_center_teams() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_command_center_teams() TO authenticated, service_role;
