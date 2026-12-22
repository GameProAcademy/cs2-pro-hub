-- Isolated lab, disposable PostgreSQL 17.12. Functions, policies, columns and indexes of the read
-- path copied from production definitions (read-only, 2026-12-22). No production rows.
\set ON_ERROR_STOP on
CREATE ROLE postgres LOGIN BYPASSRLS CREATEROLE;  -- production: not superuser, bypassrls
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE authenticator LOGIN NOINHERIT; GRANT anon, authenticated, service_role TO authenticator;
CREATE ROLE gp_migrator NOLOGIN;  -- production: no bypassrls, used by past migrations
GRANT anon, authenticated, service_role, authenticator, gp_migrator TO postgres;  -- memberships as in production
CREATE SCHEMA auth; CREATE SCHEMA private AUTHORIZATION postgres;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role, postgres;
GRANT CREATE ON SCHEMA public TO postgres;
CREATE TYPE auth.aal_level AS ENUM ('aal1','aal2','aal3');
CREATE TYPE auth.factor_status AS ENUM ('unverified','verified');
CREATE TABLE auth.sessions(id uuid PRIMARY KEY, user_id uuid NOT NULL, aal auth.aal_level, not_after timestamptz);
CREATE INDEX ON auth.sessions(user_id);
CREATE TABLE auth.mfa_factors(id uuid PRIMARY KEY, user_id uuid NOT NULL, status auth.factor_status NOT NULL);
CREATE INDEX ON auth.mfa_factors(user_id);
GRANT SELECT ON ALL TABLES IN SCHEMA auth TO postgres;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $function$
  select 
    coalesce(
        nullif(current_setting('request.jwt.claim', true), ''),
        nullif(current_setting('request.jwt.claims', true), '')
    )::jsonb
$function$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $function$
  select 
  coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$function$;
SET ROLE postgres;
CREATE TYPE public.app_role AS ENUM ('admin_master','admin','player');
CREATE TYPE public.user_status AS ENUM ('active','inactive');
CREATE TYPE public.data_source AS ENUM ('demo','faceit','gamers_club','steam','public_profile');
CREATE TYPE public.identity_link_status AS ENUM ('unlinked','correlated','strongly_correlated','verified','conflict');
CREATE TABLE public.profiles(id uuid PRIMARY KEY, status public.user_status NOT NULL);
CREATE TABLE public.account_lifecycle(user_id uuid PRIMARY KEY, deactivation_reason text);
CREATE TABLE public.account_second_factor(user_id uuid PRIMARY KEY, method text NOT NULL DEFAULT 'email');
CREATE TABLE public.session_second_factor(session_id uuid PRIMARY KEY, user_id uuid NOT NULL);
CREATE TABLE public.user_roles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, role public.app_role NOT NULL, UNIQUE(user_id, role));
CREATE INDEX user_roles_user_idx ON public.user_roles(user_id);
CREATE TABLE public.player_profiles(id uuid PRIMARY KEY, user_id uuid NOT NULL UNIQUE);
CREATE TABLE public.matches(id uuid PRIMARY KEY, player_id uuid, map text, match_date timestamptz);
CREATE INDEX matches_player_idx ON public.matches(player_id, match_date DESC);
CREATE TABLE public.demo_jobs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, match_id uuid REFERENCES public.matches ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX demo_jobs_match_idx ON public.demo_jobs(match_id);
CREATE INDEX demo_jobs_user_idx ON public.demo_jobs(user_id, created_at DESC);
CREATE TABLE public.match_participants(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), match_id uuid NOT NULL REFERENCES public.matches ON DELETE CASCADE,
  participant_key text NOT NULL, internal_player_id uuid, source public.data_source NOT NULL DEFAULT 'demo', external_player_id text, steam_id64 text,
  nickname_snapshot text, team text, is_target_player boolean NOT NULL DEFAULT false, identity_status public.identity_link_status NOT NULL DEFAULT 'unlinked',
  identity_confidence numeric, metadata jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX match_participants_match_key_uniq ON public.match_participants(match_id, participant_key);
