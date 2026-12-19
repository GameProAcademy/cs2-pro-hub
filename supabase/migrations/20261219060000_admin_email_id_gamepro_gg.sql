-- GamePro Identity 2.0 (19/12/2026, pedido do dono): a conta administradora passa a usar id@gamepro.gg.
--
-- O administrador principal era reconhecido pelo e-mail fixo ia@gamepro.academy. Agora é reconhecido pela
-- função `admin_master` (única: profiles_guard_role e o check 08 garantem uma só), e o e-mail muda sem
-- trocar o UUID, as policies ou os dados. A proteção continua: admin_master não é apagado, desativado,
-- rebaixado nem tem o e-mail trocado pelo app.

CREATE OR REPLACE FUNCTION public.is_primary_admin(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user_id AND role = 'admin_master'); $function$;

CREATE OR REPLACE FUNCTION public.protect_primary_admin_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.role = 'admin_master' THEN
      RAISE EXCEPTION 'The primary administrator cannot be removed' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.role = 'admin_master' THEN
    -- Never demoted, never deactivated, email never reassigned by the app.
    NEW.role := 'admin_master';
    NEW.status := 'active';
    NEW.email := OLD.email;
  ELSIF NEW.role IN ('admin','admin_master') AND OLD.role NOT IN ('admin','admin_master') THEN
    -- Single-administrator product: nobody else may become an administrator.
    NEW.role := OLD.role;
  END IF;
  RETURN NEW;
END; $function$;

-- Troca única e auditável do e-mail do perfil (o gatilho acima impediria; desligado só nesta transação).
ALTER TABLE public.profiles DISABLE TRIGGER profiles_protect_primary_admin;
UPDATE public.profiles SET email = 'id@gamepro.gg'
 WHERE role = 'admin_master' AND lower(email) = 'ia@gamepro.academy';
ALTER TABLE public.profiles ENABLE TRIGGER profiles_protect_primary_admin;

-- Destinatário dos alertas do administrador.
UPDATE public.admin_alert_settings SET recipient = 'id@gamepro.gg'
 WHERE lower(recipient) = 'ia@gamepro.academy';
