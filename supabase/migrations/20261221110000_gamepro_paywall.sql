-- GamePro paywall for CS2 INSIGHTS (mission "Global Billing & Identity", 2026-12-21). Additive.
-- Prepared and tested, NOT enabled: insights mode stays 'open' (everyone signed in, as today) until the owner
-- authorizes 'gamepro' after the subscriber migration. In 'gamepro' mode, the Pass (Core entitlement
-- cs2pro:all_access, active or grace) or the admin role is required; the gate is server-side
-- (AI Coach: assertInsightsAccess in sendCoachMessage) and in the authenticated area (client routing).
-- Demo processing is NOT gated server-side: pipeline.functions.ts is part of the frozen /upload flow
-- (owner decision 26/11/2026); gating it needs the owner's authorization.
-- Real-DB check 2026-12-21 (rolled back): open=everyone; gamepro: paid/grace ok, none/other-app blocked,
-- admin_master always, clients can neither read nor switch the mode → 12/12.
CREATE TABLE IF NOT EXISTS public.gamepro_access_settings (
  key text PRIMARY KEY CHECK (key IN ('insights_mode')),
  value text NOT NULL CHECK (value IN ('open', 'gamepro')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.gamepro_access_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gamepro_access_settings FROM anon, authenticated;
INSERT INTO public.gamepro_access_settings (key, value) VALUES ('insights_mode', 'open')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.insights_mode()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT value FROM public.gamepro_access_settings WHERE key = 'insights_mode'), 'open');
$$;
REVOKE EXECUTE ON FUNCTION public.insights_mode() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.insights_mode() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.insights_access_ok_for(_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT _uid IS NOT NULL AND (
    public.insights_mode() = 'open'
    OR public.has_role(_uid, 'admin'::public.app_role)
    OR public.is_admin_master(_uid)
    OR EXISTS (
      SELECT 1 FROM public.gamepro_entitlements g, jsonb_array_elements(g.entitlements) x
       WHERE g.user_id = _uid AND x->>'app' = 'cs2pro' AND x->>'entitlement' = 'all_access'
         AND x->>'status' IN ('active', 'grace')));
$$;
REVOKE EXECUTE ON FUNCTION public.insights_access_ok_for(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.insights_access_ok_for(uuid) TO service_role;

-- The caller's own state: 'granted' or 'subscription_required'.
CREATE OR REPLACE FUNCTION public.my_insights_access()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN public.insights_access_ok_for((SELECT auth.uid())) THEN 'granted'
              ELSE 'subscription_required' END;
$$;
REVOKE EXECUTE ON FUNCTION public.my_insights_access() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_insights_access() TO authenticated;
