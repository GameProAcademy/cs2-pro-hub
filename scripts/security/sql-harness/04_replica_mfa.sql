-- Replica of the auth-server objects used by the optional-MFA migration (20261211100000):
-- auth.mfa_factors (status verified/unverified) and the per-session assurance level.
CREATE TYPE auth.factor_status AS ENUM ('unverified', 'verified');
CREATE TYPE auth.aal_level AS ENUM ('aal1', 'aal2', 'aal3');
CREATE TABLE auth.mfa_factors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  friendly_name text,
  factor_type text NOT NULL DEFAULT 'totp',
  status auth.factor_status NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE auth.sessions ADD COLUMN IF NOT EXISTS aal auth.aal_level NULL;
-- Columns read by the session-management functions (20261211110000).
ALTER TABLE auth.sessions ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE auth.sessions ADD COLUMN IF NOT EXISTS refreshed_at timestamp;
ALTER TABLE auth.sessions ADD COLUMN IF NOT EXISTS user_agent text;
