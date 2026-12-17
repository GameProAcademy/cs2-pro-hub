-- CS2 PRO — recriação das 11 tarefas agendadas do Lovable no banco de PRODUÇÃO (cs2pro), no CORTE.
-- Fonte: cron.job do Lovable em 17/12/2026 (comandos idênticos) e migrações do repositório
-- (phase401_retention_flash, admin_notification_center, team_t7_retention, team_change_outbox,
-- account_lifecycle, marketing_consent, security_events). A tarefa do pipeline não está em migração.
--
-- ORDEM NO CORTE (docs/infrastructure/CS2PRO_CUTOVER.md):
--   1. desativar as 11 tarefas no Lovable (cron.unschedule) — evita marketing/e-mails em dobro;
--   2. rodar este script no cs2pro;
--   3. conferir cron.job_run_details e net._http_response nos primeiros minutos.
-- Idempotente: cancela cada tarefa pelo nome antes de agendar.

DO $guard$
BEGIN
  -- Nunca rodar com artefatos do staging presentes (token do agendador de staging, tarefa de staging).
  IF to_regclass('private.staging_gate_scheduler') IS NOT NULL THEN
    RAISE EXCEPTION 'CUTOVER_GUARD: remova private.staging_gate_scheduler antes de agendar a produção';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cs2-demo-pipeline-staging') THEN
    RAISE EXCEPTION 'CUTOVER_GUARD: cancele cs2-demo-pipeline-staging antes de agendar a produção';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM private.pipeline_scheduler_secret WHERE id) THEN
    RAISE EXCEPTION 'CUTOVER_GUARD: private.pipeline_scheduler_secret ausente';
  END IF;
END $guard$;

DO $sched$
DECLARE _name text;
BEGIN
  FOREACH _name IN ARRAY ARRAY['cs2-demo-pipeline','notification-retention','notification-campaigns',
    'team-retention','team-retention-media','account-network-retention','account-lifecycle',
    'marketing-sync','marketing-sync-retention','team-change-dispatch','security-events-retention']
  LOOP
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = _name;
  END LOOP;

  PERFORM cron.schedule('cs2-demo-pipeline', '* * * * *', $job$
    select net.http_post(url:='https://gamepro.network/api/public/pipeline-cron',
      headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select token from private.pipeline_scheduler_secret where id=true)),
      body:='{}'::jsonb, timeout_milliseconds:=60000) as request_id;
  $job$);
  PERFORM cron.schedule('notification-retention', '17 3 * * *', 'SELECT public.notification_retention_run(5000, 20)');
  PERFORM cron.schedule('notification-campaigns', '* * * * *', 'CALL public.notification_campaign_run(200, 10)');
  PERFORM cron.schedule('team-retention', '23 * * * *', 'SELECT public.team_retention_run(50)');
  PERFORM cron.schedule('team-retention-media', '29 * * * *', $job$
    select net.http_post(url := 'https://gamepro.network/api/public/team-retention-cron',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || (select token from private.pipeline_scheduler_secret where id = true)),
      body := '{}'::jsonb, timeout_milliseconds := 30000) as request_id;
  $job$);
  PERFORM cron.schedule('account-network-retention', '41 3 * * *', 'SELECT public.account_network_retention()');
  PERFORM cron.schedule('account-lifecycle', '17 * * * *', $job$
    select net.http_post(url := 'https://gamepro.network/api/public/account-lifecycle-cron',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || (select token from private.pipeline_scheduler_secret where id = true)),
      body := '{}'::jsonb, timeout_milliseconds := 30000) as request_id;
  $job$);
  PERFORM cron.schedule('marketing-sync', '*/10 * * * *', $job$
    select net.http_post(url := 'https://gamepro.network/api/public/marketing-sync-cron',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || (select token from private.pipeline_scheduler_secret where id = true)),
      body := '{}'::jsonb, timeout_milliseconds := 30000) as request_id;
  $job$);
  PERFORM cron.schedule('marketing-sync-retention', '53 4 * * *', 'SELECT public.marketing_sync_retention()');
  PERFORM cron.schedule('team-change-dispatch', '* * * * *', 'SELECT public.team_change_dispatch(200)');
  PERFORM cron.schedule('security-events-retention', '53 3 * * *', 'SELECT public.security_events_retention()');
END $sched$;

SELECT jobname, schedule, active FROM cron.job ORDER BY jobid;
