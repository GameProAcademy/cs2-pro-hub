-- CS2 PRO TIMES — T2 invites (docs/team/TEAM_IMPLEMENTATION_PLAN.md §9; governance §2, §7).
-- ADDITIVE ONLY: one new table and RPCs. No existing object changes.
--
-- Channels:
--   public_id  the owner (or a member with `invite`) targets a registered player by the 6-char id;
--              the invite is bound to that user (target_user_id) and accepted in-app.
--   email/link a random 32-byte token is generated SERVER-SIDE; only its sha256 hex is stored
--              (token_hash). The e-mail address itself is never stored (target_email_hash only, for
--              de-duplication). Accepting requires the token + login; single use; 7-day expiry.
-- Limits: 10 invites per team per 24 h; 30 pending per team; one pending invite per target.
-- Joining enforces: team active, caller not in a team, consent version, 5 starters + 2 substitutes,
-- dedicated coach only when coach_mode = 'dedicated' and the seat is free.
--
-- Rollback: DROP FUNCTION the RPCs listed at the end; DROP TABLE public.team_invites;

CREATE TABLE IF NOT EXISTS public.team_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  invited_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  channel text NOT NULL CHECK (channel IN ('public_id','email','link')),
  target_user_id uuid NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_email_hash text NULL CHECK (target_email_hash IS NULL OR target_email_hash ~ '^[0-9a-f]{64}$'),
  token_hash text NULL UNIQUE CHECK (token_hash IS NULL OR token_hash ~ '^[0-9a-f]{64}$'),
  intended_role text NOT NULL DEFAULT 'player' CHECK (intended_role IN ('player','coach')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','accepted','declined','revoked','expired')),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  accepted_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz NULL,
  CHECK ((channel = 'public_id') = (target_user_id IS NOT NULL)),
  CHECK ((channel IN ('email','link')) = (token_hash IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS team_invites_team_idx ON public.team_invites (team_id, created_at DESC);
CREATE INDEX IF NOT EXISTS team_invites_target_idx ON public.team_invites (target_user_id) WHERE status = 'pending';
CREATE UNIQUE INDEX IF NOT EXISTS team_invites_one_pending_user_idx
  ON public.team_invites (team_id, target_user_id) WHERE status = 'pending' AND target_user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS team_invites_one_pending_email_idx
  ON public.team_invites (team_id, target_email_hash) WHERE status = 'pending' AND target_email_hash IS NOT NULL;

ALTER TABLE public.team_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_invites FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.team_invites TO authenticated;
GRANT ALL ON public.team_invites TO service_role;
-- token_hash is never readable by clients (column privileges)
REVOKE SELECT ON public.team_invites FROM authenticated;
GRANT SELECT (id, team_id, invited_by, channel, target_user_id, intended_role, status, expires_at,
              accepted_by, created_at, responded_at) ON public.team_invites TO authenticated;

CREATE POLICY team_invites_read ON public.team_invites FOR SELECT TO authenticated
  USING (target_user_id = auth.uid()
         OR public.team_can(team_id, 'invite')
         OR public.is_admin_master(auth.uid()));

-- the caller may invite for this team (owner or delegated `invite`), team active, within limits
CREATE OR REPLACE FUNCTION public.team_require_inviter(_team_id uuid)
RETURNS public.teams LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams; _day int; _pending int;
BEGIN
  SELECT * INTO _t FROM public.teams WHERE id = _team_id FOR UPDATE;
  IF NOT FOUND OR NOT public.team_can(_team_id, 'invite') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF _t.status <> 'active' THEN RAISE EXCEPTION 'TEAM_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.team_invites SET status = 'expired'
   WHERE team_id = _team_id AND status = 'pending' AND expires_at <= now();
  SELECT count(*) INTO _day FROM public.team_invites
   WHERE team_id = _team_id AND created_at > now() - interval '24 hours';
  SELECT count(*) INTO _pending FROM public.team_invites WHERE team_id = _team_id AND status = 'pending';
  IF _day >= 10 OR _pending >= 30 THEN RAISE EXCEPTION 'TEAM_INVITE_LIMIT' USING ERRCODE = 'P0001'; END IF;
  RETURN _t;
END $$;

-- minimal lookup by public id: nickname only, nothing about teams or the account
CREATE OR REPLACE FUNCTION public.team_lookup_player(_public_id text)
RETURNS TABLE (nickname text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.nickname FROM public.player_profiles p
   WHERE auth.uid() IS NOT NULL AND upper(p.public_id) = upper(btrim(_public_id)) LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.invite_to_team_by_public_id(
  _team_id uuid, _public_id text, _role text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _target uuid; _id uuid;
BEGIN
  PERFORM public.team_require_inviter(_team_id);
  IF _role NOT IN ('player','coach') THEN RAISE EXCEPTION 'TEAM_BAD_ROLE' USING ERRCODE = '22023'; END IF;
  SELECT user_id INTO _target FROM public.player_profiles WHERE upper(public_id) = upper(btrim(_public_id));
  -- an unknown id and a player already in a team give the same answer (no enumeration)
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

-- e-mail / link invite: the token is generated by the server; only its hash arrives here
CREATE OR REPLACE FUNCTION public.create_team_invite_token(
  _team_id uuid, _channel text, _token_hash text, _email_hash text, _role text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid;
BEGIN
  PERFORM public.team_require_inviter(_team_id);
  IF _channel NOT IN ('email','link') THEN RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023'; END IF;
  IF _role NOT IN ('player','coach') THEN RAISE EXCEPTION 'TEAM_BAD_ROLE' USING ERRCODE = '22023'; END IF;
  IF _channel = 'email' AND _email_hash IS NULL THEN RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.team_invites (team_id, invited_by, channel, token_hash, target_email_hash, intended_role)
  VALUES (_team_id, auth.uid(), _channel, _token_hash,
          CASE WHEN _channel = 'email' THEN _email_hash END, _role)
  RETURNING id INTO _id;
  RETURN _id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'TEAM_INVITE_ALREADY_PENDING' USING ERRCODE = 'P0001';
END $$;

-- joins the caller to the invite's team (shared by both accept paths)
CREATE OR REPLACE FUNCTION public.team_join_from_invite(_inv public.team_invites, _consent_version smallint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams; _m public.team_members; _player uuid; _starters int; _subs int; _coach int;
        _roster text; _admin text;
BEGIN
  IF _inv.status <> 'pending' THEN RAISE EXCEPTION 'TEAM_INVITE_NOT_PENDING' USING ERRCODE = 'P0001'; END IF;
  IF _inv.expires_at <= now() THEN
    UPDATE public.team_invites SET status = 'expired' WHERE id = _inv.id;
    RAISE EXCEPTION 'TEAM_INVITE_EXPIRED' USING ERRCODE = 'P0001';
  END IF;
  IF _consent_version IS DISTINCT FROM public.team_consent_version() THEN
    RAISE EXCEPTION 'TEAM_CONSENT_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF public.my_active_team() IS NOT NULL THEN RAISE EXCEPTION 'TEAM_ALREADY_MEMBER' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO _t FROM public.teams WHERE id = _inv.team_id FOR UPDATE;
  IF _t.status <> 'active' THEN RAISE EXCEPTION 'TEAM_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
  SELECT id INTO _player FROM public.player_profiles WHERE user_id = auth.uid();
  IF _player IS NULL AND _inv.intended_role = 'player' THEN
    RAISE EXCEPTION 'TEAM_PROFILE_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) FILTER (WHERE roster_type = 'starter'), count(*) FILTER (WHERE roster_type = 'substitute'),
         count(*) FILTER (WHERE admin_role = 'coach')
    INTO _starters, _subs, _coach
    FROM public.team_members WHERE team_id = _t.id AND left_at IS NULL;
  IF _inv.intended_role = 'coach' THEN
    IF _t.coach_mode <> 'dedicated' OR _coach > 0 THEN RAISE EXCEPTION 'TEAM_COACH_SEAT_TAKEN' USING ERRCODE = 'P0001'; END IF;
    _roster := 'staff'; _admin := 'coach';
  ELSIF _starters < 5 THEN _roster := 'starter'; _admin := 'player';
  ELSIF _subs < 2 THEN _roster := 'substitute'; _admin := 'player';
  ELSE RAISE EXCEPTION 'TEAM_FULL' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.team_members (team_id, user_id, player_id, admin_role, roster_type,
                                   consented_at, consent_version)
  VALUES (_t.id, auth.uid(), _player, _admin, _roster, now(), _consent_version)
  RETURNING * INTO _m;
  PERFORM public.team_log_roster(_m, 'joined');
  UPDATE public.team_invites SET status = 'accepted', accepted_by = auth.uid(), responded_at = now()
   WHERE id = _inv.id;
  -- a full starting five stops recruiting automatically (plan §6.2)
  IF _roster = 'starter' AND _starters + 1 >= 5 THEN
    UPDATE public.teams SET recruiting = false WHERE id = _t.id AND recruiting;
  END IF;
  UPDATE public.teams SET last_activity_at = now() WHERE id = _t.id;
  RETURN _t.id;
END $$;

CREATE OR REPLACE FUNCTION public.accept_team_invite(_invite_id uuid, _consent_version smallint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _inv public.team_invites;
BEGIN
  SELECT * INTO _inv FROM public.team_invites WHERE id = _invite_id FOR UPDATE;
  IF NOT FOUND OR _inv.target_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  RETURN public.team_join_from_invite(_inv, _consent_version);
END $$;

CREATE OR REPLACE FUNCTION public.accept_team_invite_token(_token_hash text, _consent_version smallint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _inv public.team_invites;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _inv FROM public.team_invites WHERE token_hash = _token_hash FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TEAM_INVITE_INVALID' USING ERRCODE = 'P0001'; END IF;
  RETURN public.team_join_from_invite(_inv, _consent_version);
END $$;

CREATE OR REPLACE FUNCTION public.decline_team_invite(_invite_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.team_invites SET status = 'declined', responded_at = now()
   WHERE id = _invite_id AND target_user_id = auth.uid() AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.revoke_team_invite(_invite_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _team uuid;
BEGIN
  SELECT team_id INTO _team FROM public.team_invites WHERE id = _invite_id AND status = 'pending';
  IF _team IS NULL OR NOT public.team_can(_team, 'invite') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  UPDATE public.team_invites SET status = 'revoked', responded_at = now() WHERE id = _invite_id;
END $$;

-- preview for the invite landing page (server-side, service role only): team name, tag, role, state
CREATE OR REPLACE FUNCTION public.team_invite_preview(_token_hash text)
RETURNS TABLE (team_name text, team_tag text, team_slug text, intended_role text, status text,
               expired boolean, team_active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT t.name, t.tag, t.slug, i.intended_role, i.status, i.expires_at <= now(), t.status = 'active'
    FROM public.team_invites i JOIN public.teams t ON t.id = i.team_id
   WHERE i.token_hash = _token_hash
$$;

DO $$
DECLARE _f text;
BEGIN
  FOREACH _f IN ARRAY ARRAY[
    'public.team_require_inviter(uuid)', 'public.team_lookup_player(text)',
    'public.invite_to_team_by_public_id(uuid, text, text)',
    'public.create_team_invite_token(uuid, text, text, text, text)',
    'public.team_join_from_invite(public.team_invites, smallint)',
    'public.accept_team_invite(uuid, smallint)', 'public.accept_team_invite_token(text, smallint)',
    'public.decline_team_invite(uuid)', 'public.revoke_team_invite(uuid)',
    'public.team_invite_preview(text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', _f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', _f);
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION public.team_require_inviter(uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.team_join_from_invite(public.team_invites, smallint) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.team_invite_preview(text) FROM authenticated;

COMMENT ON TABLE public.team_invites IS
  'CS2 PRO Times (T2): invites by public id, e-mail or link. Only the token sha256 is stored; never the e-mail.';
