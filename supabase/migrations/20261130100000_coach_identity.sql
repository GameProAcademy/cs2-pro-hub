-- Coach Identity — "Meu Treinador" (coach-identity-v1).
--
-- The coach character and temperament the player picked for the AI Coach. One row per player,
-- created when the player saves "Meu Treinador", removable by the player (DELETE = back to the
-- default CS2 PRO Coach) and removed with the player profile (ON DELETE CASCADE).
--
-- A separate table (not coach_preferences): coach_preferences.saved drives the optional
-- onboarding and "delete preferences" wipes that row; picking a coach must not change either.
-- Only stable ids are stored (no prompt, no image, no name). The CHECK whitelists must equal
-- COACH_PERSONA_IDS / COACH_TEMPERAMENT_IDS in src/lib/coach/identity/coachIdentity.ts.
-- Messages keep the identity they were written with in coach_messages.context_type
-- ("coach=<persona>:<temperament>:<version>"); nothing here rewrites old messages.
--
-- Additive and idempotent: safe to re-run.
-- Rollback: DROP TABLE IF EXISTS public.coach_identity;  (replies then use the default Coach)

CREATE TABLE IF NOT EXISTS public.coach_identity (
  player_id uuid PRIMARY KEY REFERENCES public.player_profiles(id) ON DELETE CASCADE,
  persona text NOT NULL CHECK (
    persona IN ('zonic', 'b1ad3', 'xtqzzz', 'hally', 'saw', 'sycrone', 'maaraa', 'sidde')
  ),
  temperament text NOT NULL CHECK (
    temperament IN (
      'estrategista', 'exigente', 'resenha', 'parceiro',
      'veterano', 'motivador', 'professor', 'comandante'
    )
  ),
  version smallint NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.coach_identity ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.coach_identity FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.coach_identity TO authenticated;
GRANT ALL ON public.coach_identity TO service_role;

DROP POLICY IF EXISTS coach_identity_own ON public.coach_identity;
CREATE POLICY coach_identity_own ON public.coach_identity
  FOR ALL TO authenticated
  USING (public.owns_player(player_id))
  WITH CHECK (public.owns_player(player_id));
