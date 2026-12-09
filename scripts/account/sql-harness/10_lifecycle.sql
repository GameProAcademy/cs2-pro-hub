-- Missão 3 (F2): lifecycle, bans, IP, inactivity, reactivation and deletion on the replica.
\set ON_ERROR_STOP on
CREATE SCHEMA t;
CREATE FUNCTION t.ok(_c boolean, _l text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF NOT coalesce(_c,false) THEN RAISE EXCEPTION 'FAILED: %', _l; END IF; END $$;
CREATE FUNCTION t.err(_sql text, _msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN BEGIN EXECUTE _sql; EXCEPTION WHEN OTHERS THEN IF position(_msg in SQLERRM)=0 THEN RAISE EXCEPTION 'expected % got %', _msg, SQLERRM; END IF; RETURN; END;
RAISE EXCEPTION 'expected error %', _msg; END $$;
CREATE FUNCTION t.act(_u text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.uid', _u, false) $$;
GRANT USAGE ON SCHEMA t TO authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO authenticated;
\set adm '00000000-0000-0000-0000-0000000000aa'
\set u1 '00000000-0000-0000-0000-000000000001'
\set u2 '00000000-0000-0000-0000-000000000002'
\set u3 '00000000-0000-0000-0000-000000000003'
\set u4 '00000000-0000-0000-0000-000000000004'
\set p1 '10000000-0000-0000-0000-000000000001'
\set p3 '10000000-0000-0000-0000-000000000003'
\set p4 '10000000-0000-0000-0000-000000000004'
INSERT INTO auth.users VALUES (:'adm','ia@gamepro.academy'),(:'u1','one@example.com'),(:'u2','two@example.com'),(:'u3','three@example.com'),(:'u4','four@example.com');
INSERT INTO public.profiles (id,email,nickname,role,created_at,last_login_at) VALUES
 (:'adm','ia@gamepro.academy','ia','admin_master', now()-interval '200 days', now()),
 (:'u1','one@example.com','one','player', now()-interval '90 days', now()-interval '40 days'),
 (:'u2','two@example.com','two','player', now()-interval '90 days', now()-interval '25 days'),
 (:'u3','three@example.com','three','player', now()-interval '90 days', now()-interval '1 day'),
 (:'u4','four@example.com','four','player', now()-interval '90 days', now()-interval '1 day');
INSERT INTO public.user_roles VALUES (:'adm','admin_master');
INSERT INTO public.player_profiles (id,user_id,nickname) VALUES (:'p1',:'u1','one'),(:'p3',:'u3','three'),(:'p4',:'u4','four');

-- ===== IP and bans =====
SELECT public.account_network_touch(:'u1', '203.0.113.9');
SELECT public.account_network_touch(:'u1', '198.51.100.7');
SELECT public.account_network_touch(:'u1', 'not-an-ip');
SELECT t.ok((SELECT host(created_ip)='203.0.113.9' AND host(last_ip)='198.51.100.7' FROM public.account_network WHERE user_id=:'u1'), 'creation IP kept, last updated, junk ignored');
SET ROLE authenticated; SELECT t.act(:'u3');
SELECT t.err($$SELECT * FROM public.account_network$$, 'permission denied');
SELECT t.err(format($$SELECT public.admin_account_network(%L)$$, :'u1'), 'ADMIN_FORBIDDEN');
SELECT t.err($$SELECT public.account_ban_check('a','b')$$, 'permission denied');
SELECT t.act(:'adm');
SELECT t.ok(public.admin_account_network(:'u1')->>'lastIp' = '198.51.100.7', 'admin reads IP');
SELECT t.err(format($$SELECT public.admin_ban_account(%L,'email','x',0)$$, :'adm'), 'ADMIN_SELF_OR_ADMIN');
SELECT t.err(format($$SELECT public.admin_ban_account(%L,'combined','fraude',0)$$, :'u4'), 'ADMIN_NO_IP');
SELECT public.admin_ban_account(:'u4', 'email', 'fraude em torneio', 0) AS ban4 \gset
RESET ROLE;
SELECT t.ok((SELECT count(*) FROM public.admin_audit_logs WHERE action='account_network_viewed')=1, 'IP view audited');
SELECT t.ok((SELECT status::text FROM public.profiles WHERE id=:'u4')='inactive', 'banned account deactivated');
SELECT t.ok((SELECT deactivation_reason FROM public.account_lifecycle WHERE user_id=:'u4')='ban', 'reason ban');
SET ROLE authenticated; SELECT t.act(:'u3'); SELECT t.err(format($$SELECT public.admin_ban_account(%L,'ip','x x x',0)$$, :'u2'), 'ADMIN_FORBIDDEN'); RESET ROLE;
-- combined: e-mail alone does not match, e-mail + IP does (no IP recorded for u4 -> combined needs IP)
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.account_bans WHERE kind='combined' AND ip_hash IS NULL), 'combined has both hashes');
INSERT INTO public.account_network (user_id, last_ip) VALUES (:'u4', '192.0.2.4') ON CONFLICT (user_id) DO UPDATE SET last_ip = EXCLUDED.last_ip;
SET ROLE authenticated; SELECT t.act(:'adm');
SELECT t.act(:'adm'); SELECT public.admin_revoke_ban(:'ban4', 'trocar por combinado');
SELECT public.admin_ban_account(:'u4', 'combined', 'fraude em torneio', 0) AS ban4b \gset
SELECT public.admin_ban_account(:'u4', 'ip', 'abuso de cadastro', 90) AS ban4ip \gset
RESET ROLE;
SELECT t.ok(public.account_ban_check('FOUR@Example.com ', '192.0.2.4'), 'combined matches (normalized e-mail)');
SELECT t.ok(public.account_ban_check('other@example.com', '192.0.2.4'), 'ip ban matches any e-mail');
SELECT t.ok((SELECT expires_at <= created_at + interval '30 days' FROM public.account_bans WHERE id=:'ban4ip'), 'IP ban capped at 30 days');
SET ROLE authenticated; SELECT t.act(:'adm'); SELECT public.admin_revoke_ban(:'ban4ip', 'falso positivo'); RESET ROLE;
SELECT t.ok(NOT public.account_ban_check('other@example.com', '192.0.2.4'), 'revoked ip ban no longer matches');
SELECT t.ok(NOT public.account_ban_check('four@example.com', '192.0.2.99'), 'combined needs both');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.account_bans WHERE email_hash ~ '@' OR ip_hash ~ '\.'), 'only hashes stored');
SELECT t.err($$INSERT INTO public.account_bans (kind, ip_hash, reason) VALUES ('ip', repeat('a',64), 'sem prazo')$$, 'check');

