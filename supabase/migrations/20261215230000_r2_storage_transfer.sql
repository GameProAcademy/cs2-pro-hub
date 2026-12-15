-- Infra migration (2026-12-15, owner mission "Migração definitiva da infraestrutura"):
-- one-way copy of the NON-demo Storage objects needed after the move off Lovable Cloud
-- (RAW evidence -> Cloudflare R2) and the hand-off of the database export to the migration
-- runner. Everything runs through the existing scheduler secret (verify_pipeline_cron_secret);
-- nothing here is reachable by anon/authenticated, and nothing deletes Storage objects.
--
--   private.r2_transfer_config  gateway URL + per-destination tokens (service_role only, via RPC)
--   private.r2_transfer_queue   one row per object to copy; claim token + SKIP LOCKED; idempotent
--   public.r2_transfer_claim / r2_transfer_finish / r2_transfer_config_get   (service_role only)
--
-- Demo files are refused at three layers: the queue CHECK below, the route, and the gateway.

BEGIN;

CREATE TABLE IF NOT EXISTS private.r2_transfer_config (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  gateway_url text NOT NULL CHECK (gateway_url ~ '^https://'),
  tokens jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS private.r2_transfer_queue (
  id bigserial PRIMARY KEY,
  source_bucket text NOT NULL,
  source_name text NOT NULL,
  dest text NOT NULL CHECK (dest IN ('evidence')),
  dest_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','claimed','done','failed')),
  attempts integer NOT NULL DEFAULT 0,
  claim_token uuid,
  claimed_until timestamptz,
  source_bytes bigint,
  sha256 text CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (source_bucket, source_name, dest),
  CONSTRAINT r2_transfer_queue_no_demos CHECK (
    source_bucket NOT IN ('demos','r5-forensic-staging')
    AND lower(source_name) NOT LIKE '%.dem'
    AND lower(dest_key) NOT LIKE '%.dem'
    AND dest_key NOT LIKE '%..%'
  )
);
CREATE INDEX IF NOT EXISTS r2_transfer_queue_pending_idx
  ON private.r2_transfer_queue (status, id) WHERE status IN ('pending','claimed');

ALTER TABLE private.r2_transfer_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.r2_transfer_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.r2_transfer_config, private.r2_transfer_queue FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.r2_transfer_config_get()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path = ''
AS $function$
  SELECT jsonb_build_object('gateway_url', c.gateway_url, 'tokens', c.tokens)
    FROM private.r2_transfer_config c WHERE c.id;
$function$;

-- Claims up to _limit items (pending, or claimed with an expired claim) that have < 5 attempts.
CREATE OR REPLACE FUNCTION public.r2_transfer_claim(_limit integer, _claim_seconds integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE _token uuid := gen_random_uuid(); _items jsonb;
BEGIN
  IF _limit IS NULL OR _limit < 1 OR _limit > 50 THEN RAISE EXCEPTION 'R2_TRANSFER_BAD_LIMIT'; END IF;
  IF _claim_seconds IS NULL OR _claim_seconds < 30 OR _claim_seconds > 900 THEN
    RAISE EXCEPTION 'R2_TRANSFER_BAD_CLAIM';
  END IF;
  WITH picked AS (
    SELECT q.id FROM private.r2_transfer_queue q
     WHERE q.attempts < 5
       AND (q.status = 'pending' OR (q.status = 'claimed' AND q.claimed_until < now()))
     ORDER BY q.id
     LIMIT _limit
     FOR UPDATE SKIP LOCKED
  ), upd AS (
    UPDATE private.r2_transfer_queue q
       SET status = 'claimed', claim_token = _token, attempts = q.attempts + 1,
           claimed_until = now() + make_interval(secs => _claim_seconds)
      FROM picked WHERE q.id = picked.id
    RETURNING q.id, q.source_bucket, q.source_name, q.dest, q.dest_key
  )
  SELECT coalesce(jsonb_agg(to_jsonb(upd) ORDER BY upd.id), '[]'::jsonb) INTO _items FROM upd;
  RETURN jsonb_build_object('claim_token', _token, 'items', _items);
END; $function$;

-- Finishes one claimed item. Success needs the SHA-256 the gateway verified; failure releases the
-- item back to pending (or 'failed' after 5 attempts) with a short error code.
CREATE OR REPLACE FUNCTION public.r2_transfer_finish(
  _id bigint, _claim_token uuid, _ok boolean, _source_bytes bigint, _sha256 text, _error text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE _n integer;
BEGIN
  IF _ok AND (_sha256 IS NULL OR _sha256 !~ '^[0-9a-f]{64}$' OR _source_bytes IS NULL) THEN
    RAISE EXCEPTION 'R2_TRANSFER_FINISH_WITHOUT_PROOF';
  END IF;
  UPDATE private.r2_transfer_queue q
     SET status = CASE WHEN _ok THEN 'done' WHEN q.attempts >= 5 THEN 'failed' ELSE 'pending' END,
         sha256 = CASE WHEN _ok THEN _sha256 ELSE q.sha256 END,
         source_bytes = coalesce(_source_bytes, q.source_bytes),
         last_error = CASE WHEN _ok THEN NULL ELSE left(coalesce(_error, 'UNKNOWN'), 200) END,
         finished_at = CASE WHEN _ok THEN now() ELSE q.finished_at END,
         claim_token = NULL, claimed_until = NULL
   WHERE q.id = _id AND q.status = 'claimed' AND q.claim_token = _claim_token;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n = 1;
END; $function$;

REVOKE ALL ON FUNCTION public.r2_transfer_config_get() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.r2_transfer_claim(integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.r2_transfer_finish(bigint, uuid, boolean, bigint, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.r2_transfer_config_get() TO service_role;
GRANT EXECUTE ON FUNCTION public.r2_transfer_claim(integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.r2_transfer_finish(bigint, uuid, boolean, bigint, text, text) TO service_role;

COMMIT;
