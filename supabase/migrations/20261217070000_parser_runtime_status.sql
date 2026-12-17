-- W6/F3 — parser monitoring from evidence the app already owns.
--
-- The durable parser PULLS work through the bridge; the app never needs to reach it. The old
-- admin check probed DEMO_PARSER_URL (/health, /version), which a pull-only parser does not
-- expose, so the panel showed "Parser indisponível" while jobs were being processed. This adds:
--   * private.parser_worker_presence — last bridge poll per worker (written at most every 30 s);
--   * public.record_parser_worker_poll — service_role only, called by the bridge on each claim;
--   * public.parser_runtime_status — service_role only, aggregate numbers (no ids, no secrets),
--     classified by the app (src/lib/pipeline/parserRuntimeStatus.ts).
-- Non-destructive. Touches neither the claim, the queue nor demo retention/cleanup.

CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS private.parser_worker_presence (
  worker_id text PRIMARY KEY CHECK (char_length(worker_id) BETWEEN 3 AND 128),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_poll_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE private.parser_worker_presence FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_parser_worker_poll(_worker_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF _worker_id IS NULL OR char_length(_worker_id) NOT BETWEEN 3 AND 128 THEN
    RETURN;
  END IF;
  INSERT INTO private.parser_worker_presence AS p (worker_id)
  VALUES (_worker_id)
  ON CONFLICT (worker_id) DO UPDATE
    SET last_poll_at = now()
    WHERE p.last_poll_at < now() - interval '30 seconds';
  -- Bounded: workers not seen for 7 days are forgotten.
  DELETE FROM private.parser_worker_presence WHERE last_poll_at < now() - interval '7 days';
END;
$$;
REVOKE ALL ON FUNCTION public.record_parser_worker_poll(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_parser_worker_poll(text) TO service_role;

CREATE OR REPLACE FUNCTION public.parser_runtime_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _m record;
  _out jsonb;
BEGIN
  SELECT queue_length, oldest_msg_age_sec INTO _m FROM pgmq.metrics('demo_parse');
  SELECT jsonb_build_object(
    'now', now(),
    'last_poll_at', (SELECT max(last_poll_at) FROM private.parser_worker_presence),
    'workers_polling_2m', (SELECT count(*) FROM private.parser_worker_presence
                            WHERE last_poll_at >= now() - interval '2 minutes'),
    'queue_length', coalesce(_m.queue_length, 0),
    'queue_oldest_age_sec', _m.oldest_msg_age_sec,
    'processing_jobs', (SELECT count(*) FROM public.demo_jobs
                         WHERE status = 'processing' AND finished_at IS NULL),
    'oldest_heartbeat_age_sec', (SELECT extract(epoch FROM now() - min(coalesce(heartbeat_at, started_at, dispatched_at)))::int
                                  FROM public.demo_jobs
                                  WHERE status = 'processing' AND finished_at IS NULL),
    'last_finished_at', (SELECT max(finished_at) FROM public.demo_jobs
                          WHERE status IN ('processed', 'failed', 'blocked_raw_audit')),
    'last_parser_revision', (SELECT parser_revision FROM public.demo_jobs
                              WHERE status = 'processed' AND parser_revision IS NOT NULL
                              ORDER BY finished_at DESC NULLS LAST LIMIT 1),
    'identity_mismatch_30m', (SELECT count(*) FROM public.demo_jobs
                               WHERE error_code = 'PARSER_IDENTITY_MISMATCH'
                                 AND updated_at >= now() - interval '30 minutes')
  ) INTO _out;
  RETURN _out;
END;
$$;
REVOKE ALL ON FUNCTION public.parser_runtime_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.parser_runtime_status() TO service_role;
