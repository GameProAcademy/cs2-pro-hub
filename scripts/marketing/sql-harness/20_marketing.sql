-- Missão 3 (F4): marketing consent + outbox on the replica (00_replica.sql + profile locale
-- column + migration 20261209120000_marketing_consent, then this file).
\set ON_ERROR_STOP on
CREATE SCHEMA IF NOT EXISTS t;
CREATE OR REPLACE FUNCTION t.ok(_c boolean, _l text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF NOT coalesce(_c,false) THEN RAISE EXCEPTION 'FAILED: %', _l; END IF; END $$;
CREATE OR REPLACE FUNCTION t.err(_sql text, _msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN BEGIN EXECUTE _sql; EXCEPTION WHEN OTHERS THEN IF position(_msg in SQLERRM)=0 THEN RAISE EXCEPTION 'expected % got %', _msg, SQLERRM; END IF; RETURN; END;
RAISE EXCEPTION 'expected error %', _msg; END $$;
CREATE OR REPLACE FUNCTION t.act(_u text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.uid', _u, false) $$;
GRANT USAGE ON SCHEMA t TO authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO authenticated;
\set adm '00000000-0000-0000-0000-0000000000aa'
\set u1 '00000000-0000-0000-0000-000000000001'
\set u2 '00000000-0000-0000-0000-000000000002'
INSERT INTO auth.users (id,email) VALUES (:'adm','ia@gamepro.academy'),(:'u1','one@example.com'),(:'u2','two@example.com');
INSERT INTO public.profiles (id,email,nickname,display_name,role,locale) VALUES
 (:'adm','ia@gamepro.academy','ia',NULL,'admin_master','pt-BR'),(:'u1','one@example.com','one','Ana','player','fr'),(:'u2','two@example.com','two',NULL,'player','en-US');
INSERT INTO public.user_roles VALUES (:'adm','admin_master');
SET ROLE authenticated; SELECT t.act(:'u1');
SELECT t.ok((public.my_marketing_consent()->>'granted')::boolean = false, 'default is NOT consented');
SELECT t.err($$SELECT public.set_my_marketing_consent(NULL, 'marketing-v1-2026-12-09', 'settings')$$, 'CONSENT_REQUIRED');
SELECT t.err($$SELECT public.set_my_marketing_consent(true, 'v1', 'settings')$$, 'check');
SELECT t.err($$SELECT * FROM public.marketing_consents$$, 'permission denied');
SELECT public.set_my_marketing_consent(true, 'marketing-v1-2026-12-09', 'signup');
SELECT public.set_my_marketing_consent(true, 'marketing-v1-2026-12-09', 'settings');
RESET ROLE;
SELECT t.ok((SELECT count(*) FROM public.marketing_sync_outbox WHERE event='subscribe' AND locale='fr' AND first_name='Ana')=1, 'one subscribe, fr group, name');
SELECT t.ok((SELECT count(*) FROM public.marketing_consent_events WHERE user_id=:'u1')=1, 'one event (no-op not recorded)');
UPDATE public.profiles SET locale='es' WHERE id=:'u1';
SELECT t.ok((SELECT count(*) FROM public.marketing_sync_outbox WHERE user_id=:'u1' AND locale='es' AND event='subscribe')=1, 'locale change re-syncs');
SET ROLE authenticated; SELECT t.act(:'u1');
SELECT public.set_my_marketing_consent(false, 'marketing-v1-2026-12-09', 'settings');
SELECT t.ok((public.my_marketing_consent()->>'revokedAt') IS NOT NULL, 'revoked');
SELECT t.act(:'u2');
SELECT public.set_my_marketing_consent(true, 'marketing-v1-2026-12-09', 'settings');
SELECT t.err($$SELECT public.admin_marketing_overview()$$, 'ADMIN_FORBIDDEN');
SELECT t.err($$SELECT public.marketing_sync_claim(10)$$, 'permission denied');
SELECT t.act(:'adm');
SELECT t.ok((public.admin_marketing_overview()->'byLocale'->>'en')::int = 1, 'en-US mapped to en group');
RESET ROLE;
SELECT t.ok((SELECT count(*) FROM public.marketing_sync_outbox WHERE user_id=:'u1' AND event='unsubscribe')=1, 'unsubscribe queued');
SELECT count(*) AS claimed FROM public.marketing_sync_claim(100) \gset
SELECT t.ok(:claimed = 4, 'claimed all pending');
SELECT public.marketing_sync_result(id, true, NULL) FROM public.marketing_sync_outbox WHERE user_id=:'u1';
SELECT public.marketing_sync_result(id, false, 'HTTP_500') FROM public.marketing_sync_outbox WHERE user_id=:'u2';
SELECT t.ok((SELECT status FROM public.marketing_sync_outbox WHERE user_id=:'u2')='pending', 'retry later');
DELETE FROM auth.users WHERE id=:'u2';
SELECT t.ok((SELECT count(*) FROM public.marketing_sync_outbox WHERE event='erase' AND email='two@example.com')=1, 'erase queued after deletion');
-- sign-up consent: explicit true + valid version only
INSERT INTO auth.users (id,email) VALUES ('00000000-0000-0000-0000-000000000005','five@example.com'),('00000000-0000-0000-0000-000000000006','six@example.com');
UPDATE auth.users SET raw_user_meta_data = '{"marketing_opt_in":"true","marketing_consent_version":"marketing-v1-2026-12-09"}' WHERE id='00000000-0000-0000-0000-000000000005';
UPDATE auth.users SET raw_user_meta_data = '{"marketing_opt_in":"yes"}' WHERE id='00000000-0000-0000-0000-000000000006';
INSERT INTO public.profiles (id,email,locale) VALUES ('00000000-0000-0000-0000-000000000005','five@example.com','pt-PT'),('00000000-0000-0000-0000-000000000006','six@example.com','pt-BR');
SELECT t.ok((SELECT granted AND source='signup' AND locale='pt-PT' FROM public.marketing_consents WHERE user_id='00000000-0000-0000-0000-000000000005'), 'signup opt-in recorded');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.marketing_consents WHERE user_id='00000000-0000-0000-0000-000000000006'), 'anything but explicit true is no');
-- anonymized account (F2 deletion, anonymize mode) -> erase with the real e-mail
UPDATE public.profiles SET email='deleted-abc@deleted.invalid' WHERE id='00000000-0000-0000-0000-000000000005';
SELECT t.ok((SELECT count(*) FROM public.marketing_sync_outbox WHERE event='erase' AND email='five@example.com')=1, 'anonymized account erased at provider');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.marketing_sync_outbox WHERE email LIKE '%deleted.invalid'), 'placeholder never synced');
SELECT 'MARKETING SCENARIOS PASSED' AS result;
