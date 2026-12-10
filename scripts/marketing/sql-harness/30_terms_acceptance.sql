-- Terms of Use acceptance (2026-12-10). Run on the marketing replica after
-- 20261210100000_terms_acceptance.sql. Checks: recorded with version and time when accepted on
-- the form, nothing for users without the flag, idempotent, own-row read only, separate from
-- marketing consent.
\set ON_ERROR_STOP on
DO $$ BEGIN
  INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
    ('00000000-0000-0000-0000-0000000000d1', 'terms1@example.com',
     '{"terms_accepted":"true","terms_version":"terms-2026-12-10","terms_default_checked":"true"}'),
    ('00000000-0000-0000-0000-0000000000d2', 'terms2@example.com', '{}'),
    ('00000000-0000-0000-0000-0000000000d3', 'terms3@example.com',
     '{"terms_accepted":"true","terms_version":"bad-version","marketing_opt_in":"true","marketing_consent_version":"marketing-v2-2026-12-10"}');
  INSERT INTO public.profiles (id, email, locale) VALUES
    ('00000000-0000-0000-0000-0000000000d1', 'terms1@example.com', 'pt-BR'),
    ('00000000-0000-0000-0000-0000000000d2', 'terms2@example.com', 'en'),
    ('00000000-0000-0000-0000-0000000000d3', 'terms3@example.com', 'fr');
END $$;
SELECT CASE WHEN count(*) = 1 THEN 'ok' ELSE 'FAIL recorded once' END FROM public.terms_acceptances
 WHERE user_id = '00000000-0000-0000-0000-0000000000d1' AND terms_version = 'terms-2026-12-10'
   AND source = 'signup' AND default_checked AND accepted_at > now() - interval '1 minute';
SELECT CASE WHEN count(*) = 0 THEN 'ok' ELSE 'FAIL no flag, no row' END FROM public.terms_acceptances
 WHERE user_id IN ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d3');
-- marketing consent of d3 is recorded independently of its (invalid) terms data
SELECT CASE WHEN count(*) = 1 THEN 'ok' ELSE 'FAIL marketing independent' END FROM public.marketing_consents
 WHERE user_id = '00000000-0000-0000-0000-0000000000d3' AND granted AND version = 'marketing-v2-2026-12-10';
SET ROLE authenticated;
SELECT set_config('request.uid', '00000000-0000-0000-0000-0000000000d1', false);
SELECT CASE WHEN jsonb_array_length(public.my_terms_acceptance()) = 1
             AND public.my_terms_acceptance()->0->>'version' = 'terms-2026-12-10'
       THEN 'ok' ELSE 'FAIL own read' END;
SELECT set_config('request.uid', '00000000-0000-0000-0000-0000000000d2', false);
SELECT CASE WHEN (SELECT count(*) FROM public.terms_acceptances) = 0 THEN 'ok' ELSE 'FAIL RLS' END;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN PERFORM public.my_terms_acceptance(); RAISE EXCEPTION 'FAIL anon'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;
SELECT 'TERMS ACCEPTANCE SCENARIOS PASSED' AS result;
