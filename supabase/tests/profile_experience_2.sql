-- Profile Experience 2.0: a player edits only his own profile, main role included (no new policy: this proves
-- the existing RLS covers `player_profiles.role`). Runs inside one transaction and always ends in an exception,
-- so nothing persists; the message carries the results ("RESULTS: name=true, ..."). Every result must be true.
begin;
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
 ('77777777-7777-7777-7777-777777777771','00000000-0000-0000-0000-000000000000','authenticated','authenticated','pf-a@profile.test', now()),
 ('77777777-7777-7777-7777-777777777772','00000000-0000-0000-0000-000000000000','authenticated','authenticated','pf-b@profile.test', now());
-- A live session: without it every policy denies and the negative checks would prove nothing.
insert into auth.sessions (id, user_id, aal) values
 ('77777777-7777-7777-7777-7777777777a1','77777777-7777-7777-7777-777777777771','aal1');
insert into public.player_profiles (user_id, nickname) values
 ('77777777-7777-7777-7777-777777777771','pf-a'),
 ('77777777-7777-7777-7777-777777777772','pf-b')
on conflict (user_id) do update set nickname = excluded.nickname;
create temp table results (test text, pass boolean) on commit drop;
grant all on results to authenticated, anon;
create temp table ids on commit drop as
  select id, user_id from public.player_profiles
   where user_id in ('77777777-7777-7777-7777-777777777771','77777777-7777-7777-7777-777777777772');
grant select on ids to authenticated, anon;
insert into public.player_profile_roles (player_id, role_code)
  select id, 'IGL' from ids where user_id = '77777777-7777-7777-7777-777777777772';
insert into public.player_profile_goals (player_id, goal_code, is_primary)
  select id, 'PRO_CAREER', true from ids where user_id = '77777777-7777-7777-7777-777777777772';

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"77777777-7777-7777-7777-777777777771","role":"authenticated","aal":"aal1","session_id":"77777777-7777-7777-7777-7777777777a1"}', true);
do $$
declare a uuid; b uuid; n int;
begin
  select id into a from ids where user_id = '77777777-7777-7777-7777-777777777771';
  select id into b from ids where user_id = '77777777-7777-7777-7777-777777777772';
  insert into results values ('precondition_full_access', public.caller_account_access() = 'full');
  perform public.save_player_profile('A','pf-a','BR','FACEIT','ADVANCED','MORE_5Y',null,array['ENTRY','AWPER'],array['CONSISTENCY'],'CONSISTENCY');
  update public.player_profiles set role = 'ENTRY' where id = a;
  get diagnostics n = row_count;
  insert into results values ('own_main_role_saved', n = 1);
  update public.player_profiles set role = 'AWPER', nickname = 'hacked' where id = b;
  get diagnostics n = row_count;
  insert into results values ('other_profile_not_updated', n = 0);
  insert into results values ('other_profile_not_readable',
    not exists (select 1 from public.player_profiles where id = b));
  insert into results values ('other_roles_not_readable',
    not exists (select 1 from public.player_profile_roles where player_id = b));
  insert into results values ('other_goals_not_readable',
    not exists (select 1 from public.player_profile_goals where player_id = b));
  begin
    insert into public.player_profile_roles (player_id, role_code) values (b, 'FLEX');
    insert into results values ('other_roles_not_writable', false);
  exception when others then insert into results values ('other_roles_not_writable', true);
  end;
  begin
    update public.player_profiles set user_id = '77777777-7777-7777-7777-777777777772' where id = a;
    get diagnostics n = row_count;
    insert into results values ('cannot_give_profile_away', n = 0);
  exception when others then insert into results values ('cannot_give_profile_away', true);
  end;
end $$;
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
begin
  begin
    insert into results values ('anon_reads_nothing', not exists (select 1 from public.player_profiles));
  exception when insufficient_privilege then insert into results values ('anon_reads_nothing', true);
  end;
end $$;
reset role;
insert into results select 'other_profile_untouched',
  (select nickname = 'pf-b' and role is null from public.player_profiles
    where user_id = '77777777-7777-7777-7777-777777777772');
do $$ begin
  raise exception 'RESULTS: %', (select string_agg(test || '=' || coalesce(pass::text, 'null'), ', ' order by test) from results);
end $$;
rollback;
