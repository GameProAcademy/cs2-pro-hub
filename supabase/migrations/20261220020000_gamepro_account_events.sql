-- GamePro ID → CS2 INSIGHTS: avisos de conta (2026-12-20).
--
-- O GamePro ID (https://id.gamepro.gg) envia avisos assinados (JWT RS256, typ gamepro-event+jwt,
-- aud = cs2pro) para /api/public/gamepro-events. Depois de verificar a assinatura, a rota chama
-- public.gamepro_account_event, que só o service_role executa. A pessoa é achada por emissor +
-- subject, nunca por e-mail. Nenhum e-mail é enviado.
--
--   account.provision  → cria a conta (provision_global_identity) e a identidade custom:gamepro;
--                        e-mail já usado por outra conta = 'conflict' (nada é unido).
--   account.deactivate → status inactive, motivo 'user' (sessões encerradas pelo gatilho existente).
--   account.reactivate → volta a active, só se quem inativou foi a própria pessoa.
--   account.delete     → pedido de exclusão no fluxo existente (account_deletion_jobs, mesmos
--                        bloqueios); 'blocked' se houver bloqueio; 'deleted' quando terminar.
--
-- Não apaga nem reescreve dados existentes. Rollback: drop function gamepro_account_event, drop
-- trigger gamepro_unlink_after_deletion, recolocar o CHECK antigo (sem 'user').

ALTER TABLE public.account_lifecycle DROP CONSTRAINT IF EXISTS account_lifecycle_deactivation_reason_check;
ALTER TABLE public.account_lifecycle ADD CONSTRAINT account_lifecycle_deactivation_reason_check
  CHECK (deactivation_reason IN ('admin', 'inactivity', 'ban', 'user'));

