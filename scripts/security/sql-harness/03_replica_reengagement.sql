-- Columns and tables the reengagement migration (20261210140000) reads, with production shapes.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_login_at timestamptz NULL;
ALTER TABLE auth.sessions ADD COLUMN IF NOT EXISTS updated_at timestamptz NULL;
ALTER TABLE auth.sessions ADD COLUMN IF NOT EXISTS refreshed_at timestamp without time zone NULL;
CREATE TABLE IF NOT EXISTS public.account_lifecycle_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  action text NOT NULL,
  user_id uuid NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);
