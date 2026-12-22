-- Counter-example, lab only: SELECT around a function that still receives the row's match_id.
ALTER POLICY round_events_select_own ON public.round_events USING ((SELECT public.is_staff(auth.uid())) OR (SELECT public.owns_canonical_match(match_id)));
ALTER POLICY "Players read their round players" ON public.round_players USING ((SELECT public.owns_canonical_match(match_id)));
ALTER POLICY "Players read their match participants" ON public.match_participants USING ((SELECT public.owns_canonical_match(match_id)));
ALTER POLICY match_rounds_select_own ON public.match_rounds USING ((SELECT public.is_staff(auth.uid())) OR (SELECT public.owns_canonical_match(match_id)));
