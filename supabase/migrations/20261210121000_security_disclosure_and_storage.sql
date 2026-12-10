-- CS2 PRO Security Hardening 1.0 — storage ownership, avatar path, role / team disclosure, campaign
-- reads, e-mail invitation limits (2026-12-10). Each block names the Lovable finding it answers and
-- what was reproduced in production (rolled-back transaction, test accounts only).
-- Idempotent; nothing in user data is deleted or rewritten.

-- ───────────────────────── 1. Avatars: ownership bound twice ─────────────────────────
-- Finding (critical): "Some file storage rules don't tie files to their owner"
-- (avatars_insert_own / avatars_update_own / avatars_delete_own).
-- Reproduced: NOT exploitable — the policies already pin the exact path "<auth.uid()>/avatar.webp",
-- and A could not write B's path. Hardened anyway to Supabase's documented pattern: the first folder
-- must be the caller AND the object must belong to the caller (owner_id, set by Storage from the
-- JWT), so ownership no longer depends on the file name alone. (select auth.uid()) is evaluated once
-- per statement. The avatars bucket holds no objects today; nothing to migrate.
DROP POLICY IF EXISTS avatars_insert_own ON storage.objects;
CREATE POLICY avatars_insert_own ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND name = (SELECT auth.uid())::text || '/avatar.webp'
    AND owner_id = (SELECT auth.uid())::text
    AND COALESCE(metadata ->> 'mimetype', 'image/webp') = ANY (ARRAY['image/jpeg', 'image/png', 'image/webp'])
  );
DROP POLICY IF EXISTS avatars_update_own ON storage.objects;
CREATE POLICY avatars_update_own ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND name = (SELECT auth.uid())::text || '/avatar.webp'
    AND owner_id = (SELECT auth.uid())::text
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND name = (SELECT auth.uid())::text || '/avatar.webp'
    AND owner_id = (SELECT auth.uid())::text
    AND COALESCE(metadata ->> 'mimetype', 'image/webp') = ANY (ARRAY['image/jpeg', 'image/png', 'image/webp'])
  );
DROP POLICY IF EXISTS avatars_delete_own ON storage.objects;
CREATE POLICY avatars_delete_own ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND name = (SELECT auth.uid())::text || '/avatar.webp'
    AND owner_id = (SELECT auth.uid())::text
  );

-- ───────────────────────── 2. profiles.avatar_url can only be the owner's own file ─────────────
-- Finding: "Any signed-in user can expose another user's private avatar".
-- Reproduced: A could set its avatar_url to "<B>/avatar.webp"; the public profile and team pages sign
-- that path with the service role. Now the column only accepts NULL or the row's own path (all 10
-- production rows are NULL). The server also refuses to sign any other path (code change).
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_avatar_url_own_path;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_avatar_url_own_path
  CHECK (avatar_url IS NULL OR avatar_url = id::text || '/avatar.webp');

