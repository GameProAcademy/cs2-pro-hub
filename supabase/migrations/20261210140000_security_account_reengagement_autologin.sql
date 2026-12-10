-- Account reengagement and inactivity (2026-12-10, owner request).
--
--  * ONE admin switch (Gestão de usuários) turns on/off, together, the reminder e-mails at 7/14/21/28
--    days without access and the deactivation at 30 days. Default ON.
--  * "Without access" is measured on REAL activity: the latest of sign-in (profiles.last_login_at),
--    account creation and the last refresh of any of the account's sessions (auth.sessions).
--    A player who keeps using the app through a saved session is never treated as inactive.
--  * The sequence is tied to that activity anchor: any new activity starts a new cycle (the
--    pending reminders are cancelled and the count restarts from zero).
--  * A reminder is sent at most once per stage and cycle, and only the highest stage due (a
--    long-absent account is not flooded with 4 e-mails at once).
--  * Deactivation at 30 days only after the 28-day e-mail was sent at least 2 days earlier, so
--    nobody is deactivated without notice (also the first time the switch is turned on).
--  * Opt-out ("stop receiving these reminders") stops stages 1–3. Stage 4 is the service notice
--    that precedes deactivation and is always sent (transactional wording for opted-out accounts).
--  * One-click sign-in links ("autologin") and opt-out links: random tokens, only their SHA-256 is
--    stored. Sign-in links: single use, 7 days, void once the person signs in again.
-- Nothing in user data is deleted. Idempotent.

-- 1. switch -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.account_lifecycle_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  inactivity_enabled boolean NOT NULL DEFAULT true,
  updated_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.account_lifecycle_settings (id, inactivity_enabled) VALUES (true, true)
ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.account_lifecycle_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_lifecycle_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_lifecycle_settings TO service_role;

CREATE OR REPLACE FUNCTION public.admin_get_lifecycle_settings()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT jsonb_build_object('inactivityEnabled', s.inactivity_enabled, 'updatedAt', s.updated_at)
            FROM public.account_lifecycle_settings s WHERE s.id);
