-- Security Hardening 1.0 — team, board, invitation, campaign and OAuth pieces (production definitions,
-- 2026-12-10, reduced to the columns the security migrations use). Loaded after 00_replica.sql.
\set ON_ERROR_STOP on
CREATE TABLE public.teams (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text, status text NOT NULL DEFAULT 'active');
CREATE TABLE public.team_members (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid REFERENCES public.teams(id),
  user_id uuid REFERENCES auth.users(id), role text NOT NULL DEFAULT 'player', left_at timestamptz);
CREATE TABLE public.team_boards (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid REFERENCES public.teams(id), title text);
CREATE TABLE public.team_invites (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid REFERENCES public.teams(id),
  invited_by uuid, channel text, token_hash text, target_email_hash text, intended_role text,
  status text NOT NULL DEFAULT 'pending', created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, target_email_hash));

CREATE FUNCTION public.is_team_member(_team_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT EXISTS (SELECT 1 FROM public.team_members m WHERE m.team_id = _team_id AND m.user_id = auth.uid() AND m.left_at IS NULL) $$;
-- reduced: the owner may do everything, members nothing (production also reads per-member permissions)
CREATE FUNCTION public.team_can(_team_id uuid, _permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT EXISTS (SELECT 1 FROM public.team_members m WHERE m.team_id = _team_id AND m.user_id = auth.uid()
                        AND m.left_at IS NULL AND m.role = 'owner') $$;
CREATE FUNCTION public.team_require_inviter(_team_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t record;
BEGIN
  SELECT * INTO _t FROM public.teams WHERE id = _team_id FOR UPDATE;
  IF NOT FOUND OR NOT public.team_can(_team_id, 'invite') THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  IF _t.status <> 'active' THEN RAISE EXCEPTION 'TEAM_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
END $$;
CREATE FUNCTION public.team_board_team(_board_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT team_id FROM public.team_boards WHERE id = _board_id $$;
CREATE FUNCTION public.team_lookup_player(_public_id text) RETURNS TABLE(nickname text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT p.nickname FROM public.player_profiles p WHERE auth.uid() IS NOT NULL AND upper(p.public_id) = upper(btrim(_public_id)) LIMIT 1 $$;
GRANT EXECUTE ON FUNCTION public.is_team_member(uuid), public.team_can(uuid, text), public.team_board_team(uuid),
  public.team_lookup_player(text) TO authenticated;
GRANT SELECT ON public.teams, public.team_members, public.team_boards, public.team_invites TO authenticated;

CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, params jsonb);
CREATE TABLE public.notification_campaigns (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text);
CREATE TABLE public.notification_segments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text);
CREATE TABLE public.notification_campaign_translations (campaign_id uuid, locale text, approved_at timestamptz);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['notification_campaigns','notification_segments','notification_campaign_translations'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
  END LOOP;
END $$;
CREATE POLICY notification_campaigns_staff ON public.notification_campaigns FOR SELECT TO authenticated USING (is_staff(auth.uid()));
CREATE POLICY notification_segments_staff ON public.notification_segments FOR SELECT TO authenticated USING (is_staff(auth.uid()));

CREATE TABLE public.oauth_connection_states (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), provider text, purpose text,
  created_at timestamptz NOT NULL DEFAULT now());

-- fixtures: team T1 owned by B (A is not a member) with one board; an 'admin' staff account S
INSERT INTO public.teams (id, name) VALUES ('7ea70000-0000-4000-8000-000000000001', 'Team B');
INSERT INTO public.team_members (team_id, user_id, role) VALUES ('7ea70000-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-00000000000b', 'owner');
INSERT INTO public.team_boards (id, team_id, title) VALUES ('b0a40000-0000-4000-8000-000000000001', '7ea70000-0000-4000-8000-000000000001', 'private board');
INSERT INTO public.notification_campaigns (name) VALUES ('draft');
INSERT INTO auth.users VALUES ('dddddddd-0000-4000-8000-00000000000d', 's@test.invalid');
INSERT INTO public.profiles (id, email, role) VALUES ('dddddddd-0000-4000-8000-00000000000d', 's@test.invalid', 'admin');
INSERT INTO public.user_roles VALUES ('dddddddd-0000-4000-8000-00000000000d', 'admin');
INSERT INTO auth.sessions (id, user_id) VALUES ('5e55d000-0000-4000-8000-00000000000d', 'dddddddd-0000-4000-8000-00000000000d');
