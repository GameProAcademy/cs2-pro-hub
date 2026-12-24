-- Reviewed copy of the current rule, for scripts/ci/ownership_gate.py. Never applied to any database.
-- It cannot be read from one migration: 20260906024007 creates the function and 20261021090000 (D19)
-- rewrites part of it at run time. The gate compares this copy with a database built from every migration.
CREATE FUNCTION public.owns_canonical_match(_match_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.matches m
      JOIN public.player_profiles p ON p.id = m.player_id
     WHERE m.id = _match_id AND p.user_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM public.match_participants mp
      JOIN public.player_profiles p ON p.id = mp.internal_player_id
     WHERE mp.match_id = _match_id AND p.user_id = auth.uid()
  ) OR EXISTS (
    -- D19: every user whose own demo job resolved to this Canonical match (the same
    -- demo content) reads the shared match facts; personal rows stay player-scoped.
    SELECT 1 FROM public.demo_jobs j
     WHERE j.match_id = _match_id AND j.user_id = auth.uid()
  );
$function$;
