-- Missão 3.0: demo processing guard + billing notice + sign-out on cancellation (CS2 INSIGHTS).
-- Runs inside one transaction and always ends in an exception, so nothing persists; the exception message
-- carries the results ("RESULTS: name=true, ..."). Every result must be true.
begin;
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
 ('66666666-6666-6666-6666-666666666661','00000000-0000-0000-0000-000000000000','authenticated','authenticated','dg-none@demo-guard.test', now()),
 ('66666666-6666-6666-6666-666666666662','00000000-0000-0000-0000-000000000000','authenticated','authenticated','dg-paid@demo-guard.test', now()),
 ('66666666-6666-6666-6666-666666666663','00000000-0000-0000-0000-000000000000','authenticated','authenticated','dg-grace@demo-guard.test', now()),
 ('66666666-6666-6666-6666-666666666664','00000000-0000-0000-0000-000000000000','authenticated','authenticated','dg-cancel@demo-guard.test', now());
insert into public.identity_links (user_id, issuer, subject) values
 ('66666666-6666-6666-6666-666666666662','https://id.gamepro.gg','sub-dg-paid'),
 ('66666666-6666-6666-6666-666666666663','https://id.gamepro.gg','sub-dg-grace'),
 ('66666666-6666-6666-6666-666666666664','https://id.gamepro.gg','sub-dg-cancel');
insert into auth.sessions (id, user_id) values
 (gen_random_uuid(), '66666666-6666-6666-6666-666666666663'),
 (gen_random_uuid(), '66666666-6666-6666-6666-666666666664');
create temp table results (test text, pass boolean) on commit drop;
create temp table r1 (v jsonb) on commit drop;
create function pg_temp.blocked(_sql text) returns boolean language plpgsql as $f$
begin execute _sql; return false;
exception when insufficient_privilege then return sqlerrm = 'PASS_REQUIRED'; end $f$;

select public.gamepro_entitlements_event('sub-dg-paid', '{"version":"10","entitlements":[{"app":"cs2pro","entitlement":"all_access","status":"active"}]}');
select public.gamepro_entitlements_event('sub-dg-grace', '{"version":"10","entitlements":[{"app":"cs2pro","entitlement":"all_access","status":"active"}]}');
select public.gamepro_entitlements_event('sub-dg-grace', '{"version":"11","entitlements":[{"app":"cs2pro","entitlement":"all_access","status":"grace"}],"billing":{"kind":"payment_declined","grace_until":"2027-01-01T00:00:00Z"}}');
insert into results select 'notice_stored',
  (select billing->>'kind' from public.gamepro_entitlements where user_id='66666666-6666-6666-6666-666666666663') = 'payment_declined';

-- open mode: today's behaviour for everybody.
update public.gamepro_access_settings set value = 'open' where key = 'insights_mode';
insert into results select 'open_no_pass_reserves', not pg_temp.blocked(
  $q$select public.reserve_demo_upload('66666666-6666-6666-6666-666666666661', gen_random_uuid(), 'a.dem', 1000, repeat('a', 64))$q$);

-- gamepro mode.
update public.gamepro_access_settings set value = 'gamepro' where key = 'insights_mode';
insert into results select 'gamepro_no_pass_reserve_blocked', pg_temp.blocked(
  $q$select public.reserve_demo_upload('66666666-6666-6666-6666-666666666661', gen_random_uuid(), 'b.dem', 1000, repeat('b', 64))$q$);
insert into results select 'gamepro_no_pass_enqueue_blocked', pg_temp.blocked(
  $q$select public.enqueue_demo_job((select id from public.uploads where user_id='66666666-6666-6666-6666-666666666661' limit 1), '66666666-6666-6666-6666-666666666661')$q$);
insert into results select 'gamepro_no_pass_retry_blocked', pg_temp.blocked(
  $q$select public.retry_demo_job(gen_random_uuid(), '66666666-6666-6666-6666-666666666661')$q$);
insert into results select 'gamepro_paid_reserves', not pg_temp.blocked(
  $q$select public.reserve_demo_upload('66666666-6666-6666-6666-666666666662', gen_random_uuid(), 'c.dem', 1000, repeat('c', 64))$q$);
insert into results select 'gamepro_paid_enqueues',
  (public.enqueue_demo_job((select id from public.uploads where user_id='66666666-6666-6666-6666-666666666662' limit 1),
                           '66666666-6666-6666-6666-666666666662')->>'queued')::boolean;
insert into results select 'gamepro_grace_blocked', pg_temp.blocked(
  $q$select public.reserve_demo_upload('66666666-6666-6666-6666-666666666663', gen_random_uuid(), 'd.dem', 1000, repeat('d', 64))$q$);
insert into results select 'admin_master_allowed',
  public.insights_upload_ok_for((select user_id from public.user_roles where role = 'admin_master' limit 1));
-- Transition: a job queued before the block stays queued for the (unchanged) worker.
update public.gamepro_entitlements set entitlements = '[]'::jsonb where user_id = '66666666-6666-6666-6666-666666666662';
insert into results select 'queued_job_kept',
  (select status from public.demo_jobs where user_id='66666666-6666-6666-6666-666666666662' limit 1) = 'pending';
insert into results select 'paid_lost_now_blocked', pg_temp.blocked(
  $q$select public.reserve_demo_upload('66666666-6666-6666-6666-666666666662', gen_random_uuid(), 'e.dem', 1000, repeat('e', 64))$q$);

-- No way around the guard: the original bodies are closed to every API role.
insert into results select 'unguarded_closed',
  not has_function_privilege('service_role', 'public.reserve_demo_upload_unguarded(uuid,uuid,text,bigint,text)', 'execute')
  and not has_function_privilege('authenticated', 'public.enqueue_demo_job_unguarded(uuid,uuid)', 'execute')
  and not has_function_privilege('anon', 'public.retry_demo_job_unguarded(uuid,uuid,boolean,text)', 'execute')
  and not has_function_privilege('authenticated', 'public.reserve_demo_upload(uuid,uuid,text,bigint,text)', 'execute')
  and has_function_privilege('service_role', 'public.reserve_demo_upload(uuid,uuid,text,bigint,text)', 'execute');

-- Payment problem keeps the session; effective cancellation signs out (gamepro mode).
insert into results select 'payment_problem_keeps_session',
  (select count(*) from auth.sessions where user_id='66666666-6666-6666-6666-666666666663') = 1;
select public.gamepro_entitlements_event('sub-dg-cancel', '{"version":"10","entitlements":[{"app":"cs2pro","entitlement":"all_access","status":"active"}]}');
insert into r1 select public.gamepro_entitlements_event('sub-dg-cancel', '{"version":"11","entitlements":[]}');
insert into results select 'cancel_signs_out',
  (select (v->>'signed_out')::int from r1) = 1
  and (select count(*) from auth.sessions where user_id='66666666-6666-6666-6666-666666666664') = 0;

select public.gamepro_entitlements_event('sub-dg-paid', '{"version":"20","entitlements":[{"app":"cs2pro","entitlement":"all_access","status":"active"}],"subscription":{"plan":"Passe GamePro","status":"active","amount":1990,"currency":"brl","interval":"month","invoices":[]}}');
insert into results select 'subscription_summary_stored',
  (select subscription->>'plan' from public.gamepro_entitlements where user_id='66666666-6666-6666-6666-666666666662') = 'Passe GamePro';

do $$ declare r text; begin
  select string_agg(test || '=' || pass, ', ' order by test) into r from results;
  raise exception 'RESULTS: %', r;
end $$;
