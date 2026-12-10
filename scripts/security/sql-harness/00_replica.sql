-- CS2 PRO Security Hardening 1.0 — minimal replica of the production pieces the security migrations
-- touch, on a plain PostgreSQL 16 (+ pgTAP). Definitions copied from production on 2026-12-10
-- (pg_policies / pg_get_functiondef). auth.uid()/auth.jwt() read request.jwt.claims exactly like
-- Supabase, so the same tests run here and on the real stack in CI (supabase test db).
\set ON_ERROR_STOP on
CREATE EXTENSION IF NOT EXISTS pgtap;
CREATE SCHEMA IF NOT EXISTS auth; CREATE SCHEMA IF NOT EXISTS storage; CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA extensions;
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN BYPASSRLS; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticator NOINHERIT; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT USAGE ON SCHEMA public, auth, storage, extensions TO anon, authenticated, service_role;

CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE TABLE auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(), not_after timestamptz);
CREATE TABLE auth.refresh_tokens (id bigserial PRIMARY KEY, session_id uuid REFERENCES auth.sessions(id) ON DELETE CASCADE, user_id text);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
  $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(auth.jwt() ->> 'sub', '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.jwt(), auth.uid() TO anon, authenticated, service_role;

-- storage (shape and helpers of Supabase Storage)
CREATE TABLE storage.buckets (id text PRIMARY KEY, public boolean DEFAULT false);
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text REFERENCES storage.buckets(id),
  name text NOT NULL, owner_id text, metadata jsonb, UNIQUE (bucket_id, name));
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE _parts text[]; BEGIN SELECT string_to_array(name, '/') INTO _parts; RETURN _parts[1:array_length(_parts,1)-1]; END $$;
GRANT EXECUTE ON FUNCTION storage.foldername(text) TO anon, authenticated, service_role;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated, service_role;
INSERT INTO storage.buckets VALUES ('avatars', false), ('demos', false), ('team-media', false);

CREATE TYPE public.account_status AS ENUM ('active','inactive');
CREATE TYPE public.app_role AS ENUM ('player','admin','admin_master');
CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, email text,
  nickname text, avatar_url text, role public.app_role NOT NULL DEFAULT 'player',
  status public.account_status NOT NULL DEFAULT 'active', updated_at timestamptz);
CREATE TABLE public.user_roles (user_id uuid, role public.app_role, UNIQUE (user_id, role));
CREATE TABLE public.account_lifecycle (user_id uuid PRIMARY KEY, deactivation_reason text, deactivated_at timestamptz,
  inactivity_warned_at timestamptz, reactivated_at timestamptz, updated_at timestamptz);

-- role helpers (production definitions, 2026-12-10)
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role); $$;
CREATE FUNCTION public.is_admin_master(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'admin_master'); $$;
CREATE FUNCTION public.is_staff(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role IN ('admin'::public.app_role, 'admin_master'::public.app_role)); $$;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role), public.is_admin_master(uuid), public.is_staff(uuid) TO authenticated;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
CREATE POLICY profiles_select_own ON public.profiles FOR SELECT TO authenticated USING ((id = auth.uid()) OR is_staff(auth.uid()));
CREATE POLICY profiles_update_own ON public.profiles FOR UPDATE TO authenticated USING ((id = auth.uid()) OR is_staff(auth.uid()))
  WITH CHECK ((id = auth.uid()) OR is_staff(auth.uid()));

-- account lifecycle trigger (production 20261209110000)
CREATE FUNCTION public.account_lifecycle_on_status() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
BEGIN
  IF NEW.status::text = 'inactive' AND OLD.status::text <> 'inactive' THEN
    INSERT INTO public.account_lifecycle (user_id, deactivation_reason, deactivated_at)
    VALUES (NEW.id, coalesce(nullif(current_setting('cs2.deactivation_reason', true), ''), 'admin'), now())
    ON CONFLICT (user_id) DO UPDATE SET deactivation_reason = coalesce(nullif(current_setting('cs2.deactivation_reason', true), ''), 'admin'),
      deactivated_at = now(), updated_at = now();
  ELSIF NEW.status::text = 'active' AND OLD.status::text <> 'active' THEN
    UPDATE public.account_lifecycle SET deactivation_reason = NULL, deactivated_at = NULL, reactivated_at = now(), updated_at = now() WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END $f$;
CREATE TRIGGER account_lifecycle_on_status AFTER UPDATE OF status ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.account_lifecycle_on_status();

-- private data (simplified own-row policies; the restrictive layer is what is under test)
CREATE TABLE public.player_profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles(id),
  nickname text, public_id text, public_profile boolean DEFAULT false);
