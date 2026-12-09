-- CS2 PRO TIMES — G3 traceability (2026-12-09), before enabling TEAM_FANOUT_ENABLED in production.
-- A retry of the same team upload must not erase the evidence of the distribution that wrote data:
-- once a member was `projected` by this upload, later attempts (`already_present` because the retry
-- finds his rows, or a `skipped`/`failed` attempt) keep `projected`, its reason and timestamp.
-- Every other transition is recorded as before (latest state).
-- Same signature and grants (service_role only). Rollback: re-run the body from 20261208220000.

CREATE OR REPLACE FUNCTION public.team_record_distribution(_upload_id uuid, _member_id uuid, _team_id uuid,
  _match_id uuid, _job_id uuid, _state text, _reason text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.team_demo_distributions AS d (upload_id, member_id, team_id, match_id, job_id, state, reason, at)
  VALUES (_upload_id, _member_id, _team_id, _match_id, _job_id, _state, _reason, now())
  ON CONFLICT (upload_id, member_id) DO UPDATE SET
    state = CASE WHEN d.state = 'projected' THEN d.state ELSE EXCLUDED.state END,
    reason = CASE WHEN d.state = 'projected' THEN d.reason ELSE EXCLUDED.reason END,
    at = CASE WHEN d.state = 'projected' THEN d.at ELSE now() END,
    match_id = CASE WHEN d.state = 'projected' THEN d.match_id ELSE EXCLUDED.match_id END,
    job_id = CASE WHEN d.state = 'projected' THEN d.job_id ELSE coalesce(EXCLUDED.job_id, d.job_id) END
$$;
