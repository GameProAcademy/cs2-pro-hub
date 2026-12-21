-- Missão 4.0 (2026-12-21) — Pagamento Global — Liga/Desliga, lado CS2 INSIGHTS. Additive.
-- The GamePro Core is the single source of the commercial mode. It sends a signed `commercial.mode` event
-- (`payment_mode` free|paid, monotonic `version`); this function mirrors it into `insights_mode`:
--   free → 'open'    (everybody gets access through the global free mode; no fake subscription)
--   paid → 'gamepro' (paid features and NEW demos require an active GamePro Pass; admins keep access)
-- Older versions are ignored. Nothing else changes: accounts, demos, matches, reports and FACEIT links stay.
ALTER TABLE public.gamepro_access_settings DROP CONSTRAINT IF EXISTS gamepro_access_settings_key_check;
ALTER TABLE public.gamepro_access_settings ADD CONSTRAINT gamepro_access_settings_key_check
  CHECK (key IN ('insights_mode', 'core_mode_version'));
ALTER TABLE public.gamepro_access_settings DROP CONSTRAINT IF EXISTS gamepro_access_settings_value_check;
ALTER TABLE public.gamepro_access_settings ADD CONSTRAINT gamepro_access_settings_value_check
  CHECK ((key = 'insights_mode' AND value IN ('open', 'gamepro'))
         OR (key = 'core_mode_version' AND value ~ '^[0-9]{1,19}$'));
INSERT INTO public.gamepro_access_settings (key, value) VALUES ('core_mode_version', '0')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.gamepro_commercial_mode_event(_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _mode text := _data->>'payment_mode';
  _version text := _data->>'version';
  _current bigint;
BEGIN
  IF _mode NOT IN ('free', 'paid') OR coalesce(_version, '') !~ '^[0-9]{1,19}$' THEN
    RETURN jsonb_build_object('result', 'invalid');
  END IF;
  SELECT value::bigint INTO _current FROM public.gamepro_access_settings
   WHERE key = 'core_mode_version' FOR UPDATE;
  IF _current IS NOT NULL AND _current >= _version::bigint THEN
    RETURN jsonb_build_object('result', 'stale');
  END IF;
  UPDATE public.gamepro_access_settings SET value = _version, updated_at = now() WHERE key = 'core_mode_version';
  UPDATE public.gamepro_access_settings
     SET value = CASE WHEN _mode = 'free' THEN 'open' ELSE 'gamepro' END, updated_at = now()
   WHERE key = 'insights_mode';
  RETURN jsonb_build_object('result', 'updated', 'insights_mode', public.insights_mode());
END $$;
REVOKE EXECUTE ON FUNCTION public.gamepro_commercial_mode_event(jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamepro_commercial_mode_event(jsonb) TO service_role;