CREATE TABLE public.matches (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner uuid);
CREATE TABLE public.uploads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid);
CREATE TABLE public.training_plans (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner uuid);
CREATE TABLE public.analyses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner uuid);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['matches','training_plans','analyses'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('CREATE POLICY own ON public.%I FOR ALL TO authenticated USING (owner = auth.uid()) WITH CHECK (owner = auth.uid())', t);
  END LOOP;
END $$;
ALTER TABLE public.uploads ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.uploads TO authenticated;
CREATE POLICY uploads_own ON public.uploads FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
ALTER TABLE public.player_profiles ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.player_profiles TO authenticated;
CREATE POLICY pp_own ON public.player_profiles FOR SELECT TO authenticated USING (user_id = auth.uid());

-- storage policies (production, 2026-12-10)
CREATE POLICY avatars_select_own ON storage.objects FOR SELECT TO authenticated
  USING ((bucket_id = 'avatars') AND (((storage.foldername(name))[1] = (auth.uid())::text) OR is_admin_master(auth.uid())));
CREATE POLICY avatars_insert_own ON storage.objects FOR INSERT TO authenticated
  WITH CHECK ((bucket_id = 'avatars') AND (name = ((auth.uid())::text || '/avatar.webp')) AND (COALESCE((metadata ->> 'mimetype'), 'image/webp') = ANY (ARRAY['image/jpeg','image/png','image/webp'])));
CREATE POLICY avatars_update_own ON storage.objects FOR UPDATE TO authenticated
  USING ((bucket_id = 'avatars') AND (name = ((auth.uid())::text || '/avatar.webp')))
  WITH CHECK ((bucket_id = 'avatars') AND (name = ((auth.uid())::text || '/avatar.webp')) AND (COALESCE((metadata ->> 'mimetype'), 'image/webp') = ANY (ARRAY['image/jpeg','image/png','image/webp'])));
CREATE POLICY avatars_delete_own ON storage.objects FOR DELETE TO authenticated
  USING ((bucket_id = 'avatars') AND (name = ((auth.uid())::text || '/avatar.webp')));
CREATE POLICY demos_insert_own ON storage.objects FOR INSERT TO authenticated
  WITH CHECK ((bucket_id = 'demos') AND ((storage.foldername(name))[1] = (auth.uid())::text) AND (name ~~ '%.dem'));
CREATE POLICY demos_select_own ON storage.objects FOR SELECT TO authenticated
  USING ((bucket_id = 'demos') AND (((storage.foldername(name))[1] = (auth.uid())::text) OR is_staff(auth.uid())));

-- fixtures: A, B (players), M (admin master); one live session each
INSERT INTO auth.users VALUES ('aaaaaaaa-0000-4000-8000-00000000000a','a@test.invalid'),
  ('bbbbbbbb-0000-4000-8000-00000000000b','b@test.invalid'), ('cccccccc-0000-4000-8000-00000000000c','m@test.invalid');
INSERT INTO public.profiles (id, email, role) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a','a@test.invalid','player'),
  ('bbbbbbbb-0000-4000-8000-00000000000b','b@test.invalid','player'), ('cccccccc-0000-4000-8000-00000000000c','m@test.invalid','admin_master');
INSERT INTO public.user_roles VALUES ('aaaaaaaa-0000-4000-8000-00000000000a','player'),
  ('bbbbbbbb-0000-4000-8000-00000000000b','player'), ('cccccccc-0000-4000-8000-00000000000c','admin_master');
INSERT INTO auth.sessions (id, user_id) VALUES ('5e55a000-0000-4000-8000-00000000000a','aaaaaaaa-0000-4000-8000-00000000000a'),
  ('5e55b000-0000-4000-8000-00000000000b','bbbbbbbb-0000-4000-8000-00000000000b'), ('5e55c000-0000-4000-8000-00000000000c','cccccccc-0000-4000-8000-00000000000c');
INSERT INTO public.matches (owner) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a'), ('bbbbbbbb-0000-4000-8000-00000000000b');
INSERT INTO public.training_plans (owner) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a');
INSERT INTO public.analyses (owner) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a');
INSERT INTO public.uploads (user_id) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a');
INSERT INTO public.player_profiles (user_id, nickname, public_id, public_profile) VALUES
  ('aaaaaaaa-0000-4000-8000-00000000000a','alpha','PUBA0001', true), ('bbbbbbbb-0000-4000-8000-00000000000b','bravo','PUBB0002', false);

-- test helper: act as a signed-in user with a given session (never used outside tests)
CREATE FUNCTION public.test_as(_uid uuid, _sid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated', 'session_id', _sid)::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;
GRANT EXECUTE ON FUNCTION public.test_as(uuid, uuid) TO authenticated;
