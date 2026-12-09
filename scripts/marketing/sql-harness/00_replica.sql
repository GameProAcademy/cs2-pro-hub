-- Missão 3 (F2): minimal replica of the production FK graph around an account (delete rules
-- copied from production pg_constraint, 2026-12-09) to test lifecycle/deletion on PG16.
\set ON_ERROR_STOP on
CREATE SCHEMA auth; CREATE SCHEMA extensions; CREATE SCHEMA private;
CREATE EXTENSION pgcrypto SCHEMA extensions;
DO $$ BEGIN CREATE ROLE anon; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT USAGE ON SCHEMA public, auth, extensions TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TYPE public.account_status AS ENUM ('active','inactive');
CREATE TYPE public.app_role AS ENUM ('player','admin','admin_master');
CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, email text, display_name text,
  nickname text, avatar_url text, country text, role public.app_role NOT NULL DEFAULT 'player',
  status public.account_status NOT NULL DEFAULT 'active', created_at timestamptz NOT NULL DEFAULT now(), last_login_at timestamptz);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE FUNCTION public.is_admin_master(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'admin_master') $$;
GRANT EXECUTE ON FUNCTION public.is_admin_master(uuid) TO authenticated;
CREATE TABLE public.admin_audit_logs (id bigserial, admin_user_id uuid NOT NULL, action text, target_user_id uuid, metadata jsonb);
CREATE TABLE public.player_profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  nickname text, public_profile boolean DEFAULT false, created_at timestamptz DEFAULT now());
CREATE TABLE public.uploads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  storage_path text, supersedes_job_id uuid, controlled_replay_source_upload_id uuid REFERENCES public.uploads(id));
CREATE TABLE public.demo_jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  upload_id uuid NOT NULL REFERENCES public.uploads(id) ON DELETE CASCADE, player_id uuid REFERENCES public.player_profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'processed', match_id uuid, attachment_state text, created_at timestamptz DEFAULT now(),
  supersedes_job_id uuid REFERENCES public.demo_jobs(id) ON DELETE RESTRICT, superseded_by_job_id uuid REFERENCES public.demo_jobs(id) ON DELETE RESTRICT);
ALTER TABLE public.uploads ADD FOREIGN KEY (supersedes_job_id) REFERENCES public.demo_jobs(id) ON DELETE RESTRICT;
CREATE TABLE public.matches (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), player_id uuid REFERENCES public.player_profiles(id) ON DELETE CASCADE,
  upload_id uuid REFERENCES public.uploads(id) ON DELETE SET NULL);
CREATE TABLE public.match_participants (match_id uuid REFERENCES public.matches(id) ON DELETE CASCADE, internal_player_id uuid REFERENCES public.player_profiles(id) ON DELETE SET NULL, nickname text);
CREATE TABLE public.match_metrics (match_id uuid REFERENCES public.matches(id) ON DELETE CASCADE, player_id uuid REFERENCES public.player_profiles(id) ON DELETE CASCADE, kills int);
CREATE TABLE public.coach_conversations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), player_id uuid REFERENCES public.player_profiles(id) ON DELETE CASCADE);
CREATE TABLE public.player_identities (player_id uuid REFERENCES public.player_profiles(id) ON DELETE CASCADE, external_id text);
CREATE TABLE public.raw_evidence_artifacts (id bigserial, upload_id uuid REFERENCES public.uploads(id) ON DELETE RESTRICT, job_id uuid REFERENCES public.demo_jobs(id) ON DELETE RESTRICT);
CREATE TABLE public.raw_admission_decisions (id bigserial, job_id uuid REFERENCES public.demo_jobs(id) ON DELETE RESTRICT);
CREATE FUNCTION public.refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'IMMUTABLE'; END $$;
CREATE TRIGGER rad_immutable BEFORE DELETE OR UPDATE ON public.raw_admission_decisions FOR EACH ROW EXECUTE FUNCTION public.refuse_change();
CREATE TABLE public.h3e_attempt_authorizations (id bigserial, job_id uuid REFERENCES public.demo_jobs(id) ON DELETE RESTRICT);
CREATE TABLE public.canonical_match_quarantine (id bigserial, match_id uuid REFERENCES public.matches(id) ON DELETE RESTRICT);
CREATE TABLE public.teams (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_user_id uuid REFERENCES auth.users(id), status text DEFAULT 'active');
CREATE TABLE public.team_members (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid REFERENCES public.teams(id), user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE, left_at timestamptz);