-- ===== inactivity =====
SELECT t.ok(EXISTS (SELECT 1 FROM public.account_inactivity_candidates('warn') c WHERE c.user_id=:'u1'), 'u1 warned at 40 days');
SELECT t.ok(EXISTS (SELECT 1 FROM public.account_inactivity_candidates('warn') c WHERE c.user_id=:'u2'), 'u2 warned at 25 days');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.account_inactivity_candidates('warn') c WHERE c.user_id IN (:'adm',:'u3')), 'admin and recent excluded');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.account_inactivity_candidates('deactivate') c WHERE c.user_id=:'u1'), 'never deactivated without a warning');
SELECT public.account_mark_warned(:'u1');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.account_inactivity_candidates('warn') c WHERE c.user_id=:'u1'), 'warned once');
SELECT t.ok(NOT public.account_deactivate_inactive(:'u1'), 'not before 6 days after the warning');
UPDATE public.account_lifecycle SET inactivity_warned_at = now() - interval '7 days' WHERE user_id=:'u1';
SELECT t.ok(public.account_deactivate_inactive(:'u1'), 'deactivated');
SELECT t.ok((SELECT deactivation_reason FROM public.account_lifecycle WHERE user_id=:'u1')='inactivity', 'reason inactivity');

-- ===== reactivation (restricted: only with a valid processed demo after deactivation) =====
SET ROLE authenticated; SELECT t.act(:'u1');
SELECT t.ok((public.my_reactivation_state()->>'eligible')::boolean, 'eligible');
SELECT t.ok(NOT public.reactivate_my_account(), 'no demo yet');
RESET ROLE;
INSERT INTO public.uploads (id,user_id,storage_path) VALUES ('20000000-0000-0000-0000-000000000009',:'u1','u1/old.dem');
INSERT INTO public.demo_jobs (user_id,upload_id,status,match_id,attachment_state,created_at) VALUES
 (:'u1','20000000-0000-0000-0000-000000000009','failed',NULL,NULL, now()),
 (:'u1','20000000-0000-0000-0000-000000000009','processed',gen_random_uuid(),'attached', now() - interval '60 days');
