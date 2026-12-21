-- Missão 4.0: commercial.mode mirror (CS2 INSIGHTS). One transaction, always aborted by the final
-- exception, whose message carries "RESULTS: name=true, ...". Every result must be true.
begin;
create temp table results (test text, pass boolean) on commit drop;
insert into results select 'paid_sets_gamepro',
  public.gamepro_commercial_mode_event('{"payment_mode":"paid","version":"100"}')->>'insights_mode' = 'gamepro';
insert into results select 'stale_ignored',
  public.gamepro_commercial_mode_event('{"payment_mode":"free","version":"50"}')->>'result' = 'stale'
  and public.insights_mode() = 'gamepro';
insert into results select 'invalid_refused',
  public.gamepro_commercial_mode_event('{"payment_mode":"lifetime","version":"200"}')->>'result' = 'invalid'
  and public.insights_mode() = 'gamepro';
insert into results select 'free_sets_open',
  public.gamepro_commercial_mode_event('{"payment_mode":"free","version":"300"}')->>'insights_mode' = 'open';
insert into results select 'free_mode_allows_uploads', public.insights_upload_ok_for(gen_random_uuid());
insert into results select 'not_callable_by_users',
  not has_function_privilege('authenticated', 'public.gamepro_commercial_mode_event(jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.gamepro_commercial_mode_event(jsonb)', 'execute');
do $$ declare r text; begin
  select string_agg(test || '=' || pass, ', ' order by test) into r from results;
  raise exception 'RESULTS: %', r;
end $$;
