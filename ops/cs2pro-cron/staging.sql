-- CS2 PRO — tarefas agendadas no cs2pro ENQUANTO ele é banco de STAGING (antes do corte).
-- Só tarefas sem efeito fora do próprio banco/staging. NUNCA em staging (dados de usuários reais
-- copiados do Lovable): account-lifecycle (e-mails reais + exclusão de contas), marketing-sync
-- (Sender), notification-campaigns (campanhas). cs2-demo-pipeline-staging já existe (17/12 00:55 UTC).
-- team-retention-media usa a URL de staging e o token do agendador na trava (mesmo padrão do pipeline).
DO $sched$
DECLARE _name text;
BEGIN
  IF to_regclass('private.staging_gate_scheduler') IS NULL THEN
    RAISE EXCEPTION 'STAGING_GUARD: banco sem private.staging_gate_scheduler (não é o staging)';
  END IF;
  FOREACH _name IN ARRAY ARRAY['notification-retention','team-retention','team-retention-media-staging',
    'account-network-retention','marketing-sync-retention','team-change-dispatch','security-events-retention']
  LOOP
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = _name;
  END LOOP;
  PERFORM cron.schedule('notification-retention', '17 3 * * *', 'SELECT public.notification_retention_run(5000, 20)');
  PERFORM cron.schedule('team-retention', '23 * * * *', 'SELECT public.team_retention_run(50)');
  PERFORM cron.schedule('team-retention-media-staging', '29 * * * *', $job$
    select net.http_post(url := 'https://cs2pro-web.site-f51.workers.dev/api/public/team-retention-cron',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select token from private.pipeline_scheduler_secret where id = true),
        'x-staging-access', (select token from private.staging_gate_scheduler where id = true)),
      body := '{}'::jsonb, timeout_milliseconds := 30000) as request_id;
  $job$);
  PERFORM cron.schedule('account-network-retention', '41 3 * * *', 'SELECT public.account_network_retention()');
  PERFORM cron.schedule('marketing-sync-retention', '53 4 * * *', 'SELECT public.marketing_sync_retention()');
  PERFORM cron.schedule('team-change-dispatch', '* * * * *', 'SELECT public.team_change_dispatch(200)');
  PERFORM cron.schedule('security-events-retention', '53 3 * * *', 'SELECT public.security_events_retention()');
END $sched$;
SELECT jobname, schedule, active FROM cron.job ORDER BY jobid;
