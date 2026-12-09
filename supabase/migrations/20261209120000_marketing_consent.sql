-- Missão 3 (Frente 4) — marketing consent and the vendor-agnostic sync outbox (Sender first).
--
-- * marketing_consents: the account's OWN, explicit choice (never pre-checked), the version of
--   the consent text it agreed to, when, from where; revocable at any time. The e-mail is
--   snapshotted so an "erase" can still reach the provider after the account is deleted.
-- * marketing_consent_events: append-only history (grant/revoke + version).
-- * marketing_sync_outbox: one row per change to push to the marketing provider (subscribe,
--   unsubscribe, locale group change, erase) with a dedupe key. Rows stay pending while the
--   provider is not configured: nothing is simulated.
-- Users read/write only their own consent through RPCs; the tables are service-role only.

CREATE TABLE IF NOT EXISTS public.marketing_consents (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  granted boolean NOT NULL,
  version text NOT NULL CHECK (version ~ '^marketing-v[0-9]+-[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  source text NOT NULL CHECK (source IN ('signup', 'settings', 'admin_import')),
  locale text NOT NULL CHECK (locale IN ('pt-BR', 'pt-PT', 'en', 'es', 'fr')),
  email text NOT NULL,
  granted_at timestamptz NULL,
  revoked_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.marketing_consent_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NULL,
  action text NOT NULL CHECK (action IN ('grant', 'revoke')),
  version text NOT NULL,
  source text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.marketing_sync_outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NULL,
  email text NOT NULL,
  locale text NOT NULL,
  first_name text NULL,
  event text NOT NULL CHECK (event IN ('subscribe', 'unsubscribe', 'erase')),
  dedupe_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
  attempts int NOT NULL DEFAULT 0,
  last_error text NULL CHECK (last_error IS NULL OR char_length(last_error) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz NULL
);
CREATE INDEX IF NOT EXISTS marketing_sync_outbox_pending_idx ON public.marketing_sync_outbox (id) WHERE status = 'pending';
ALTER TABLE public.marketing_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_consent_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_sync_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_consents, public.marketing_consent_events, public.marketing_sync_outbox FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.marketing_consents, public.marketing_consent_events, public.marketing_sync_outbox TO service_role;

CREATE OR REPLACE FUNCTION public.marketing_locale(_raw text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN _raw IN ('pt-BR', 'pt-PT', 'en', 'es', 'fr') THEN _raw
              WHEN _raw ILIKE 'pt%' THEN 'pt-BR' WHEN _raw ILIKE 'es%' THEN 'es'
              WHEN _raw ILIKE 'fr%' THEN 'fr' ELSE 'en' END
$$;

-- every change becomes one outbox row (dedupe: user + event + version of the row)
CREATE OR REPLACE FUNCTION public.marketing_consent_enqueue()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- the contact may exist at the provider (even unsubscribed): erase it there too
    INSERT INTO public.marketing_sync_outbox (user_id, email, locale, event, dedupe_key)
    VALUES (NULL, OLD.email, OLD.locale, 'erase', 'erase:' || OLD.user_id || ':' || extract(epoch FROM now())::bigint)
    ON CONFLICT (dedupe_key) DO NOTHING;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.granted IS DISTINCT FROM OLD.granted OR NEW.locale IS DISTINCT FROM OLD.locale
     OR NEW.email IS DISTINCT FROM OLD.email THEN
    INSERT INTO public.marketing_sync_outbox (user_id, email, locale, first_name, event, dedupe_key)
    VALUES (NEW.user_id, NEW.email, NEW.locale,
            (SELECT nullif(btrim(coalesce(display_name, nickname, '')), '') FROM public.profiles WHERE id = NEW.user_id),
            CASE WHEN NEW.granted THEN 'subscribe' ELSE 'unsubscribe' END,
            'consent:' || NEW.user_id || ':' || extract(epoch FROM NEW.updated_at)::text)
    ON CONFLICT (dedupe_key) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.marketing_consent_enqueue() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS marketing_consent_enqueue ON public.marketing_consents;
CREATE TRIGGER marketing_consent_enqueue AFTER INSERT OR UPDATE OR DELETE ON public.marketing_consents
  FOR EACH ROW EXECUTE FUNCTION public.marketing_consent_enqueue();

-- the language group follows the account's language
CREATE OR REPLACE FUNCTION public.marketing_on_profile_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- an account anonymized by the deletion job (F2): erase the contact at the provider
  IF NEW.email IS DISTINCT FROM OLD.email AND NEW.email LIKE '%@deleted.invalid' THEN
    DELETE FROM public.marketing_consents WHERE user_id = NEW.id;
    RETURN NEW;
  END IF;
  IF NEW.locale IS DISTINCT FROM OLD.locale OR NEW.email IS DISTINCT FROM OLD.email THEN
    UPDATE public.marketing_consents
       SET locale = public.marketing_locale(NEW.locale), email = coalesce(NEW.email, email), updated_at = now()
     WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.marketing_on_profile_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS marketing_on_profile_change ON public.profiles;
CREATE TRIGGER marketing_on_profile_change AFTER UPDATE OF locale, email ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.marketing_on_profile_change();

-- the caller's own choice (explicit; never defaulted to true)
CREATE OR REPLACE FUNCTION public.set_my_marketing_consent(_granted boolean, _version text, _source text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _p public.profiles; _was boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF _granted IS NULL THEN RAISE EXCEPTION 'CONSENT_REQUIRED' USING ERRCODE = '22023'; END IF;
  IF _source NOT IN ('signup', 'settings') THEN RAISE EXCEPTION 'CONSENT_SOURCE' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _p FROM public.profiles WHERE id = auth.uid();
  IF NOT FOUND OR _p.email IS NULL THEN RAISE EXCEPTION 'PROFILE_NOT_FOUND' USING ERRCODE = '22023'; END IF;
  SELECT granted INTO _was FROM public.marketing_consents WHERE user_id = auth.uid();
  IF _was IS NOT DISTINCT FROM _granted THEN RETURN public.my_marketing_consent(); END IF;
  INSERT INTO public.marketing_consents (user_id, granted, version, source, locale, email, granted_at, revoked_at)
  VALUES (auth.uid(), _granted, _version, _source, public.marketing_locale(_p.locale), _p.email,
          CASE WHEN _granted THEN now() END, CASE WHEN NOT _granted THEN now() END)
  ON CONFLICT (user_id) DO UPDATE SET granted = EXCLUDED.granted, version = EXCLUDED.version,
    source = EXCLUDED.source, locale = EXCLUDED.locale, email = EXCLUDED.email,
    granted_at = CASE WHEN EXCLUDED.granted THEN now() ELSE public.marketing_consents.granted_at END,
    revoked_at = CASE WHEN EXCLUDED.granted THEN NULL ELSE now() END, updated_at = now();
  INSERT INTO public.marketing_consent_events (user_id, action, version, source)
  VALUES (auth.uid(), CASE WHEN _granted THEN 'grant' ELSE 'revoke' END, _version, _source);
  RETURN public.my_marketing_consent();
END $$;
REVOKE ALL ON FUNCTION public.set_my_marketing_consent(boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_my_marketing_consent(boolean, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.my_marketing_consent()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT jsonb_build_object('granted', granted, 'version', version, 'grantedAt', granted_at,
                   'revokedAt', revoked_at) FROM public.marketing_consents WHERE user_id = auth.uid()),
                  jsonb_build_object('granted', false, 'version', NULL, 'grantedAt', NULL, 'revokedAt', NULL))
$$;
REVOKE ALL ON FUNCTION public.my_marketing_consent() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_marketing_consent() TO authenticated;

-- admin master: counts only (no e-mails)
CREATE OR REPLACE FUNCTION public.admin_marketing_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'byLocale', coalesce((SELECT jsonb_object_agg(locale, n) FROM (SELECT locale, count(*) n FROM public.marketing_consents
                 WHERE granted GROUP BY locale) x), '{}'::jsonb),
    'granted', (SELECT count(*) FROM public.marketing_consents WHERE granted),
    'revoked', (SELECT count(*) FROM public.marketing_consents WHERE NOT granted),
    'pending', (SELECT count(*) FROM public.marketing_sync_outbox WHERE status = 'pending'),
    'failed', (SELECT count(*) FROM public.marketing_sync_outbox WHERE status = 'failed'),
    'done', (SELECT count(*) FROM public.marketing_sync_outbox WHERE status = 'done'),
    'lastSyncAt', (SELECT max(processed_at) FROM public.marketing_sync_outbox WHERE status = 'done'));
END $$;
REVOKE ALL ON FUNCTION public.admin_marketing_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_marketing_overview() TO authenticated, service_role;

-- worker claim / result (service)
CREATE OR REPLACE FUNCTION public.marketing_sync_claim(_limit int)
RETURNS SETOF public.marketing_sync_outbox LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.marketing_sync_outbox o SET attempts = attempts + 1
   WHERE o.id IN (SELECT id FROM public.marketing_sync_outbox WHERE status = 'pending'
                   ORDER BY id LIMIT greatest(1, least(_limit, 200)) FOR UPDATE SKIP LOCKED)
  RETURNING o.*;
$$;
REVOKE ALL ON FUNCTION public.marketing_sync_claim(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.marketing_sync_claim(int) TO service_role;

CREATE OR REPLACE FUNCTION public.marketing_sync_result(_id bigint, _ok boolean, _error text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.marketing_sync_outbox
     SET status = CASE WHEN _ok THEN 'done' WHEN attempts >= 6 THEN 'failed' ELSE 'pending' END,
         processed_at = CASE WHEN _ok THEN now() ELSE processed_at END,
         last_error = CASE WHEN _ok THEN NULL ELSE left(_error, 200) END
   WHERE id = _id;
$$;
REVOKE ALL ON FUNCTION public.marketing_sync_result(bigint, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.marketing_sync_result(bigint, boolean, text) TO service_role;

-- done rows are kept 90 days (they hold the e-mail of the change)
CREATE OR REPLACE FUNCTION public.marketing_sync_retention()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n int;
BEGIN
  DELETE FROM public.marketing_sync_outbox WHERE status = 'done' AND processed_at < now() - interval '90 days';
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;
REVOKE ALL ON FUNCTION public.marketing_sync_retention() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.marketing_sync_retention() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'marketing-sync';
    PERFORM cron.schedule('marketing-sync', '*/10 * * * *', $job$
      select net.http_post(
        url := 'https://gamepro.network/api/public/marketing-sync-cron',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization',
                   'Bearer ' || (select token from private.pipeline_scheduler_secret where id = true)),
        body := '{}'::jsonb, timeout_milliseconds := 30000) as request_id;
    $job$);
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'marketing-sync-retention';
    PERFORM cron.schedule('marketing-sync-retention', '53 4 * * *', 'SELECT public.marketing_sync_retention()');
  END IF;
END $$;

-- consent given on the sign-up form (unchecked by default) travels in the auth metadata and is
-- recorded when the profile is created; anything but an explicit true is "no".
CREATE OR REPLACE FUNCTION public.marketing_consent_from_signup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _meta jsonb; _version text;
BEGIN
  SELECT raw_user_meta_data INTO _meta FROM auth.users WHERE id = NEW.id;
  _version := _meta->>'marketing_consent_version';
  IF (_meta->>'marketing_opt_in') = 'true' AND NEW.email IS NOT NULL
     AND _version ~ '^marketing-v[0-9]+-[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    INSERT INTO public.marketing_consents (user_id, granted, version, source, locale, email, granted_at)
    VALUES (NEW.id, true, _version, 'signup', public.marketing_locale(NEW.locale), NEW.email, now())
    ON CONFLICT (user_id) DO NOTHING;
    INSERT INTO public.marketing_consent_events (user_id, action, version, source)
    VALUES (NEW.id, 'grant', _version, 'signup');
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW; -- consent capture must never block account creation
END $$;
REVOKE ALL ON FUNCTION public.marketing_consent_from_signup() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS marketing_consent_from_signup ON public.profiles;
CREATE TRIGGER marketing_consent_from_signup AFTER INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.marketing_consent_from_signup();
