-- Replica of the admin alert log (Missão 3) used by the security-events migration (20261211130000).
CREATE TABLE IF NOT EXISTS public.admin_alert_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CONSTRAINT admin_alert_log_kind_check CHECK (kind IN ('team_request', 'team_request_updated')),
  dedupe_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  email_status text NULL
);
