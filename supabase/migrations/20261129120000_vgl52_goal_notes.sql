-- VGL 5.2 (11): the player's own text for each objective declared in the profile.
--
-- The profile keeps replacing `player_profile_goals` on every save (save_player_profile deletes
-- and re-inserts), so the editable text lives in its own table keyed by (player_id, goal_code):
-- choosing the objective again brings the player's text back, and nothing here is touched by
-- the profile save. A missing row means "show the default explanation" (i18n, not stored).
-- Access: the owner only (owns_player), staff may read, like player_profile_goals.

CREATE TABLE IF NOT EXISTS public.player_goal_notes (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES public.player_profiles(id) ON DELETE CASCADE,
  goal_code text NOT NULL CHECK (goal_code IN ('CLIMB_RATING','AIM_MECHANICS','GAMESENSE_DECISION','CONSISTENCY','COMPETITIVE_TEAM','PRO_CAREER')),
  title text CHECK (title IS NULL OR char_length(title) BETWEEN 1 AND 80),
  note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 1200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT player_goal_notes_unique UNIQUE (player_id, goal_code)
);

REVOKE ALL ON public.player_goal_notes FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.player_goal_notes TO authenticated;
GRANT ALL ON public.player_goal_notes TO service_role;
ALTER TABLE public.player_goal_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner manages own goal notes" ON public.player_goal_notes;
CREATE POLICY "Owner manages own goal notes" ON public.player_goal_notes
  FOR ALL TO authenticated
  USING (public.owns_player(player_id))
  WITH CHECK (public.owns_player(player_id));

DROP POLICY IF EXISTS "Staff reads goal notes" ON public.player_goal_notes;
CREATE POLICY "Staff reads goal notes" ON public.player_goal_notes
  FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

DROP TRIGGER IF EXISTS player_goal_notes_touch ON public.player_goal_notes;
CREATE TRIGGER player_goal_notes_touch BEFORE UPDATE ON public.player_goal_notes
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