CREATE INDEX match_participants_player_idx ON public.match_participants(internal_player_id) WHERE internal_player_id IS NOT NULL;
CREATE INDEX match_participants_steam_idx ON public.match_participants(steam_id64) WHERE steam_id64 IS NOT NULL;
CREATE TABLE public.match_rounds(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), match_id uuid NOT NULL REFERENCES public.matches ON DELETE CASCADE, round_number integer NOT NULL,
  winner_side text, win_reason text, metadata jsonb NOT NULL DEFAULT '{}');  -- columns read by match_result_inputs only
CREATE UNIQUE INDEX match_rounds_match_round_key ON public.match_rounds(match_id, round_number);
CREATE INDEX match_rounds_match_idx ON public.match_rounds(match_id, round_number);
CREATE TABLE public.round_players(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), match_id uuid NOT NULL REFERENCES public.matches ON DELETE CASCADE, round_id uuid,
  round_number integer NOT NULL, participant_key text NOT NULL, internal_player_id uuid, side text, survived boolean, money_start integer, money_end integer,
  equipment_value integer, buy_context text, kills integer, deaths integer, assists integer, damage numeric, flash_assists integer, opening_kill boolean,
  opening_death boolean, traded boolean, trade_kill boolean, metadata jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX round_players_match_round_participant_uniq ON public.round_players(match_id, round_number, participant_key);
CREATE INDEX round_players_internal_player_id_idx ON public.round_players(internal_player_id);
CREATE INDEX round_players_match_idx ON public.round_players(match_id, round_number);
CREATE INDEX round_players_participant_idx ON public.round_players(match_id, participant_key);
CREATE INDEX round_players_round_id_idx ON public.round_players(round_id);
CREATE TABLE public.round_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), match_id uuid NOT NULL REFERENCES public.matches ON DELETE CASCADE, round_id uuid,
  round_number integer NOT NULL, tick integer, time_seconds numeric, event_type text NOT NULL, actor_steam_id text, victim_steam_id text, assister_steam_id text,
  weapon text, headshot boolean, distance numeric, damage numeric, data jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(),
  match_source_id uuid, source_actor_external_id text, source_victim_external_id text, source_assister_external_id text, quality jsonb NOT NULL DEFAULT '{}');
CREATE INDEX round_events_match_idx ON public.round_events(match_id, round_number);
CREATE INDEX round_events_match_type_actor_tick_idx ON public.round_events(match_id, event_type, actor_steam_id, tick);
CREATE INDEX round_events_round_idx ON public.round_events(round_id);
CREATE INDEX round_events_source_idx ON public.round_events(match_source_id) WHERE match_source_id IS NOT NULL;
CREATE INDEX round_events_type_idx ON public.round_events(match_id, event_type);