END $$;
REVOKE ALL ON FUNCTION public.admin_get_lifecycle_settings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_lifecycle_settings() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_set_lifecycle_settings(_inactivity_enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  IF _inactivity_enabled IS NULL THEN RAISE EXCEPTION 'ADMIN_BAD_INPUT' USING ERRCODE = '22023'; END IF;
  UPDATE public.account_lifecycle_settings
     SET inactivity_enabled = _inactivity_enabled, updated_by = auth.uid(), updated_at = now()
   WHERE id;
  RETURN public.admin_get_lifecycle_settings();
END $$;
REVOKE ALL ON FUNCTION public.admin_set_lifecycle_settings(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_lifecycle_settings(boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.account_lifecycle_enabled()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT s.inactivity_enabled FROM public.account_lifecycle_settings s WHERE s.id), false)
$$;
REVOKE ALL ON FUNCTION public.account_lifecycle_enabled() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_lifecycle_enabled() TO service_role;

-- 2. activity anchor ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.account_last_activity(_user_id uuid)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT greatest(
           p.created_at,
           p.last_login_at,
           (SELECT max(greatest(s.updated_at, s.refreshed_at AT TIME ZONE 'UTC'))
              FROM auth.sessions s WHERE s.user_id = p.id))
    FROM public.profiles p WHERE p.id = _user_id
$$;
REVOKE ALL ON FUNCTION public.account_last_activity(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_last_activity(uuid) TO service_role;

-- 3. reminders ----------------------------------------------------------------------------------
ALTER TABLE public.account_lifecycle ADD COLUMN IF NOT EXISTS reengagement_opt_out_at timestamptz NULL;

CREATE TABLE IF NOT EXISTS public.account_reengagement_sends (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cycle_anchor timestamptz NOT NULL,
  stage smallint NOT NULL CHECK (stage BETWEEN 1 AND 4),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, cycle_anchor, stage)
);
ALTER TABLE public.account_reengagement_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_reengagement_sends FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_reengagement_sends TO service_role;

-- Accounts that can receive lifecycle mail at all: active players (never administrators).
CREATE OR REPLACE FUNCTION public.account_reengagement_due(_limit int DEFAULT 200)
RETURNS TABLE (user_id uuid, stage smallint, cycle_anchor timestamptz, opted_out boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH base AS (
    SELECT p.id, a.anchor, (l.reengagement_opt_out_at IS NOT NULL) AS opted_out,
           least(4, floor(extract(epoch FROM (now() - a.anchor)) / 604800))::smallint AS stage
      FROM public.profiles p
      CROSS JOIN LATERAL (SELECT public.account_last_activity(p.id) AS anchor) a
      LEFT JOIN public.account_lifecycle l ON l.user_id = p.id
     WHERE p.status::text = 'active'
       AND p.role::text NOT IN ('admin', 'admin_master')
       AND NOT EXISTS (SELECT 1 FROM public.user_roles r
                        WHERE r.user_id = p.id AND r.role IN ('admin'::public.app_role, 'admin_master'::public.app_role))
       AND p.email IS NOT NULL
       AND a.anchor < now() - interval '7 days'
  )
  SELECT b.id, b.stage, b.anchor, b.opted_out
    FROM base b
   WHERE b.stage >= 1
     AND (NOT b.opted_out OR b.stage = 4)
     AND NOT EXISTS (SELECT 1 FROM public.account_reengagement_sends s
                      WHERE s.user_id = b.id AND s.cycle_anchor = b.anchor AND s.stage >= b.stage)
   ORDER BY b.anchor
   LIMIT greatest(1, least(_limit, 1000))
$$;
REVOKE ALL ON FUNCTION public.account_reengagement_due(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_reengagement_due(int) TO service_role;

CREATE OR REPLACE FUNCTION public.account_reengagement_mark(_user_id uuid, _cycle_anchor timestamptz, _stage smallint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.account_reengagement_sends (user_id, cycle_anchor, stage)
  VALUES (_user_id, _cycle_anchor, _stage) ON CONFLICT DO NOTHING;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.account_reengagement_mark(uuid, timestamptz, smallint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_reengagement_mark(uuid, timestamptz, smallint) TO service_role;

-- 4. deactivation at 30 days (after the 28-day e-mail, ≥ 2 days ago) ------------------------------
CREATE OR REPLACE FUNCTION public.account_inactivity_deactivation_due(_limit int DEFAULT 200)
RETURNS TABLE (user_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id
    FROM public.profiles p
    CROSS JOIN LATERAL (SELECT public.account_last_activity(p.id) AS anchor) a
   WHERE p.status::text = 'active'
     AND p.role::text NOT IN ('admin', 'admin_master')
     AND NOT EXISTS (SELECT 1 FROM public.user_roles r
                      WHERE r.user_id = p.id AND r.role IN ('admin'::public.app_role, 'admin_master'::public.app_role))
     AND a.anchor < now() - interval '30 days'
     AND EXISTS (SELECT 1 FROM public.account_reengagement_sends s
                  WHERE s.user_id = p.id AND s.cycle_anchor = a.anchor AND s.stage = 4
                    AND s.sent_at < now() - interval '2 days')
   ORDER BY a.anchor
   LIMIT greatest(1, least(_limit, 1000))
$$;
REVOKE ALL ON FUNCTION public.account_inactivity_deactivation_due(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_inactivity_deactivation_due(int) TO service_role;

-- The previous candidates (23-day warning) are retired; the deactivation re-checks the new rule
-- and the switch inside the same transaction.
CREATE OR REPLACE FUNCTION public.account_inactivity_candidates(_stage text, _limit int DEFAULT 200)
RETURNS TABLE (user_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT d.user_id FROM public.account_inactivity_deactivation_due(_limit) d
   WHERE _stage = 'deactivate' AND public.account_lifecycle_enabled()
$$;
REVOKE ALL ON FUNCTION public.account_inactivity_candidates(text, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_inactivity_candidates(text, int) TO service_role;

CREATE OR REPLACE FUNCTION public.account_deactivate_inactive(_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.account_lifecycle_enabled() THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.account_inactivity_deactivation_due(1000) c WHERE c.user_id = _user_id) THEN
    RETURN false;
  END IF;
  PERFORM set_config('cs2.deactivation_reason', 'inactivity', true);
  UPDATE public.profiles SET status = 'inactive' WHERE id = _user_id AND status::text = 'active';
  INSERT INTO public.account_lifecycle_events (action, user_id) VALUES ('deactivated_inactivity', _user_id);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.account_deactivate_inactive(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_deactivate_inactive(uuid) TO service_role;

-- 5. e-mail links (one-click sign-in, opt-out) ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.account_email_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('autologin', 'unsubscribe')),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NULL,
  used_at timestamptz NULL,
  CHECK (purpose <> 'autologin' OR expires_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS account_email_links_user_idx ON public.account_email_links (user_id, purpose);
ALTER TABLE public.account_email_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_email_links FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_email_links TO service_role;

CREATE OR REPLACE FUNCTION public.account_email_link_issue(_user_id uuid, _purpose text, _token_hash text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.account_email_links (user_id, purpose, token_hash, expires_at)
  VALUES (_user_id, _purpose, _token_hash,
          CASE WHEN _purpose = 'autologin' THEN now() + interval '7 days' END);
END $$;
REVOKE ALL ON FUNCTION public.account_email_link_issue(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_email_link_issue(uuid, text, text) TO service_role;

-- Single use, 7 days, void when the person signed in after the link was issued. Returns the
-- account and where it may go: 'active' (normal sign-in), 'reactivate' (deactivated for
-- inactivity → restricted reactivation session) or 'blocked' (administrator / ban). A blocked
-- or unknown link consumes nothing it should not: the row is used anyway (single use).
CREATE OR REPLACE FUNCTION public.account_email_link_consume_autologin(_token_hash text)
RETURNS TABLE (user_id uuid, email text, verdict text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _link public.account_email_links; _p public.profiles; _reason text;
BEGIN
  UPDATE public.account_email_links k SET used_at = now()
   WHERE k.token_hash = _token_hash AND k.purpose = 'autologin' AND k.used_at IS NULL
     AND k.expires_at > now()
  RETURNING * INTO _link;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO _p FROM public.profiles WHERE id = _link.user_id;
  IF NOT FOUND OR _p.email IS NULL THEN RETURN; END IF;
  IF _p.last_login_at IS NOT NULL AND _p.last_login_at > _link.created_at THEN RETURN; END IF;
  SELECT l.deactivation_reason INTO _reason FROM public.account_lifecycle l WHERE l.user_id = _p.id;
  RETURN QUERY SELECT _p.id, _p.email::text,
    CASE WHEN _p.status::text = 'active' THEN 'active'
         WHEN _reason = 'inactivity' THEN 'reactivate'
         ELSE 'blocked' END;
END $$;
REVOKE ALL ON FUNCTION public.account_email_link_consume_autologin(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_email_link_consume_autologin(text) TO service_role;

CREATE OR REPLACE FUNCTION public.account_email_unsubscribe(_token_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid uuid;
BEGIN
  SELECT k.user_id INTO _uid FROM public.account_email_links k
   WHERE k.token_hash = _token_hash AND k.purpose = 'unsubscribe';
  IF _uid IS NULL THEN RETURN false; END IF;
  INSERT INTO public.account_lifecycle (user_id, reengagement_opt_out_at) VALUES (_uid, now())
  ON CONFLICT (user_id) DO UPDATE
    SET reengagement_opt_out_at = coalesce(public.account_lifecycle.reengagement_opt_out_at, now()),
        updated_at = now();
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.account_email_unsubscribe(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_email_unsubscribe(text) TO service_role;
