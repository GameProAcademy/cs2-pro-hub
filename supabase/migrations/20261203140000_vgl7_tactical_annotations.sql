-- VGL 7.0 — Tactical Drawing: the player's own drawings over the radar of a round (or a saved
-- moment). ADDITIVE ONLY: one new table; no canonical table, function or policy is changed and
-- nothing here is match data — shapes are user notes in radar pixels (0..1024), the same frame as
-- the replay (`radar-transform-v1`), so they stay aligned with the map without touching it.
--
-- Security (same model as moment_bookmarks, PM5):
--   * RLS enabled; every policy is "own rows only" (user_id = auth.uid());
--   * an annotation may only point at a match the caller owns (public.owns_canonical_match) and,
--     when linked, at one of the caller's own moments;
--   * no public sharing; size-capped payload (<= 64 KiB, <= 200 shapes, validated server-side too).
--
-- Rollback (loses only drawings): DROP TABLE IF EXISTS public.tactical_annotations;

CREATE TABLE IF NOT EXISTS public.tactical_annotations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  moment_id uuid REFERENCES public.moment_bookmarks(id) ON DELETE SET NULL,
  map text NOT NULL CHECK (map ~ '^[a-z0-9_]{1,40}$'),
  level text NOT NULL DEFAULT 'default' CHECK (level IN ('default', 'lower')),
  round_number integer NOT NULL CHECK (round_number BETWEEN 0 AND 99),
  tick integer CHECK (tick IS NULL OR tick >= 0),
  title text NOT NULL DEFAULT '' CHECK (char_length(title) <= 120),
  shapes jsonb NOT NULL CHECK (
    jsonb_typeof(shapes) = 'array'
    AND jsonb_array_length(shapes) <= 200
    AND pg_column_size(shapes) <= 65536
  ),
  schema_version smallint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tactical_annotations_user_match_round_idx
  ON public.tactical_annotations (user_id, match_id, round_number, created_at DESC);

ALTER TABLE public.tactical_annotations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tactical_annotations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tactical_annotations TO authenticated;
GRANT ALL ON public.tactical_annotations TO service_role;

DROP POLICY IF EXISTS tactical_annotations_select_own ON public.tactical_annotations;
CREATE POLICY tactical_annotations_select_own ON public.tactical_annotations FOR SELECT TO authenticated
  USING (user_id = auth.uid());
DROP POLICY IF EXISTS tactical_annotations_insert_own ON public.tactical_annotations;
CREATE POLICY tactical_annotations_insert_own ON public.tactical_annotations FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.owns_canonical_match(match_id)
    AND (moment_id IS NULL OR EXISTS (
      SELECT 1 FROM public.moment_bookmarks b WHERE b.id = moment_id AND b.user_id = auth.uid()
    ))
  );
DROP POLICY IF EXISTS tactical_annotations_update_own ON public.tactical_annotations;
CREATE POLICY tactical_annotations_update_own ON public.tactical_annotations FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND public.owns_canonical_match(match_id)
    AND (moment_id IS NULL OR EXISTS (
      SELECT 1 FROM public.moment_bookmarks b WHERE b.id = moment_id AND b.user_id = auth.uid()
    ))
  );
DROP POLICY IF EXISTS tactical_annotations_delete_own ON public.tactical_annotations;
CREATE POLICY tactical_annotations_delete_own ON public.tactical_annotations FOR DELETE TO authenticated
  USING (user_id = auth.uid());

COMMENT ON TABLE public.tactical_annotations IS
  'VGL 7.0: the player''s own tactical drawings over a round radar (radar pixels). Own rows only; not match data.';