-- ───────────────────────── 3. Role checks only about yourself ─────────────────────────
-- Findings: "Any signed-in user can check another person's role" (is_staff) and "… check another
-- account's access" (has_role, is_admin_master).
-- Reproduced: as player A, is_staff / is_admin_master / has_role on the administrator's id → true.
-- Now a lookup about SOMEONE ELSE is answered only for staff, the service role or internal calls
-- (no JWT: triggers, cron); a player gets false. Every policy calls these with auth.uid(), and every
-- SECURITY DEFINER function that checks another user runs for the administrator or the service role,
-- so their behaviour is unchanged.
CREATE OR REPLACE FUNCTION public.role_lookup_allowed(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT _user_id = auth.uid()
      OR coalesce(auth.jwt() ->> 'role', '') NOT IN ('authenticated', 'anon')
      OR EXISTS (SELECT 1 FROM public.user_roles r
                  WHERE r.user_id = auth.uid() AND r.role IN ('admin'::public.app_role, 'admin_master'::public.app_role))
$$;
REVOKE ALL ON FUNCTION public.role_lookup_allowed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.role_lookup_allowed(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_staff(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.role_lookup_allowed(_user_id) AND EXISTS (
    SELECT 1 FROM public.user_roles
     WHERE user_id = _user_id AND role IN ('admin'::public.app_role, 'admin_master'::public.app_role));
$$;
CREATE OR REPLACE FUNCTION public.is_admin_master(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.role_lookup_allowed(_user_id) AND EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'admin_master');
$$;
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.role_lookup_allowed(_user_id) AND EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
$$;

-- ───────────────────────── 4. Private boards do not reveal their team ─────────────────────────
-- Finding: "Any signed-in user can identify a private board's team".
-- Reproduced: as A (not a member), team_board_team(<another team's board>) returned the team id.
-- Now only members of that team (or staff / service) get it; the board read policies, which call
-- is_team_member(team_board_team(board_id)), behave exactly as before for members.
CREATE OR REPLACE FUNCTION public.team_board_team(_board_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT b.team_id FROM public.team_boards b
   WHERE b.id = _board_id
     AND (public.is_team_member(b.team_id)
          OR public.is_staff(auth.uid())
          OR coalesce(auth.jwt() ->> 'role', '') NOT IN ('authenticated', 'anon'))
$$;

-- ───────────────────────── 5. Player lookup by public code ─────────────────────────
-- Finding: "Any signed-in user can reveal private player nicknames".
-- Reproduced: as A, team_lookup_player(<B's code>) returned B's nickname (B's profile is private).
-- The lookup exists for team inviters (invite by public code). Now: the nickname is returned when the
-- profile is public, or when the caller can invite in an active team; anyone else gets nothing.
CREATE OR REPLACE FUNCTION public.team_lookup_player(_public_id text)
RETURNS TABLE(nickname text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.nickname FROM public.player_profiles p
   WHERE auth.uid() IS NOT NULL
     AND upper(p.public_id) = upper(btrim(_public_id))
     AND (p.public_profile
          OR EXISTS (SELECT 1 FROM public.team_members m JOIN public.teams t ON t.id = m.team_id
                      WHERE m.user_id = auth.uid() AND m.left_at IS NULL AND t.status = 'active'
                        AND public.team_can(m.team_id, 'invite')))
   LIMIT 1
$$;

-- ───────────────────────── 6. Campaigns readable by the master administrator only ─────────────
-- Finding: "Any administrator can read campaign details". The admin area only admits the master
-- administrator; the read policies accepted any staff. (No 'admin' account exists and promotion to
-- 'admin' is blocked by profiles_protect_primary_admin, so nothing was exposed — least privilege.)
DROP POLICY IF EXISTS notification_campaigns_staff ON public.notification_campaigns;
CREATE POLICY notification_campaigns_staff ON public.notification_campaigns FOR SELECT TO authenticated
  USING (public.is_admin_master(auth.uid()));
DROP POLICY IF EXISTS notification_segments_staff ON public.notification_segments;
CREATE POLICY notification_segments_staff ON public.notification_segments FOR SELECT TO authenticated
  USING (public.is_admin_master(auth.uid()));
DROP POLICY IF EXISTS notification_campaign_translations_read ON public.notification_campaign_translations;
CREATE POLICY notification_campaign_translations_read ON public.notification_campaign_translations FOR SELECT TO authenticated
  USING (public.is_admin_master(auth.uid())
         OR (approved_at IS NOT NULL AND EXISTS (
               SELECT 1 FROM public.notifications n
                WHERE n.user_id = auth.uid() AND n.type = 'campaign'
                  AND (n.params ->> 'campaign_id') = (notification_campaign_translations.campaign_id)::text)));

-- ───────────────────────── 7. E-mail invitations: limits against abuse ─────────────────────────
-- Finding: "A team inviter can email anyone a team invitation". There was no limit besides one
-- pending invitation per address. Now, per inviter: 10 e-mail invitations per hour and 30 per day;
-- per team: at most 50 pending e-mail invitations. Link invitations (no e-mail) are unchanged.
CREATE INDEX IF NOT EXISTS team_invites_email_rate_idx
  ON public.team_invites (invited_by, created_at) WHERE channel = 'email';

CREATE OR REPLACE FUNCTION public.create_team_invite_token(_team_id uuid, _channel text, _token_hash text, _email_hash text, _role text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE _id uuid;
BEGIN
  PERFORM public.team_require_inviter(_team_id);
  IF _channel NOT IN ('email','link') THEN RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023'; END IF;
  IF _role NOT IN ('player','coach') THEN RAISE EXCEPTION 'TEAM_BAD_ROLE' USING ERRCODE = '22023'; END IF;
  IF _channel = 'email' AND _email_hash IS NULL THEN RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023'; END IF;
  IF _channel = 'email' THEN
    IF (SELECT count(*) FROM public.team_invites i
         WHERE i.invited_by = auth.uid() AND i.channel = 'email' AND i.created_at > now() - interval '1 hour') >= 10
       OR (SELECT count(*) FROM public.team_invites i
         WHERE i.invited_by = auth.uid() AND i.channel = 'email' AND i.created_at > now() - interval '1 day') >= 30
    THEN
      RAISE EXCEPTION 'TEAM_INVITE_RATE_LIMITED' USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM public.team_invites i
         WHERE i.team_id = _team_id AND i.channel = 'email' AND i.status = 'pending') >= 50 THEN
      RAISE EXCEPTION 'TEAM_INVITE_RATE_LIMITED' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  INSERT INTO public.team_invites (team_id, invited_by, channel, token_hash, target_email_hash, intended_role)
  VALUES (_team_id, auth.uid(), _channel, _token_hash, CASE WHEN _channel = 'email' THEN _email_hash END, _role)
  RETURNING id INTO _id;
  RETURN _id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'TEAM_INVITE_ALREADY_PENDING' USING ERRCODE = 'P0001';
END $function$;

-- ───────────────────────── 8. FACEIT sign-in attempts: per-client limit ─────────────────────────
-- Finding: "Anyone can probe sign-in activity". The FACEIT sign-in start counted attempts of
-- EVERYONE in the last minute: an anonymous visitor could watch the answer change with other
-- people's sign-ins, and could exhaust the shared budget to block every FACEIT sign-in. The server
-- now records a salted hash of the client network address and limits per client; a much higher
-- global ceiling only protects the table.
ALTER TABLE public.oauth_connection_states ADD COLUMN IF NOT EXISTS client_hash text;
CREATE INDEX IF NOT EXISTS oauth_connection_states_login_client_idx
  ON public.oauth_connection_states (provider, purpose, client_hash, created_at)
  WHERE purpose = 'login';