CREATE FUNCTION public.caller_session_id() RETURNS uuid LANGUAGE sql STABLE SET search_path TO '' AS $function$
  SELECT CASE
    WHEN (auth.jwt() ->> 'session_id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    THEN (auth.jwt() ->> 'session_id')::uuid
  END
$function$;
CREATE FUNCTION public.role_lookup_allowed(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  SELECT _user_id = auth.uid()
      OR coalesce(auth.jwt() ->> 'role', '') NOT IN ('authenticated', 'anon')
      OR EXISTS (SELECT 1 FROM public.user_roles r
                  WHERE r.user_id = auth.uid() AND r.role IN ('admin'::public.app_role, 'admin_master'::public.app_role))
$function$;
CREATE FUNCTION public.is_staff(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  SELECT public.role_lookup_allowed(_user_id) AND EXISTS (
    SELECT 1 FROM public.user_roles
     WHERE user_id = _user_id AND role IN ('admin'::public.app_role, 'admin_master'::public.app_role));
$function$;
CREATE FUNCTION public.owns_canonical_match(_match_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.matches m
      JOIN public.player_profiles p ON p.id = m.player_id
     WHERE m.id = _match_id AND p.user_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM public.match_participants mp
      JOIN public.player_profiles p ON p.id = mp.internal_player_id
     WHERE mp.match_id = _match_id AND p.user_id = auth.uid()
  ) OR EXISTS (
    -- D19: every user whose own demo job resolved to this Canonical match (the same
    -- demo content) reads the shared match facts; personal rows stay player-scoped.
    SELECT 1 FROM public.demo_jobs j
     WHERE j.match_id = _match_id AND j.user_id = auth.uid()
  );
$function$;
CREATE FUNCTION public.caller_account_access() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  WITH me AS (
    SELECT auth.uid() AS uid, public.caller_session_id() AS sid
  ), state AS (
    SELECT me.uid,
           EXISTS (SELECT 1 FROM auth.sessions s
                    WHERE s.id = me.sid AND s.user_id = me.uid
                      AND (s.not_after IS NULL OR s.not_after > now())) AS live,
           (SELECT s.aal::text FROM auth.sessions s
             WHERE s.id = me.sid AND s.user_id = me.uid) AS aal,
           EXISTS (SELECT 1 FROM auth.mfa_factors f
                    WHERE f.user_id = me.uid AND f.status::text = 'verified') AS totp_enrolled,
           EXISTS (SELECT 1 FROM public.account_second_factor a WHERE a.user_id = me.uid) AS email_enrolled,
           EXISTS (SELECT 1 FROM public.session_second_factor v
                    WHERE v.session_id = me.sid AND v.user_id = me.uid) AS email_verified,
           (SELECT p.status::text FROM public.profiles p WHERE p.id = me.uid) AS status,
           (SELECT l.deactivation_reason FROM public.account_lifecycle l WHERE l.user_id = me.uid) AS reason
      FROM me
  )
  SELECT CASE
    WHEN uid IS NULL OR NOT live THEN 'none'
    WHEN totp_enrolled AND coalesce(aal, '') <> 'aal2' THEN 'mfa_required'
    WHEN email_enrolled AND NOT email_verified THEN 'mfa_required'
    WHEN status = 'active' THEN 'full'
    WHEN status = 'inactive' AND reason = 'inactivity' THEN 'reactivation'
    ELSE 'none'
  END
  FROM state
$function$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.caller_session_id() TO PUBLIC;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT SELECT ON public.matches, public.round_events, public.round_players, public.match_participants, public.match_rounds TO authenticated;
ALTER TABLE public.match_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demo_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.round_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.round_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_participants ENABLE ROW LEVEL SECURITY;
CREATE POLICY account_access_required ON public.round_events AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.caller_account_access()) = 'full') WITH CHECK ((SELECT public.caller_account_access()) = 'full');
CREATE POLICY account_access_required ON public.round_players AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.caller_account_access()) = 'full') WITH CHECK ((SELECT public.caller_account_access()) = 'full');
CREATE POLICY account_access_required ON public.match_participants AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.caller_account_access()) = ANY (ARRAY['full','reactivation'])) WITH CHECK ((SELECT public.caller_account_access()) = ANY (ARRAY['full','reactivation']));
CREATE POLICY account_access_required ON public.matches AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.caller_account_access()) = ANY (ARRAY['full','reactivation'])) WITH CHECK ((SELECT public.caller_account_access()) = ANY (ARRAY['full','reactivation']));
CREATE POLICY account_access_required ON public.match_rounds AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.caller_account_access()) = 'full') WITH CHECK ((SELECT public.caller_account_access()) = 'full');
CREATE POLICY match_rounds_select_own ON public.match_rounds FOR SELECT TO authenticated USING (public.is_staff(auth.uid()) OR public.owns_canonical_match(match_id));
CREATE POLICY round_events_select_own ON public.round_events FOR SELECT TO authenticated USING (public.is_staff(auth.uid()) OR public.owns_canonical_match(match_id));
CREATE POLICY "Players read their round players" ON public.round_players FOR SELECT TO authenticated USING (public.owns_canonical_match(match_id));
CREATE POLICY "Players read their match participants" ON public.match_participants FOR SELECT TO authenticated USING (public.owns_canonical_match(match_id));
CREATE POLICY matches_select_own ON public.matches FOR SELECT TO authenticated USING (public.is_staff(auth.uid()) OR public.owns_canonical_match(id));
RESET ROLE;
