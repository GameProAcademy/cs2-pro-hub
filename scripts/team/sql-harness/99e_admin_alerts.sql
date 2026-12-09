-- Missão 3 (F3): admin alert settings, dedup claim, Command Center numbers. Run after the team
-- migrations + 20261209100000_admin_alerts.sql (with the two stub tables below created first).
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (id bigserial, admin_user_id uuid, action text, target_user_id uuid, metadata jsonb);
CREATE TABLE IF NOT EXISTS public.demo_problem_reports (id bigserial, created_at timestamptz default now());
-- (migration 20261209100000_admin_alerts.sql is loaded before this file)
INSERT INTO public.user_roles VALUES ('00000000-0000-0000-0000-0000000000aa','admin_master') ON CONFLICT DO NOTHING;
SET ROLE authenticated;
SELECT set_config('request.uid','00000000-0000-0000-0000-0000000000aa',false);
SELECT public.admin_get_alert_settings()->>'recipient' = 'ia@gamepro.academy' AS seeded;
SELECT public.admin_set_alert_settings(' IA@GamePro.Academy ', true)->>'recipient' AS normalized;
SELECT public.admin_command_center_teams() ? 'pendingRequests' AS cc;
SELECT set_config('request.uid','00000000-0000-0000-0000-00000000000b',false);
DO $$ BEGIN PERFORM public.admin_get_alert_settings(); RAISE EXCEPTION 'should fail'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN PERFORM public.admin_alert_claim('team_request','x'); RAISE EXCEPTION 'should fail'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;
SELECT public.admin_alert_claim('team_request','req:1') AS first, public.admin_alert_claim('team_request','req:1') IS NULL AS dedup;
UPDATE public.admin_alert_settings SET enabled=false;
SELECT public.admin_alert_claim('team_request','req:2') IS NULL AS disabled;
SELECT (SELECT count(*) FROM public.admin_audit_logs) AS audits;
