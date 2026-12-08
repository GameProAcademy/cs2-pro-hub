-- Mission 2 (final hardening) — Tutorial & Suporte.
--
-- 1. guided_tour_progress (in-app guided tours, NOT a training/LMS table): the Academy progress per user, on the server (the source of truth
--    across devices, browsers and the PWA). UX only: nothing in the app authorises anything from
--    it. One row per (user, tutorial); the player reads and writes only their own rows.
-- 2. demo_problem_reports gains kind = 'platform' so the "Relatar um bug" form of /support uses
--    the SAME reports system (table, protocol, rate limit, support e-mail) as "Reportar problema"
--    of a demo. A platform report has no demo job. Existing rows become kind = 'demo'.
--
-- Additive and idempotent: safe to re-run.
-- Rollback:
--   DROP FUNCTION IF EXISTS public.claim_platform_problem_report(uuid, text, text, text, text, text, integer);
--   DROP TABLE IF EXISTS public.guided_tour_progress;
--   (the demo_problem_reports changes are compatible with the old code; to revert:
--    DELETE FROM public.demo_problem_reports WHERE kind = 'platform'; then restore the NOT NULLs,
--    the 1000-char details CHECK and drop column kind.)

-- 1 ─────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.guided_tour_progress (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tutorial_id text NOT NULL CHECK (tutorial_id ~ '^[a-z0-9-]{2,48}$'),
  version smallint NOT NULL DEFAULT 1 CHECK (version >= 1),
  step smallint NOT NULL DEFAULT 0 CHECK (step >= 0 AND step < 64),
  completed_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, tutorial_id)
);

ALTER TABLE public.guided_tour_progress ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.guided_tour_progress FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.guided_tour_progress TO authenticated;
GRANT ALL ON public.guided_tour_progress TO service_role;

DROP POLICY IF EXISTS guided_tour_progress_own ON public.guided_tour_progress;
CREATE POLICY guided_tour_progress_own ON public.guided_tour_progress
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 2 ─────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.demo_problem_reports
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'demo';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'demo_problem_reports_kind_chk'
  ) THEN
    ALTER TABLE public.demo_problem_reports
      ADD CONSTRAINT demo_problem_reports_kind_chk CHECK (
        (kind = 'demo' AND job_id IS NOT NULL AND attempt_number IS NOT NULL AND job_status IS NOT NULL)
        OR (kind = 'platform' AND job_id IS NULL)
      );
  END IF;
END $$;

ALTER TABLE public.demo_problem_reports ALTER COLUMN job_id DROP NOT NULL;
ALTER TABLE public.demo_problem_reports ALTER COLUMN attempt_number DROP NOT NULL;
ALTER TABLE public.demo_problem_reports ALTER COLUMN job_status DROP NOT NULL;

-- A platform report carries title + description + steps + expected + actual in `details`.
ALTER TABLE public.demo_problem_reports DROP CONSTRAINT IF EXISTS demo_problem_reports_details_len_chk;
ALTER TABLE public.demo_problem_reports
  ADD CONSTRAINT demo_problem_reports_details_len_chk
  CHECK (details IS NULL OR char_length(details) <= 4000);

CREATE INDEX IF NOT EXISTS demo_problem_reports_kind_idx
  ON public.demo_problem_reports (kind, created_at DESC);

-- Same claim semantics as claim_demo_problem_report (one shared hourly limit per player, unique
-- GP-XXXXXX protocol, serialised per player), without a demo job.
CREATE OR REPLACE FUNCTION public.claim_platform_problem_report(
  _user_id uuid,
  _category text,
  _details text,
  _locale text,
  _page text,
  _app_version text,
  _max_per_hour integer DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_recent integer;
  v_protocol text;
  v_id uuid;
  v_alphabet constant text := '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_try integer := 0;
BEGIN
  IF _user_id IS NULL OR coalesce(btrim(_details), '') = '' THEN
    RETURN jsonb_build_object('state', 'invalid');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('demo_problem_report:' || _user_id::text, 0));

  SELECT count(*) INTO v_recent
    FROM public.demo_problem_reports r
   WHERE r.user_id = _user_id
     AND r.created_at > now() - interval '1 hour';
  IF v_recent >= greatest(1, coalesce(_max_per_hour, 5)) THEN
    RETURN jsonb_build_object('state', 'rate_limited');
  END IF;

  LOOP
    v_try := v_try + 1;
    v_protocol := 'GP-' || (
      SELECT string_agg(substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1), '')
        FROM generate_series(1, 6)
    );
    BEGIN
      INSERT INTO public.demo_problem_reports (
        kind, protocol, user_id, job_id, attempt_number, retry_count, occurrence_key, category,
        job_status, details, locale, page, app_version
      ) VALUES (
        'platform', v_protocol, _user_id, NULL, NULL, 0,
        'platform:' || gen_random_uuid()::text, left(coalesce(_category, 'other'), 64),
        NULL, left(_details, 4000), left(coalesce(_locale, 'pt-BR'), 10),
        left(_page, 200), left(_app_version, 64)
      )
      RETURNING id INTO v_id;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_try >= 8 THEN
        RAISE;
      END IF;
    END;
  END LOOP;

  RETURN jsonb_build_object('state', 'created', 'protocol', v_protocol, 'report_id', v_id);
END;
$$;

REVOKE ALL ON FUNCTION public.claim_platform_problem_report(
  uuid, text, text, text, text, text, integer
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_platform_problem_report(
  uuid, text, text, text, text, text, integer
) TO service_role;
