-- CS2 PRO Security Program — Phase 6 (G1): per-player limits on demo upload reservations.
--
-- Every path that creates an upload row (reserve_demo_upload, the parser-upgrade attempt, admin
-- replays) inserts into public.uploads, so the limit lives in a BEFORE INSERT trigger serialised by
-- a per-player advisory lock: concurrent requests cannot both slip under the limit, and no client
-- counter is trusted. Limits are generous against real use (production peak before this change:
-- 3 reservations in an hour, 6 in a day per player):
--   * 20 reservations per hour and 60 per 24 h per player  → UPLOAD_RATE_LIMITED
--   * 5 open uploads at once (pending / processing / cancel_requested) → UPLOAD_CONCURRENCY_LIMIT
-- An upload that stays 'pending' for more than 6 h (abandoned: the file never arrived or the job
-- was never queued) stops counting as open, so a broken attempt never blocks the player for long.
-- The error HINT carries the seconds to wait; the app maps it to a message and records the
-- security event (an event written here would roll back with the refused insert).
--
-- Rollback: DROP TRIGGER uploads_quota ON public.uploads; DROP FUNCTION public.uploads_quota_guard();

CREATE OR REPLACE FUNCTION public.uploads_quota_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE _hour int; _day int; _open int; _oldest_hour timestamptz; _wait int;
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('upload_quota:' || NEW.user_id::text, 0));
  SELECT count(*) FILTER (WHERE u.created_at > now() - interval '1 hour'),
         count(*),
         min(u.created_at) FILTER (WHERE u.created_at > now() - interval '1 hour')
    INTO _hour, _day, _oldest_hour
    FROM public.uploads u
   WHERE u.user_id = NEW.user_id AND u.created_at > now() - interval '24 hours';
  IF _hour >= 20 OR _day >= 60 THEN
    _wait := CASE WHEN _hour >= 20
                  THEN greatest(60, ceil(extract(epoch FROM (_oldest_hour + interval '1 hour' - now())))::int)
                  ELSE 3600 END;
    RAISE EXCEPTION 'UPLOAD_RATE_LIMITED' USING ERRCODE = 'P0001', HINT = 'retry_after=' || _wait;
  END IF;
  SELECT count(*) INTO _open FROM public.uploads u
   WHERE u.user_id = NEW.user_id
     AND (u.status::text IN ('processing', 'cancel_requested')
          OR (u.status::text = 'pending' AND u.created_at > now() - interval '6 hours'));
  IF _open >= 5 THEN
    RAISE EXCEPTION 'UPLOAD_CONCURRENCY_LIMIT' USING ERRCODE = 'P0001', HINT = 'retry_after=300';
  END IF;
  RETURN NEW;
END $function$;

REVOKE ALL ON FUNCTION public.uploads_quota_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS uploads_quota ON public.uploads;
CREATE TRIGGER uploads_quota BEFORE INSERT ON public.uploads
  FOR EACH ROW EXECUTE FUNCTION public.uploads_quota_guard();
