-- Coach Personality 2.0: Jab Jabich replaces sycrone in the coach catalog.
--
-- The persona whitelist must equal COACH_PERSONA_IDS in src/lib/coach/identity/coachIdentity.ts.
-- Saved identities with the retired id are moved to its replacement (production had 0 such rows
-- and 0 replies tagged coach=sycrone on 2026-11-30). Replies keep their stored context_type tag
-- untouched: a retired id renders as the default CS2 PRO Coach, nothing is rewritten.
--
-- Does not touch 20261130100000_coach_identity.sql (already applied). Idempotent: safe to re-run.
-- Rollback: restore the previous CHECK (persona IN ('zonic','b1ad3','xtqzzz','hally','saw',
-- 'sycrone','maaraa','sidde')) after moving any jab_jabich rows back or deleting them.

UPDATE public.coach_identity
   SET persona = 'jab_jabich', updated_at = now()
 WHERE persona = 'sycrone';

ALTER TABLE public.coach_identity DROP CONSTRAINT IF EXISTS coach_identity_persona_check;
ALTER TABLE public.coach_identity ADD CONSTRAINT coach_identity_persona_check CHECK (
  persona IN ('zonic', 'b1ad3', 'xtqzzz', 'hally', 'saw', 'jab_jabich', 'maaraa', 'sidde')
);
