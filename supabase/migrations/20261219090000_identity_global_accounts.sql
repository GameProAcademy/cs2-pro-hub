-- GamePro Identity 2.0 (19/12/2026, decisão do dono): toda identidade global do GamePro ID tem conta local
-- no Insights, criada já agora (sem senha local, sem e-mail), e aparece no admin.
--
-- * public.identity_links: vínculo issuer + subject (o `sub` do GamePro ID), nunca por e-mail.
-- * profiles.identity_provisioned_at: conta criada pelo GamePro ID e ainda sem primeiro acesso ao Insights.
--   Enquanto a pessoa não entrar, ela fica fora dos lembretes de inatividade e da desativação automática
--   (os dois disparariam e-mail para quem nunca usou o produto). Marketing só existe com opt-in explícito,
--   que contas provisionadas não têm.
-- * public.provision_global_identity(...): idempotente, só service_role. Não cria senha: o acesso será pelo
--   GamePro ID.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS identity_provisioned_at timestamptz;

CREATE TABLE IF NOT EXISTS public.identity_links (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  issuer text NOT NULL CHECK (issuer ~ '^https://'),
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 255),
  gamepro_id text CHECK (gamepro_id IS NULL OR gamepro_id ~ '^[A-Za-z0-9]{6}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issuer, subject)
);
ALTER TABLE public.identity_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.identity_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.identity_links TO service_role;

-- Conta provisionada que ainda não entrou no Insights.
CREATE OR REPLACE FUNCTION public.identity_awaiting_first_access(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.id = _user_id
       AND p.identity_provisioned_at IS NOT NULL
       AND (p.last_login_at IS NULL OR p.last_login_at < p.identity_provisioned_at))
$$;
REVOKE ALL ON FUNCTION public.identity_awaiting_first_access(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.identity_awaiting_first_access(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.account_reengagement_due(_limit integer DEFAULT 200)
 RETURNS TABLE(user_id uuid, stage smallint, cycle_anchor timestamp with time zone, variant text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
       AND NOT public.identity_awaiting_first_access(p.id)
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
$function$;

CREATE OR REPLACE FUNCTION public.account_inactivity_deactivation_due(_limit integer DEFAULT 200)
 RETURNS TABLE(user_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT p.id
    FROM public.profiles p
    CROSS JOIN LATERAL (SELECT public.account_last_activity(p.id) AS anchor) a
   WHERE p.status::text = 'active'
     AND p.role::text NOT IN ('admin', 'admin_master')
     AND NOT EXISTS (SELECT 1 FROM public.user_roles r
                      WHERE r.user_id = p.id AND r.role IN ('admin'::public.app_role, 'admin_master'::public.app_role))
     AND NOT public.identity_awaiting_first_access(p.id)
     AND a.anchor < now() - interval '30 days'
     AND EXISTS (SELECT 1 FROM public.account_reengagement_sends s
                  WHERE s.user_id = p.id AND s.cycle_anchor = a.anchor AND s.stage = 4
                    AND s.announces_deactivation AND s.sent_at < now() - interval '2 days')
   ORDER BY a.anchor
   LIMIT greatest(1, least(_limit, 1000))
$function$;

-- Provisionamento idempotente de uma identidade global. Sem senha local, e-mail já verificado pelo GamePro ID.
CREATE OR REPLACE FUNCTION public.provision_global_identity(
  _issuer text, _subject text, _gamepro_id text, _email text, _display_name text, _locale text, _country text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid; _email_n text := lower(btrim(_email));
BEGIN
  SELECT user_id INTO _id FROM public.identity_links WHERE issuer = _issuer AND subject = _subject;
  IF _id IS NOT NULL THEN RETURN jsonb_build_object('status', 'already_linked', 'user_id', _id); END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = _email_n) THEN
    -- Nunca une por e-mail: conta local existente com o mesmo e-mail fica para decisão manual.
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  _id := gen_random_uuid();
  INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change,
                          email_change_token_current, reauthentication_token, phone_change, phone_change_token)
  VALUES ('00000000-0000-0000-0000-000000000000', _id, 'authenticated', 'authenticated', _email_n, '', now(),
          jsonb_build_object('provider', 'gamepro', 'providers', jsonb_build_array('gamepro')),
          jsonb_build_object('display_name', _display_name, 'name', _display_name, 'locale', _locale,
                             'country', _country, 'gamepro_id', _gamepro_id),
          now(), now(), '', '', '', '', '', '', '', '');
  UPDATE public.profiles SET identity_provisioned_at = now() WHERE id = _id;
  INSERT INTO public.identity_links (user_id, issuer, subject, gamepro_id) VALUES (_id, _issuer, _subject, _gamepro_id);
  RETURN jsonb_build_object('status', 'created', 'user_id', _id);
END $$;
REVOKE ALL ON FUNCTION public.provision_global_identity(text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provision_global_identity(text, text, text, text, text, text, text) TO service_role;
