-- Minimal Supabase-like stub for testing Times migrations on a disposable PostgreSQL.
-- auth.uid() reads the GUC request.uid; roles mirror Supabase's.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TABLE public.player_profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE REFERENCES auth.users(id), public_profile boolean DEFAULT false, nickname text, public_id text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE FUNCTION public.is_admin_master(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'admin_master') $$;
GRANT EXECUTE ON FUNCTION public.is_admin_master(uuid) TO authenticated;
-- fixtures: A owner, B,C players, D outsider, M admin master, N user without player profile
INSERT INTO auth.users VALUES
 ('00000000-0000-0000-0000-00000000000a','a@x'),('00000000-0000-0000-0000-00000000000b','b@x'),
 ('00000000-0000-0000-0000-00000000000c','c@x'),('00000000-0000-0000-0000-00000000000d','d@x'),
 ('00000000-0000-0000-0000-0000000000aa','m@x'),('00000000-0000-0000-0000-0000000000ee','n@x');
INSERT INTO public.player_profiles (user_id, nickname, public_id) SELECT id, split_part(email,'@',1), upper(substr(md5(email),1,6)) FROM auth.users WHERE email <> 'n@x';
INSERT INTO public.user_roles VALUES ('00000000-0000-0000-0000-0000000000aa','admin_master');
-- storage stub (T4)
CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE IF NOT EXISTS storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE IF NOT EXISTS storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text);
-- canonical stubs (T9/T10): only the columns the team functions read
ALTER TABLE public.player_profiles ADD COLUMN IF NOT EXISTS steam_id text;
-- Steam OpenID identities (written only by the Steam link flow in production)
CREATE TABLE IF NOT EXISTS public.player_identities (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), player_id uuid, platform text, external_id text, is_verified boolean DEFAULT false, verification_method text, identity_status text, verified_at timestamptz);
CREATE TABLE IF NOT EXISTS public.uploads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS public.demo_jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), upload_id uuid, user_id uuid, player_id uuid, match_id uuid, status text DEFAULT 'queued', created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS public.matches (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), player_id uuid, played_at timestamptz, match_date timestamptz, created_at timestamptz DEFAULT now(), map text);
CREATE TABLE IF NOT EXISTS public.match_rounds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), match_id uuid, round_number int, winning_side text);
CREATE TABLE IF NOT EXISTS public.match_participants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), match_id uuid REFERENCES public.matches(id) ON DELETE CASCADE, participant_key text, internal_player_id uuid, steam_id64 text, team text, nickname_snapshot text);
CREATE TABLE IF NOT EXISTS public.round_players (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), match_id uuid, round_number int, participant_key text, side text);
GRANT SELECT ON public.matches, public.match_participants, public.demo_jobs, public.uploads, public.round_players TO authenticated;
CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT coalesce(nullif(current_setting('request.role', true), ''), 'authenticated') $$;
GRANT EXECUTE ON FUNCTION auth.role() TO anon, authenticated, service_role;
-- T10 stubs: same columns persist_team_member_projection writes
ALTER TABLE public.match_participants ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
CREATE TABLE IF NOT EXISTS public.match_metrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), match_id uuid, player_id uuid,
  rounds_played int, kills int, deaths int, assists int, hs_percent numeric, adr numeric,
  damage_enemy_hp int, damage_enemy_hp_method text, damage_enemy_hp_excluded_hits int,
  kast numeric, damage_taken numeric, damage_efficiency numeric, first_kills int, first_deaths int,
  opening_attempts int, opening_success int, opening_success_rate numeric, trade_kills int,
  trade_deaths int, clutch_attempts int, clutch_wins int, clutches int, multi_kills int,
  utility_damage numeric, grenade_damage numeric, flash_assists int, ct_rating numeric, t_rating numeric,
  rating numeric, created_at timestamptz DEFAULT now(), UNIQUE (match_id, player_id));
CREATE TABLE IF NOT EXISTS public.match_features (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), match_id uuid, player_id uuid, steam_id text,
  sample_rounds int, sample_opening_duels int, sample_clutches int, extraction_confidence numeric,
  partial_parse boolean, features jsonb, schema_version int, analysis_version text);
CREATE TABLE IF NOT EXISTS public.player_dna_snapshots (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), player_id uuid, payload jsonb);