SET ROLE authenticated; SELECT t.act(:'u1');
SELECT t.ok(NOT public.reactivate_my_account(), 'failed demo or old demo do not reactivate');
RESET ROLE;
INSERT INTO public.demo_jobs (user_id,upload_id,status,match_id,attachment_state) VALUES (:'u1','20000000-0000-0000-0000-000000000009','processed',gen_random_uuid(),'attached');
SET ROLE authenticated; SELECT t.act(:'u1');
SELECT t.ok(public.reactivate_my_account(), 'reactivated by a valid demo');
SELECT t.act(:'u4');
SELECT t.ok(NOT coalesce((public.my_reactivation_state()->>'eligible')::boolean, false), 'banned account has no self-reactivation');
SELECT t.ok(NOT public.reactivate_my_account(), 'banned cannot reactivate');
RESET ROLE;
SELECT t.ok((SELECT status::text FROM public.profiles WHERE id=:'u1')='active', 'u1 active again');
DELETE FROM public.demo_jobs WHERE user_id=:'u1'; DELETE FROM public.uploads WHERE user_id=:'u1';

-- ===== deletion =====
-- u1: match A only his; match B shared with u3 (u3 metrics via G3); evidence mutable only
INSERT INTO public.uploads (id,user_id,storage_path) VALUES ('20000000-0000-0000-0000-000000000001',:'u1','u1/a.dem'),('20000000-0000-0000-0000-000000000002',:'u1','u1/b.dem');
INSERT INTO public.demo_jobs (id,user_id,upload_id,player_id) VALUES
 ('30000000-0000-0000-0000-000000000001',:'u1','20000000-0000-0000-0000-000000000001',:'p1'),
 ('30000000-0000-0000-0000-000000000002',:'u1','20000000-0000-0000-0000-000000000002',:'p1');
UPDATE public.demo_jobs SET supersedes_job_id='30000000-0000-0000-0000-000000000001' WHERE id='30000000-0000-0000-0000-000000000002';
UPDATE public.demo_jobs SET superseded_by_job_id='30000000-0000-0000-0000-000000000002' WHERE id='30000000-0000-0000-0000-000000000001';
UPDATE public.uploads SET supersedes_job_id='30000000-0000-0000-0000-000000000001' WHERE id='20000000-0000-0000-0000-000000000002';
INSERT INTO public.matches (id,player_id,upload_id) VALUES ('40000000-0000-0000-0000-00000000000a',:'p1','20000000-0000-0000-0000-000000000001'),('40000000-0000-0000-0000-00000000000b',:'p1','20000000-0000-0000-0000-000000000002');
INSERT INTO public.match_participants VALUES ('40000000-0000-0000-0000-00000000000a',:'p1','one'),('40000000-0000-0000-0000-00000000000b',:'p1','one'),('40000000-0000-0000-0000-00000000000b',:'p3','three');
INSERT INTO public.match_metrics VALUES ('40000000-0000-0000-0000-00000000000a',:'p1',10),('40000000-0000-0000-0000-00000000000b',:'p1',11),('40000000-0000-0000-0000-00000000000b',:'p3',22);
INSERT INTO public.coach_conversations (player_id) VALUES (:'p1');
INSERT INTO public.player_identities VALUES (:'p1','76561198000000001');
INSERT INTO public.raw_evidence_artifacts (upload_id, job_id) VALUES ('20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001');
-- requests
SET ROLE authenticated; SELECT t.act(:'adm');
SELECT t.ok(public.admin_account_deletion_impact(:'u1')->'blockers' ? 'NOT_INACTIVE', 'active cannot be deleted');
SELECT t.err(format($$SELECT public.admin_request_account_deletion(%L,'one@example.com','teste')$$, :'u1'), 'NOT_INACTIVE');
SELECT t.err(format($$SELECT public.admin_request_account_deletion(%L,'ia@gamepro.academy','teste')$$, :'adm'), 'ADMIN_SELF_DELETE');
RESET ROLE;
SELECT set_config('cs2.deactivation_reason', 'admin', false);
UPDATE public.profiles SET status='inactive' WHERE id=:'u1';
SET ROLE authenticated; SELECT t.act(:'adm');
SELECT t.err(format($$SELECT public.admin_request_account_deletion(%L,'wrong@example.com','teste')$$, :'u1'), 'ADMIN_CONFIRMATION_MISMATCH');
SELECT t.ok(public.admin_account_deletion_impact(:'u1')->>'mode' = 'erase', 'mutable evidence only: erase');
SELECT t.ok((public.admin_account_deletion_impact(:'u1')->>'sharedMatchesPreserved')::int = 1, 'one shared match');
SELECT public.admin_request_account_deletion(:'u1', ' ONE@example.com ', 'pedido do titular') AS job \gset
SELECT t.ok(public.admin_request_account_deletion(:'u1', 'one@example.com', 'pedido do titular') = :'job', 'idempotent request');
SELECT t.act(:'u3');
SELECT t.err(format($$SELECT public.admin_request_account_deletion(%L,'one@example.com','x x')$$, :'u1'), 'ADMIN_FORBIDDEN');
RESET ROLE;
SELECT public.account_deletion_prepare(:'job') AS prep \gset
SELECT t.ok((:'prep'::jsonb->'uploads') @> '["u1/a.dem","u1/b.dem"]'::jsonb, 'storage paths returned');
-- the server then deletes the auth user (cascade)
DELETE FROM auth.users WHERE id = :'u1';
SELECT public.account_deletion_finish(:'job', true, NULL);
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=:'u1'), 'account gone');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.matches WHERE id='40000000-0000-0000-0000-00000000000a'), 'private match gone');
SELECT t.ok(EXISTS (SELECT 1 FROM public.matches WHERE id='40000000-0000-0000-0000-00000000000b' AND player_id IS NULL), 'shared match preserved, owner anonymized');
SELECT t.ok((SELECT kills FROM public.match_metrics WHERE player_id=:'p3')=22, 'other player metrics intact');
SELECT t.ok((SELECT count(*) FROM public.match_participants WHERE match_id='40000000-0000-0000-0000-00000000000b' AND internal_player_id IS NULL)=1, 'deleted participant unlinked');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.player_identities WHERE external_id='76561198000000001'), 'identity gone');
SELECT t.ok((SELECT count(*) FROM public.deleted_accounts WHERE job_id=:'job' AND mode='erase')=1, 'deleted record');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM public.deleted_accounts WHERE summary::text ~ '@|one'), 'record minimized');
SELECT public.account_deletion_finish(:'job', true, NULL);
SELECT t.ok((SELECT count(*) FROM public.deleted_accounts)=1, 'finish idempotent');

