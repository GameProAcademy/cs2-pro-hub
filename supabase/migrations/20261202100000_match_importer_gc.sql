-- CS2 PRO MATCH IMPORTER — Gamers Club adapter: per-player tracking of GC matches whose demo the
-- player's browser imports. ADDITIVE ONLY: one new table; no existing table, function, policy, enum
-- or pipeline object is changed.
--
-- Same model as steam_discovered_matches (20261201140000):
--  * RLS ENABLED, NO client policy, REVOKE ALL from anon/authenticated: server functions only.
--  * A row only REFERENCES the demo_jobs row created by the existing upload flow (createDemoUpload →
--    private bucket → enqueueDemoJob). Processing state is always read from demo_jobs.
--  * Identity: rows are written only after the server checked that the Gamers Club session's SteamID64
--    equals the caller's OpenID-verified SteamID64.
--
-- Rollback (loses only GC import tracking; nothing depends on it):
--   DROP TABLE IF EXISTS public.gc_match_imports;

CREATE TABLE IF NOT EXISTS public.gc_match_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  -- Gamers Club player id of the browser session that listed the match (digits).
  gc_player_id text NOT NULL CHECK (gc_player_id ~ '^[0-9]{1,12}$'),
  -- Gamers Club lobby match id (digits) — identity of the match for de-duplication.
  gc_match_id text NOT NULL CHECK (gc_match_id ~ '^[0-9]{1,12}$'),
  discovered_at timestamptz NOT NULL DEFAULT now(),
  played_at timestamptz,
  map_name text CHECK (map_name IS NULL OR map_name ~ '^[A-Za-z0-9_ ]{1,40}$'),
  -- As last OBSERVED on Gamers Club (`demoAvailable`), never assumed.
  demo_availability text NOT NULL DEFAULT 'unknown'
    CHECK (demo_availability IN ('unknown', 'available', 'unavailable')),
  availability_checked_at timestamptz,
  acquisition_state text NOT NULL DEFAULT 'none'
    CHECK (acquisition_state IN ('none', 'failed', 'submitted')),
  acquisition_error text CHECK (acquisition_error IS NULL OR acquisition_error ~ '^[A-Z0-9_]{2,64}$'),
  acquisition_attempts integer NOT NULL DEFAULT 0,
  demo_job_id uuid,
  submitted_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, gc_match_id)
);

CREATE INDEX IF NOT EXISTS gc_match_imports_user_recent
  ON public.gc_match_imports (user_id, discovered_at DESC);

ALTER TABLE public.gc_match_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gc_match_imports FROM anon, authenticated;

COMMENT ON TABLE public.gc_match_imports IS
  'Match Importer (Gamers Club): matches of the player whose demo his own browser imports into the existing pipeline. Server-only.';
