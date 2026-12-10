-- 2026-12-10 (owner request) — two separate switches and the public support form.
--
-- 1. Two switches (Admin → Gestão de usuários → Configurações), both default ON:
--      reminders_enabled    — reminder e-mails at 7 / 14 / 21 / 28 days without access;
--      deactivation_enabled — deactivation at 30 days.
--    Nobody is ever deactivated without a notice that announced it:
--      * deactivation ON  → at 28 days a notice that ANNOUNCES the deactivation is always sent
--        (the persuasive reminder when reminders are ON and the person did not opt out; the plain
--        service notice otherwise), and deactivation needs that notice ≥ 2 days earlier;
--      * deactivation OFF → the 28-day reminder (when reminders are ON) never mentions a
--        deactivation. If deactivation is turned ON later, a notice that announces it is sent
--        first, even if a 28-day reminder already went out in the cycle.
-- 2. Public support form (the page linked from the "deactivated by the GamePro team" e-mail):
--    messages are kept, and limited per network address (hashed), per e-mail and globally.
-- `account_lifecycle_settings.inactivity_enabled` (previous single switch) is no longer read.
-- Nothing in user data is deleted. Idempotent.

-- 1. switches -------------------------------------------------------------------------------------
ALTER TABLE public.account_lifecycle_settings ADD COLUMN IF NOT EXISTS reminders_enabled boolean;
ALTER TABLE public.account_lifecycle_settings ADD COLUMN IF NOT EXISTS deactivation_enabled boolean;
UPDATE public.account_lifecycle_settings
   SET reminders_enabled = coalesce(reminders_enabled, inactivity_enabled, true),
       deactivation_enabled = coalesce(deactivation_enabled, inactivity_enabled, true);
ALTER TABLE public.account_lifecycle_settings ALTER COLUMN reminders_enabled SET DEFAULT true;
ALTER TABLE public.account_lifecycle_settings ALTER COLUMN reminders_enabled SET NOT NULL;
ALTER TABLE public.account_lifecycle_settings ALTER COLUMN deactivation_enabled SET DEFAULT true;
ALTER TABLE public.account_lifecycle_settings ALTER COLUMN deactivation_enabled SET NOT NULL;

CREATE OR REPLACE FUNCTION public.admin_get_lifecycle_settings()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT jsonb_build_object('remindersEnabled', s.reminders_enabled,
                                    'deactivationEnabled', s.deactivation_enabled,
                                    'updatedAt', s.updated_at)
            FROM public.account_lifecycle_settings s WHERE s.id);
END $$;

DROP FUNCTION IF EXISTS public.admin_set_lifecycle_settings(boolean);
-- NULL keeps the current value, so each switch is saved on its own.
CREATE OR REPLACE FUNCTION public.admin_set_lifecycle_settings(_reminders_enabled boolean, _deactivation_enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  IF _reminders_enabled IS NULL AND _deactivation_enabled IS NULL THEN
    RAISE EXCEPTION 'ADMIN_BAD_INPUT' USING ERRCODE = '22023';
  END IF;
  UPDATE public.account_lifecycle_settings
     SET reminders_enabled = coalesce(_reminders_enabled, reminders_enabled),
         deactivation_enabled = coalesce(_deactivation_enabled, deactivation_enabled),
         updated_by = auth.uid(), updated_at = now()
   WHERE id;
  RETURN public.admin_get_lifecycle_settings();
END $$;
REVOKE ALL ON FUNCTION public.admin_set_lifecycle_settings(boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_lifecycle_settings(boolean, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.account_reminders_enabled()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT s.reminders_enabled FROM public.account_lifecycle_settings s WHERE s.id), false)
$$;
REVOKE ALL ON FUNCTION public.account_reminders_enabled() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_reminders_enabled() TO service_role;

-- account_lifecycle_enabled() now means: the 30-day DEACTIVATION is on (it guards
-- account_deactivate_inactive and account_inactivity_candidates).
CREATE OR REPLACE FUNCTION public.account_lifecycle_enabled()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT s.deactivation_enabled FROM public.account_lifecycle_settings s WHERE s.id), false)
$$;

-- 2. which 28-day e-mail announced the deactivation ------------------------------------------------
ALTER TABLE public.account_reengagement_sends ADD COLUMN IF NOT EXISTS announces_deactivation boolean NOT NULL DEFAULT true;

