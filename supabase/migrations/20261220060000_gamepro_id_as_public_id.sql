-- CS2 INSIGHTS — o ID público do perfil passa a ser o GamePro ID (decisão do dono, 20/12/2026).
--
-- O GamePro ID (6 caracteres [A-Za-z0-9], maiúsculas e minúsculas contam) é único e o mesmo em todas
-- as plataformas GamePro. Cada perfil ligado ao GamePro ID (identity_links.gamepro_id) adota esse ID
-- como public_id. O ID antigo continua valendo como apelido (player_public_id_aliases): links antigos
-- /p/<antigo> encontram o perfil e a página troca o endereço para o ID novo. Perfis sem GamePro ID
-- (contas anonimizadas) mantêm o ID que têm.
--
-- A busca por ID (perfil público, convite de time, olheiro) agora compara exatamente (o GamePro ID
-- diferencia maiúsculas) e, para IDs antigos, também em maiúsculas pelos apelidos.
--
-- Nenhum dado é apagado. Rollback: UPDATE player_profiles p SET public_id = a.alias FROM
-- player_public_id_aliases a WHERE a.player_profile_id = p.id (o apelido mais antigo); recolocar o
-- CHECK de 20261207170000 e as funções anteriores.

CREATE TABLE IF NOT EXISTS public.player_public_id_aliases (
  alias text PRIMARY KEY CHECK (alias ~ '^[A-Za-z0-9]{6}$' OR alias ~ '^[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$'),
  player_profile_id uuid NOT NULL REFERENCES public.player_profiles (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.player_public_id_aliases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.player_public_id_aliases FROM anon, authenticated;

ALTER TABLE public.player_profiles DROP CONSTRAINT IF EXISTS player_profiles_public_id_format;
ALTER TABLE public.player_profiles
  ADD CONSTRAINT player_profiles_public_id_format CHECK (public_id ~ '^[A-Za-z0-9]{6}$');

-- GamePro ID da pessoa (ou null).
CREATE OR REPLACE FUNCTION public.gamepro_public_id_of(_user_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT l.gamepro_id FROM public.identity_links l
   WHERE l.user_id = _user_id AND l.issuer = 'https://id.gamepro.gg' AND l.gamepro_id IS NOT NULL
   LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.gamepro_public_id_of(uuid) FROM PUBLIC, anon, authenticated;

-- Perfil passa a usar o GamePro ID. Se outro perfil (sem GamePro ID) estiver com esse mesmo ID, ele
-- ganha um ID novo. Só o servidor chama (service_role, migração, gatilho).
CREATE OR REPLACE FUNCTION public.adopt_gamepro_public_id(_user_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _gpid text := public.gamepro_public_id_of(_user_id); _p record;
BEGIN
  IF _gpid IS NULL THEN RETURN NULL; END IF;
  SELECT id, public_id INTO _p FROM public.player_profiles WHERE user_id = _user_id;
  IF _p.id IS NULL OR _p.public_id = _gpid THEN RETURN _gpid; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('player_profiles.public_id', 0));
  UPDATE public.player_profiles SET public_id = public.new_player_public_id()
   WHERE public_id = _gpid AND user_id <> _user_id;
  INSERT INTO public.player_public_id_aliases (alias, player_profile_id) VALUES (_p.public_id, _p.id)
  ON CONFLICT (alias) DO NOTHING;
  -- O guarda de imutabilidade só barra a própria pessoa (auth.uid()); aqui é o servidor.
  UPDATE public.player_profiles SET public_id = _gpid WHERE id = _p.id;
  RETURN _gpid;
END $$;
REVOKE ALL ON FUNCTION public.adopt_gamepro_public_id(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adopt_gamepro_public_id(uuid) TO service_role;

-- Gerador de IDs para perfis sem GamePro ID: não reusa um GamePro ID já ligado nem um apelido.
CREATE OR REPLACE FUNCTION public.new_player_public_id()
RETURNS text LANGUAGE plpgsql VOLATILE SET search_path TO '' AS $$
DECLARE
  _alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  _hex text;
  _candidate text;
  _i int;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('player_profiles.public_id', 0));
  LOOP
    _hex := replace(gen_random_uuid()::text, '-', '');
    _candidate := '';
    FOR _i IN 0..5 LOOP
      _candidate := _candidate || substr(_alphabet, 1 + (('x' || substr(_hex, 1 + _i * 2, 2))::bit(8)::int % 32), 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.player_profiles p WHERE p.public_id = _candidate OR p.legacy_public_id = _candidate)
      AND NOT EXISTS (SELECT 1 FROM public.identity_links l WHERE l.gamepro_id = _candidate)
      AND NOT EXISTS (SELECT 1 FROM public.player_public_id_aliases a WHERE a.alias = _candidate);
  END LOOP;
  RETURN _candidate;
END;
$$;
REVOKE ALL ON FUNCTION public.new_player_public_id() FROM PUBLIC, anon, authenticated;

-- Perfil novo de quem tem GamePro ID já nasce com ele.
CREATE OR REPLACE FUNCTION public.player_profiles_public_id_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _gpid text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    _gpid := public.gamepro_public_id_of(NEW.user_id);
    IF _gpid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.player_profiles p WHERE p.public_id = _gpid) THEN
      NEW.public_id := _gpid;
    ELSIF NEW.public_id IS NULL OR auth.uid() IS NOT NULL THEN
      NEW.public_id := public.new_player_public_id();
    END IF;
    IF auth.uid() IS NOT NULL THEN
      NEW.public_profile := false;
    END IF;
  ELSIF NEW.public_id IS DISTINCT FROM OLD.public_id AND auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'PUBLIC_ID_IMMUTABLE' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- Vínculo novo (ou GamePro ID que chegou depois): o perfil adota o ID.
CREATE OR REPLACE FUNCTION public.identity_links_adopt_public_id()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.issuer = 'https://id.gamepro.gg' AND NEW.gamepro_id IS NOT NULL THEN
    PERFORM public.adopt_gamepro_public_id(NEW.user_id);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.identity_links_adopt_public_id() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS identity_links_adopt_public_id ON public.identity_links;
CREATE TRIGGER identity_links_adopt_public_id AFTER INSERT OR UPDATE OF gamepro_id ON public.identity_links
  FOR EACH ROW EXECUTE FUNCTION public.identity_links_adopt_public_id();

-- Busca por ID público: exata no ID atual; depois apelidos (exato e, para IDs antigos, maiúsculas) e o
-- formato antigo XXXXX-XXXXX. Devolve o user_id.
CREATE OR REPLACE FUNCTION public.resolve_player_public_id(_input text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH q AS (SELECT btrim(coalesce(_input, '')) AS v)
  SELECT user_id FROM (
    SELECT 1 AS rank, p.user_id FROM public.player_profiles p, q WHERE p.public_id = q.v
    UNION ALL
    SELECT 2, p.user_id FROM public.player_public_id_aliases a JOIN public.player_profiles p ON p.id = a.player_profile_id, q
     WHERE a.alias = q.v
    UNION ALL
    SELECT 3, p.user_id FROM public.player_public_id_aliases a JOIN public.player_profiles p ON p.id = a.player_profile_id, q
     WHERE a.alias = upper(q.v)
    UNION ALL
    SELECT 4, p.user_id FROM public.player_profiles p, q WHERE p.legacy_public_id = upper(q.v)
  ) r ORDER BY rank LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.resolve_player_public_id(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resolve_player_public_id(text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_player_public_id(text) TO service_role;

CREATE OR REPLACE FUNCTION public.team_lookup_player(_public_id text)
RETURNS TABLE(nickname text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT p.nickname FROM public.player_profiles p
   WHERE auth.uid() IS NOT NULL
     AND p.user_id = public.resolve_player_public_id(_public_id)
     AND (p.public_profile
          OR EXISTS (SELECT 1 FROM public.team_members m JOIN public.teams t ON t.id = m.team_id
                      WHERE m.user_id = auth.uid() AND m.left_at IS NULL AND t.status = 'active'
                        AND public.team_can(m.team_id, 'invite')))
   LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.team_scout_target(_team_id uuid, _public_id text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _uid uuid;
BEGIN
  IF NOT (public.team_can(_team_id, 'manage_applications') OR public.team_can(_team_id, 'invite')) THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  SELECT pp.user_id INTO _uid FROM public.player_profiles pp
    JOIN public.team_player_preferences lp ON lp.user_id = pp.user_id
   WHERE pp.user_id = public.resolve_player_public_id(_public_id) AND pp.public_profile
     AND lp.status IN ('looking','open_to_offers','tryout');
  IF _uid IS NULL THEN RAISE EXCEPTION 'TEAM_PLAYER_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  RETURN _uid;
END $$;

CREATE OR REPLACE FUNCTION public.invite_to_team_by_public_id(_team_id uuid, _public_id text, _role text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _target uuid; _id uuid;
BEGIN
  PERFORM public.team_require_inviter(_team_id);
  IF _role NOT IN ('player','coach') THEN RAISE EXCEPTION 'TEAM_BAD_ROLE' USING ERRCODE = '22023'; END IF;
  _target := public.resolve_player_public_id(_public_id);
  IF _target IS NULL OR _target = auth.uid()
     OR EXISTS (SELECT 1 FROM public.team_members WHERE user_id = _target AND left_at IS NULL) THEN
    RAISE EXCEPTION 'TEAM_INVITE_UNAVAILABLE' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.team_invites (team_id, invited_by, channel, target_user_id, intended_role)
  VALUES (_team_id, auth.uid(), 'public_id', _target, _role) RETURNING id INTO _id;
  RETURN _id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'TEAM_INVITE_ALREADY_PENDING' USING ERRCODE = 'P0001';
END $$;

-- Perfis atuais ligados ao GamePro ID adotam o ID (o antigo vira apelido).
DO $$
DECLARE _r record;
BEGIN
  FOR _r IN SELECT DISTINCT l.user_id FROM public.identity_links l
             WHERE l.issuer = 'https://id.gamepro.gg' AND l.gamepro_id IS NOT NULL LOOP
    PERFORM public.adopt_gamepro_public_id(_r.user_id);
  END LOOP;
END $$;
