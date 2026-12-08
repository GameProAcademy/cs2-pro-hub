-- CS2 PRO TIMES — T8 (plan §10–11): MVP per team match (`cs2.team-match-mvp.v1`).
-- Written only by the server (service_role) from official match_metrics; read by team members.
-- The public team page shows MVP badges only through its server whitelist. Not a team score and
-- never changes the individual CS2 PRO Score.

CREATE TABLE IF NOT EXISTS public.team_match_mvp (
  team_match_id uuid PRIMARY KEY REFERENCES public.team_matches(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  contract_version text NOT NULL CHECK (contract_version = 'cs2.team-match-mvp.v1'),
  member_id uuid NULL REFERENCES public.team_members(id) ON DELETE SET NULL,
  state text NOT NULL CHECK (state IN ('MVP','PARTIAL','INSUFFICIENT_SAMPLE')),
  score numeric NULL CHECK (score IS NULL OR score BETWEEN 0 AND 1),
  components jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(components) <= 8192),
  input_digest text NOT NULL CHECK (char_length(input_digest) <= 64),
  computed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_match_mvp_team_idx ON public.team_match_mvp (team_id, member_id);
ALTER TABLE public.team_match_mvp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_match_mvp FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.team_match_mvp TO authenticated;
GRANT ALL ON public.team_match_mvp TO service_role;
CREATE POLICY team_match_mvp_read ON public.team_match_mvp FOR SELECT TO authenticated
  USING (public.is_team_member(team_id) OR public.is_admin_master(auth.uid()));