DROP FUNCTION IF EXISTS public.account_reengagement_due(int);
-- variant: 'reminder' (persuasive; stage 4 announces the deactivation), 'reminder_no_deactivation'
-- (stage 4 while the deactivation is off), 'final_notice' (plain service notice before deactivation).
CREATE OR REPLACE FUNCTION public.account_reengagement_due(_limit int DEFAULT 200)
RETURNS TABLE (user_id uuid, stage smallint, cycle_anchor timestamptz, variant text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH flags AS (
    SELECT public.account_reminders_enabled() AS r, public.account_lifecycle_enabled() AS d
  ), base AS (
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
  ), pick AS (
    SELECT b.*, f.r, f.d,
      CASE
        WHEN b.stage < 4 AND f.r AND NOT b.opted_out
             AND NOT EXISTS (SELECT 1 FROM public.account_reengagement_sends s
                              WHERE s.user_id = b.id AND s.cycle_anchor = b.anchor AND s.stage >= b.stage)
          THEN 'reminder'
        WHEN b.stage = 4 AND f.d
             AND NOT EXISTS (SELECT 1 FROM public.account_reengagement_sends s
                              WHERE s.user_id = b.id AND s.cycle_anchor = b.anchor AND s.stage = 4
                                AND s.announces_deactivation)
          THEN CASE WHEN f.r AND NOT b.opted_out THEN 'reminder' ELSE 'final_notice' END
        WHEN b.stage = 4 AND NOT f.d AND f.r AND NOT b.opted_out
             AND NOT EXISTS (SELECT 1 FROM public.account_reengagement_sends s
                              WHERE s.user_id = b.id AND s.cycle_anchor = b.anchor AND s.stage = 4)
          THEN 'reminder_no_deactivation'
      END AS variant
      FROM base b CROSS JOIN flags f
  )
  SELECT p.id, p.stage, p.anchor, p.variant FROM pick p
   WHERE p.stage >= 1 AND p.variant IS NOT NULL
   ORDER BY p.anchor
   LIMIT greatest(1, least(_limit, 1000))
$$;
REVOKE ALL ON FUNCTION public.account_reengagement_due(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_reengagement_due(int) TO service_role;

DROP FUNCTION IF EXISTS public.account_reengagement_mark(uuid, timestamptz, smallint);
CREATE OR REPLACE FUNCTION public.account_reengagement_mark(_user_id uuid, _cycle_anchor timestamptz, _stage smallint, _announces_deactivation boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.account_reengagement_sends (user_id, cycle_anchor, stage, announces_deactivation)
  VALUES (_user_id, _cycle_anchor, _stage, _announces_deactivation)
  ON CONFLICT (user_id, cycle_anchor, stage) DO UPDATE
    SET announces_deactivation = true, sent_at = now()
    WHERE _announces_deactivation AND NOT public.account_reengagement_sends.announces_deactivation;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.account_reengagement_mark(uuid, timestamptz, smallint, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_reengagement_mark(uuid, timestamptz, smallint, boolean) TO service_role;

-- deactivation needs a 28-day e-mail that ANNOUNCED it, ≥ 2 days ago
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
                    AND s.announces_deactivation AND s.sent_at < now() - interval '2 days')
   ORDER BY a.anchor
   LIMIT greatest(1, least(_limit, 1000))
$$;

-- 3. public support form ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.public_support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254 AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  message text NOT NULL CHECK (char_length(message) BETWEEN 10 AND 4000),
  locale text NULL CHECK (char_length(locale) <= 10),
  client_hash text NULL CHECK (client_hash IS NULL OR client_hash ~ '^[0-9a-f]{64}$'),
  email_status text NULL CHECK (char_length(email_status) <= 60)
);
CREATE INDEX IF NOT EXISTS public_support_messages_client_idx ON public.public_support_messages (client_hash, created_at);
CREATE INDEX IF NOT EXISTS public_support_messages_email_idx ON public.public_support_messages (lower(email), created_at);
ALTER TABLE public.public_support_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.public_support_messages FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.public_support_messages TO service_role;

-- Limits: 3 per network address per hour, 5 per e-mail per day, 60 in total per hour.
CREATE OR REPLACE FUNCTION public.public_support_message_record(
  _name text, _email text, _message text, _locale text, _client_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid;
BEGIN
  IF (_client_hash IS NOT NULL AND (SELECT count(*) FROM public.public_support_messages
        WHERE client_hash = _client_hash AND created_at > now() - interval '1 hour') >= 3)
     OR (SELECT count(*) FROM public.public_support_messages
          WHERE lower(email) = lower(_email) AND created_at > now() - interval '1 day') >= 5
     OR (SELECT count(*) FROM public.public_support_messages
          WHERE created_at > now() - interval '1 hour') >= 60 THEN
    RAISE EXCEPTION 'SUPPORT_RATE_LIMITED' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.public_support_messages (name, email, message, locale, client_hash)
  VALUES (_name, _email, _message, _locale, _client_hash) RETURNING id INTO _id;
  RETURN _id;
END $$;
REVOKE ALL ON FUNCTION public.public_support_message_record(text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_support_message_record(text, text, text, text, text) TO service_role;