CREATE OR REPLACE FUNCTION public.gamepro_account_event(_type text, _subject text, _data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _iss constant text := 'https://id.gamepro.gg';
  _uid uuid;
  _r jsonb;
  _email text := lower(btrim(coalesce(_data->>'email', '')));
  _reason text;
  _status text;
  _impact jsonb;
  _job uuid;
  _gpid text := CASE WHEN _data->>'gamepro_id' ~ '^[A-Za-z0-9]{6}$' THEN _data->>'gamepro_id' END;
BEGIN
  IF _subject IS NULL OR _subject = '' THEN RAISE EXCEPTION 'SUBJECT_REQUIRED' USING ERRCODE = '22023'; END IF;
  SELECT user_id INTO _uid FROM public.gamepro_user_ids_by_subject(_subject) LIMIT 1;

  IF _type = 'account.provision' THEN
    IF _uid IS NULL THEN
      IF _email = '' THEN RETURN jsonb_build_object('result', 'invalid'); END IF;
      _r := public.provision_global_identity(_iss, _subject, _gpid, _email,
              coalesce(_data->>'name', ''), coalesce(_data->>'locale', 'pt-BR'), _data->>'country');
      IF _r->>'status' = 'conflict' THEN RETURN jsonb_build_object('result', 'conflict'); END IF;
      _uid := (_r->>'user_id')::uuid;
    END IF;
    INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    VALUES (_subject, _uid,
            jsonb_build_object('sub', _subject, 'iss', _iss, 'email', _email,
                               'email_verified', coalesce((_data->>'email_verified')::boolean, false),
                               'name', coalesce(_data->>'name', ''), 'provider_id', _subject),
            'custom:gamepro', NULL, now(), now())
    ON CONFLICT (provider_id, provider) DO NOTHING;
    INSERT INTO public.identity_links (user_id, issuer, subject, gamepro_id)
    VALUES (_uid, _iss, _subject, _gpid)
    ON CONFLICT DO NOTHING;
    RETURN jsonb_build_object('result', CASE WHEN _r->>'status' = 'created' THEN 'created' ELSE 'already_linked' END);
  END IF;

  IF _uid IS NULL THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  SELECT p.status::text, l.deactivation_reason INTO _status, _reason
    FROM public.profiles p LEFT JOIN public.account_lifecycle l ON l.user_id = p.id WHERE p.id = _uid;

  IF _type = 'account.deactivate' THEN
    IF _status = 'active' THEN
      PERFORM set_config('cs2.deactivation_reason', 'user', true);
      UPDATE public.profiles SET status = 'inactive' WHERE id = _uid;
    END IF;
    PERFORM public.revoke_account_sessions(_uid);
    RETURN jsonb_build_object('result', 'inactive');
  END IF;

  IF _type = 'account.reactivate' THEN
    IF _status = 'active' THEN RETURN jsonb_build_object('result', 'active'); END IF;
    -- Só desfaz o que a própria pessoa fez; banimento ou inativação pela administração ficam.
    IF _reason IS DISTINCT FROM 'user' THEN RETURN jsonb_build_object('result', 'admin_blocked'); END IF;
    UPDATE public.profiles SET status = 'active' WHERE id = _uid;
    RETURN jsonb_build_object('result', 'active');
  END IF;

  IF _type = 'account.delete' THEN
    IF EXISTS (SELECT 1 FROM public.account_deletion_jobs WHERE user_id = _uid AND state = 'done') THEN
      RETURN jsonb_build_object('result', 'deleted');
    END IF;
    SELECT id INTO _job FROM public.account_deletion_jobs WHERE user_id = _uid AND state IN ('pending', 'running', 'failed')
      ORDER BY created_at DESC LIMIT 1;
    IF _job IS NOT NULL THEN RETURN jsonb_build_object('result', 'queued'); END IF;
    -- A exclusão existente exige a conta inativa: inativa (motivo 'user') e confere os bloqueios;
    -- se algum bloqueio continuar (ex.: dono de um time), volta como estava e responde 'blocked'.
    IF _status = 'active' THEN
      PERFORM set_config('cs2.deactivation_reason', 'user', true);
      UPDATE public.profiles SET status = 'inactive' WHERE id = _uid;
    END IF;
    _impact := public.account_deletion_impact(_uid);
    IF jsonb_array_length(_impact->'blockers') > 0 THEN
      IF _status = 'active' THEN UPDATE public.profiles SET status = 'active' WHERE id = _uid; END IF;
      RETURN jsonb_build_object('result', 'blocked', 'blockers', _impact->'blockers');
    END IF;
    INSERT INTO public.account_deletion_jobs (user_id, requested_by, reason, mode, impact)
    VALUES (_uid, _uid, 'Pedido pelo titular no GamePro ID', _impact->>'mode', _impact) RETURNING id INTO _job;
    INSERT INTO public.admin_audit_logs (admin_user_id, action, target_user_id, metadata)
    VALUES (_uid, 'account_deletion_requested', _uid,
            jsonb_build_object('job_id', _job, 'mode', _impact->>'mode', 'source', 'gamepro_id'));
    RETURN jsonb_build_object('result', 'queued');
  END IF;

  RETURN jsonb_build_object('result', 'unsupported');
END $$;
REVOKE ALL ON FUNCTION public.gamepro_account_event(text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamepro_account_event(text, text, jsonb) TO service_role;

-- Exclusão concluída (inclusive no modo anonimizar, que mantém o usuário anonimizado): o vínculo com
-- o GamePro ID sai, para um novo login não cair na conta anonimizada.
CREATE OR REPLACE FUNCTION public.gamepro_unlink_after_deletion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.state = 'done' AND OLD.state IS DISTINCT FROM 'done' THEN
    DELETE FROM public.identity_links WHERE user_id = NEW.user_id AND issuer = 'https://id.gamepro.gg';
    DELETE FROM auth.identities WHERE user_id = NEW.user_id AND provider = 'custom:gamepro';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.gamepro_unlink_after_deletion() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS gamepro_unlink_after_deletion ON public.account_deletion_jobs;
CREATE TRIGGER gamepro_unlink_after_deletion AFTER UPDATE OF state ON public.account_deletion_jobs
  FOR EACH ROW EXECUTE FUNCTION public.gamepro_unlink_after_deletion();