-- u2 with immutable evidence -> anonymize
INSERT INTO public.uploads (id,user_id,storage_path) VALUES ('20000000-0000-0000-0000-000000000005',:'u2','u2/x.dem');
INSERT INTO public.player_profiles (id,user_id,nickname,public_profile) VALUES ('10000000-0000-0000-0000-000000000002',:'u2','two',true);
INSERT INTO public.demo_jobs (id,user_id,upload_id) VALUES ('30000000-0000-0000-0000-000000000005',:'u2','20000000-0000-0000-0000-000000000005');
INSERT INTO public.raw_admission_decisions (job_id) VALUES ('30000000-0000-0000-0000-000000000005');
UPDATE public.profiles SET status='inactive' WHERE id=:'u2';
SET ROLE authenticated; SELECT t.act(:'adm');
SELECT t.ok(public.admin_account_deletion_impact(:'u2')->>'mode' = 'anonymize', 'immutable ledger: anonymize');
SELECT public.admin_request_account_deletion(:'u2', 'two@example.com', 'pedido do titular') AS job2 \gset
RESET ROLE;
SELECT public.account_deletion_prepare(:'job2');
SELECT t.ok((SELECT nickname IS NULL AND NOT public_profile FROM public.player_profiles WHERE user_id=:'u2'), 'anonymized player');
SELECT t.ok((SELECT nickname IS NULL FROM public.profiles WHERE id=:'u2'), 'anonymized profile');
SELECT t.ok(EXISTS (SELECT 1 FROM public.raw_admission_decisions WHERE job_id='30000000-0000-0000-0000-000000000005'), 'immutable ledger untouched');
SELECT public.account_deletion_finish(:'job2', true, NULL);
SELECT t.ok((SELECT mode FROM public.deleted_accounts WHERE job_id=:'job2')='anonymize', 'recorded as anonymized');
-- failure path: retries up to 5 then failed
UPDATE public.profiles SET status='inactive' WHERE id=:'u3';
SET ROLE authenticated; SELECT t.act(:'adm');
SELECT public.admin_request_account_deletion(:'u3', 'three@example.com', 'teste falha') AS job3 \gset
RESET ROLE;
SELECT public.account_deletion_prepare(:'job3');
SELECT public.account_deletion_finish(:'job3', false, 'STORAGE_FAILED');
SELECT t.ok((SELECT state FROM public.account_deletion_jobs WHERE id=:'job3')='pending', 'retry later');
SET ROLE authenticated; SELECT t.act(:'adm');
SELECT t.ok(jsonb_array_length(public.admin_list_deleted_accounts()->'deleted') = 2, 'deleted list');
RESET ROLE;
SELECT t.ok((SELECT count(*) FROM public.account_lifecycle_events WHERE action IN ('deactivated_inactivity','reactivated_by_demo','account_deleted')) >= 4, 'system events recorded');
SELECT 'ACCOUNT LIFECYCLE SCENARIOS PASSED' AS result;
