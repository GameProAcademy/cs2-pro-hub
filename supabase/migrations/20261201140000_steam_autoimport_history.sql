-- STEAM AUTO-IMPORT 2.0 — Phases 3–4: encrypted match-history authorization, incremental
-- discovery and acquisition tracking. ADDITIVE ONLY: three new tables, no change to any existing
-- table, function, policy, enum or pipeline object.
--
-- Security model
--  * RLS is ENABLED on every table and NO client policy is created: the browser never reads or
--    writes these rows directly. Only the server (service role, after checking the caller and the
--    feature flag) touches them and returns a redacted projection.
--  * The Game Authentication Code is stored ONLY as AES-256-GCM ciphertext + IV + key version.
--    The key lives in the server secret STEAM_HISTORY_ENC_KEY_V<n>, never in the database.
--    Revocation erases the ciphertext (the row stays as an audit trail without the secret).
--  * SteamID64 is text (never numeric: 17 digits exceed float precision).
--
-- Pipeline integration: a discovered match only REFERENCES the demo_jobs row created by the
-- existing upload flow (createDemoUpload → private bucket → enqueueDemoJob). There is no second
-- lifecycle; processing state is always read from demo_jobs.
--
-- Rollback (manual, loses only Steam auto-import state; nothing else depends on these tables):
--   DROP TABLE IF EXISTS public.steam_sync_runs;
--   DROP TABLE IF EXISTS public.steam_discovered_matches;
--   DROP TABLE IF EXISTS public.steam_history_authorizations;

CREATE TABLE IF NOT EXISTS public.steam_history_authorizations (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  steam_id64 text NOT NULL CHECK (steam_id64 ~ '^7656119[0-9]{10}$'),
  auth_code_ciphertext text,
  auth_code_iv text,
  auth_code_key_version smallint,
  -- First 2 / last 2 characters only (e.g. "AB…34"), for the owner to recognise the code.
  auth_code_hint text,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'paused', 'invalid', 'cursor_expired', 'revoked')),
  -- Last Match Sharing Code whose discovery was durably persisted (resume point).
  cursor_share_code text CHECK (cursor_share_code IS NULL OR cursor_share_code ~ '^CSGO(-[A-Za-z0-9]{5}){5}$'),
  auto_sync boolean NOT NULL DEFAULT true,
  next_sync_at timestamptz,
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_stop_reason text,
  last_new_matches integer,
  consecutive_failures integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT steam_history_secret_complete CHECK (
    (auth_code_ciphertext IS NULL AND auth_code_iv IS NULL AND auth_code_key_version IS NULL)
    OR (auth_code_ciphertext IS NOT NULL AND auth_code_iv IS NOT NULL AND auth_code_key_version IS NOT NULL)
  ),
  CONSTRAINT steam_history_revoked_has_no_secret CHECK (
    status <> 'revoked' OR auth_code_ciphertext IS NULL
  )
);

CREATE INDEX IF NOT EXISTS steam_history_authorizations_due
  ON public.steam_history_authorizations (next_sync_at NULLS FIRST)
  WHERE status = 'active' AND auto_sync IS TRUE;

CREATE TABLE IF NOT EXISTS public.steam_discovered_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  steam_id64 text NOT NULL CHECK (steam_id64 ~ '^7656119[0-9]{10}$'),
  -- Valve match id (unsigned 64-bit, decimal text). The identity of the match for de-duplication.
  valve_match_id text NOT NULL CHECK (valve_match_id ~ '^[0-9]{1,20}$'),
  share_code text CHECK (share_code IS NULL OR share_code ~ '^CSGO(-[A-Za-z0-9]{5}){5}$'),
  discovered_via text NOT NULL CHECK (discovered_via IN ('history_api', 'gcpd')),
  discovered_at timestamptz NOT NULL DEFAULT now(),
  -- Demo availability as last OBSERVED on Steam (never assumed):
  --   unknown     = only the share code is known (History API does not say if a demo exists)
  --   available   = the player's own Steam match page listed a replay link
  --   unavailable = the page listed the match without a replay link (expired / not recorded)
  demo_availability text NOT NULL DEFAULT 'unknown'
    CHECK (demo_availability IN ('unknown', 'available', 'unavailable')),
  availability_checked_at timestamptz,
  -- Facts read from the player's Steam match page (Valve data, not derived statistics).
  map_name text CHECK (map_name IS NULL OR map_name ~ '^[A-Za-z0-9_ ]{1,40}$'),
  match_started_at timestamptz,
  gcpd_tab text CHECK (gcpd_tab IS NULL OR gcpd_tab IN ('matchhistorypremier', 'matchhistorycompetitive', 'matchhistorywingman')),
  -- Acquisition: set only after the existing upload flow created/returned a demo job.
  acquisition_state text NOT NULL DEFAULT 'none'
    CHECK (acquisition_state IN ('none', 'failed', 'submitted')),
  acquisition_error text CHECK (acquisition_error IS NULL OR acquisition_error ~ '^[A-Z0-9_]{2,64}$'),
  acquisition_attempts integer NOT NULL DEFAULT 0,
  demo_job_id uuid,
  submitted_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, valve_match_id)
);

CREATE INDEX IF NOT EXISTS steam_discovered_matches_user_recent
  ON public.steam_discovered_matches (user_id, discovered_at DESC);

CREATE TABLE IF NOT EXISTS public.steam_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  trigger text NOT NULL CHECK (trigger IN ('connect', 'manual', 'scheduled')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  stop_reason text,
  pages integer NOT NULL DEFAULT 0,
  new_matches integer NOT NULL DEFAULT 0,
  http_statuses integer[] NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS steam_sync_runs_user_recent
  ON public.steam_sync_runs (user_id, started_at DESC);

ALTER TABLE public.steam_history_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.steam_discovered_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.steam_sync_runs ENABLE ROW LEVEL SECURITY;

-- Defence in depth: no direct grants to browser roles (service role bypasses RLS).
REVOKE ALL ON public.steam_history_authorizations FROM anon, authenticated;
REVOKE ALL ON public.steam_discovered_matches FROM anon, authenticated;
REVOKE ALL ON public.steam_sync_runs FROM anon, authenticated;

COMMENT ON TABLE public.steam_history_authorizations IS
  'Steam Auto-Import: encrypted Game Authentication Code (AES-256-GCM, key in server secret) and discovery cursor. Server-only.';
COMMENT ON TABLE public.steam_discovered_matches IS
  'Steam Auto-Import: Valve matches discovered for the player and their acquisition into the existing demo pipeline. Server-only.';
COMMENT ON TABLE public.steam_sync_runs IS
  'Steam Auto-Import: audit of discovery runs (no codes, no secrets). Server-only.';
