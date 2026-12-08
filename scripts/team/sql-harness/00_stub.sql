-- Minimal Supabase-like stub for testing Times migrations on a disposable PostgreSQL.
-- auth.uid() reads the GUC request.uid; roles mirror Supabase's.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TABLE public.player_profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE REFERENCES auth.users(id), public_profile boolean DEFAULT false);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE FUNCTION public.is_admin_master(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'admin_master') $$;
GRANT EXECUTE ON FUNCTION public.is_admin_master(uuid) TO authenticated;
-- fixtures: A owner, B,C players, D outsider, M admin master, N user without player profile
INSERT INTO auth.users VALUES
 ('00000000-0000-0000-0000-00000000000a','a@x'),('00000000-0000-0000-0000-00000000000b','b@x'),
 ('00000000-0000-0000-0000-00000000000c','c@x'),('00000000-0000-0000-0000-00000000000d','d@x'),
 ('00000000-0000-0000-0000-0000000000aa','m@x'),('00000000-0000-0000-0000-0000000000ee','n@x');
INSERT INTO public.player_profiles (user_id) SELECT id FROM auth.users WHERE email <> 'n@x';
INSERT INTO public.user_roles VALUES ('00000000-0000-0000-0000-0000000000aa','admin_master');
