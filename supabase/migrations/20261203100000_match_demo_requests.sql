-- FACEIT MATCH INTELLIGENCE — "send the demo of this match" requests.
--
-- Problem: a player looking at a FACEIT match (API data only) can send that match's demo from its
-- Match Room. The demo travels through the EXISTING upload pipeline (submitDemo → TUS → job →
-- Railway parser → canonical persistence); this table only remembers which canonical match the
-- player said the demo belongs to, so the pipeline can VALIDATE that claim (map, start, score,
-- uploader's verified SteamID, roster) and attach the demo observation to that same canonical
-- match instead of creating a second one. It never stores a demo, a code or a secret.
--
-- Keyed by (user_id, demo_sha256): the request exists BEFORE the upload starts, so the worker can
-- never process the demo before knowing the target (no race with a fast job).
--
-- Security: RLS enabled, no client policy, no grants to anon/authenticated — only the server
-- (service role, after checking the caller owns the match) reads/writes it.
--
-- Rollback (loses only pending/decided requests; the demos and matches are untouched):
--   DROP TABLE IF EXISTS public.match_demo_requests;

CREATE TABLE IF NOT EXISTS public.match_demo_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  match_id uuid NOT NULL REFERENCES public.matches (id) ON DELETE CASCADE,
  demo_sha256 text NOT NULL CHECK (demo_sha256 ~ '^[0-9a-f]{64}$'),
  job_id uuid,
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'submitted', 'attached', 'rejected', 'duplicate', 'failed')),
  -- Decision codes only (e.g. ATTACH / REJECT_MAP) and resolver signals; no personal data.
  decision text CHECK (decision IS NULL OR decision ~ '^[A-Z_]{2,40}$'),
  decision_signals text[] NOT NULL DEFAULT '{}',
  decided_match_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  UNIQUE (user_id, demo_sha256)
);

CREATE INDEX IF NOT EXISTS match_demo_requests_user_match
  ON public.match_demo_requests (user_id, match_id, created_at DESC);

ALTER TABLE public.match_demo_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.match_demo_requests FROM anon, authenticated;

COMMENT ON TABLE public.match_demo_requests IS
  'FACEIT Match Intelligence: demo sent from a Match Room for a specific canonical match; validated by the pipeline before attaching. Server-only.';
