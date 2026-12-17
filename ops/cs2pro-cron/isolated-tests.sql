-- W7 — isolated test of the 7 SQL scheduled tasks with FICTITIOUS users and rows.
-- One transaction; ends with RAISE EXCEPTION, so everything (fake users, rows, effects of the
-- functions on any row) is rolled back. No HTTP, no e-mail, no Sender: none of these functions
-- calls the network (checked: no net.http/dblink/email in their bodies).
BEGIN;
DO $$
DECLARE
  rep text := '';
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid();
  t_active uuid; t_arch uuid; t_future uuid; e1 uuid; e2 uuid; e3 uuid;
  n int; n2 int; j jsonb; j2 jsonb; r record;
BEGIN
  -- fictitious users (handle_new_user creates their profiles); non-routable addresses
  INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
  VALUES (u1, 'cron-test-1-' || left(u1::text, 8) || '@example.invalid', '{}', 'authenticated', 'authenticated'),
         (u2, 'cron-test-2-' || left(u2::text, 8) || '@example.invalid', '{}', 'authenticated', 'authenticated'),
         (u3, 'cron-test-3-' || left(u3::text, 8) || '@example.invalid', '{}', 'authenticated', 'authenticated');

  -- T6 account_network_retention: IP older than 180 d is cleared, recent one kept; 2nd run idempotent
  BEGIN
    INSERT INTO public.account_network (user_id, created_ip, created_ip_at, last_ip, last_ip_at)
    VALUES (u1, '203.0.113.10', now() - interval '200 days', '203.0.113.11', now() - interval '10 days');
    n := public.account_network_retention();
    SELECT * INTO r FROM public.account_network WHERE user_id = u1;
    n2 := public.account_network_retention();
    rep := rep || format('T6[account_network_retention]=%s(created_ip=%s last_ip_kept=%s run2_last_ip_updates=%s) ',
      CASE WHEN r.created_ip IS NULL AND r.last_ip IS NOT NULL THEN 'PASS' ELSE 'FAIL' END,
      coalesce(r.created_ip::text, 'NULL'), (r.last_ip IS NOT NULL), n2);
  EXCEPTION WHEN OTHERS THEN rep := rep || 'T6=ERROR(' || SQLSTATE || ':' || left(SQLERRM, 80) || ') '; END;

  -- T9 marketing_sync_retention: done+90 d deleted; recent done and old pending kept
  BEGIN
    INSERT INTO public.marketing_sync_outbox (user_id, email, locale, event, dedupe_key, status, processed_at, created_at) VALUES
      (u1, 'cron-test@example.invalid', 'pt-BR', 'subscribe', 'crontest-old-' || u1, 'done', now() - interval '100 days', now() - interval '100 days'),
      (u1, 'cron-test@example.invalid', 'pt-BR', 'subscribe', 'crontest-new-' || u1, 'done', now() - interval '10 days', now() - interval '10 days'),
      (u1, 'cron-test@example.invalid', 'pt-BR', 'unsubscribe', 'crontest-pend-' || u1, 'pending', NULL, now() - interval '100 days');
    n := public.marketing_sync_retention();
    SELECT count(*) INTO n2 FROM public.marketing_sync_outbox WHERE user_id = u1;
    rep := rep || format('T9[marketing_sync_retention]=%s(fake_rows_left=%s/3 expected 2; run2=%s) ',
      CASE WHEN n2 = 2 THEN 'PASS' ELSE 'FAIL' END, n2, public.marketing_sync_retention());
  EXCEPTION WHEN OTHERS THEN rep := rep || 'T9=ERROR(' || SQLSTATE || ':' || left(SQLERRM, 80) || ') '; END;

  -- T11 security_events_retention: > 180 d deleted, recent kept; guard still blocks direct DELETE
  BEGIN
    INSERT INTO public.security_events (occurred_at, event_type, severity, outcome, source, user_id, resource)
    VALUES (now() - interval '200 days', 'crontest.old', 'info', 'success', 'app', u1, 'crontest'),
           (now() - interval '10 days',  'crontest.new', 'info', 'success', 'app', u1, 'crontest');
    n := public.security_events_retention();
    SELECT count(*) INTO n2 FROM public.security_events WHERE resource = 'crontest';
    rep := rep || format('T11[security_events_retention]=%s(fake_left=%s/2 expected 1; run2=%s',
      CASE WHEN n2 = 1 THEN 'PASS' ELSE 'FAIL' END, n2, public.security_events_retention());
    BEGIN
      DELETE FROM public.security_events WHERE resource = 'crontest';
      rep := rep || ' guard=OPEN!) ';
    EXCEPTION WHEN OTHERS THEN rep := rep || ' guard=blocks_direct_delete) '; END;
  EXCEPTION WHEN OTHERS THEN rep := rep || 'T11=ERROR(' || SQLSTATE || ':' || left(SQLERRM, 80) || ') '; END;

  -- T2 notification_retention_run: one notification per event (unique). Unread > 180 d and
  -- read > 90 d are deleted, the recent one kept; events > 180 d without notification deleted
  BEGIN
    INSERT INTO public.notification_events (user_id, type, version, category, occurred_at, source, idempotency_key, status, created_at)
    VALUES (u1, 'crontest_old', 1, 'operational', now() - interval '200 days', 'crontest', 'crontest-e1-' || u1, 'ACCEPTED', now() - interval '200 days') RETURNING id INTO e1;
    INSERT INTO public.notification_events (user_id, type, version, category, occurred_at, source, idempotency_key, status, created_at)
    VALUES (u1, 'crontest_read', 1, 'operational', now() - interval '120 days', 'crontest', 'crontest-e2-' || u1, 'ACCEPTED', now() - interval '120 days') RETURNING id INTO e2;
    INSERT INTO public.notification_events (user_id, type, version, category, occurred_at, source, idempotency_key, status, created_at)
    VALUES (u1, 'crontest_new', 1, 'operational', now(), 'crontest', 'crontest-e3-' || u1, 'ACCEPTED', now()) RETURNING id INTO e3;
    INSERT INTO public.notifications (user_id, event_id, category, type, link, created_at, read_at) VALUES
      (u1, e1, 'operational', 'crontest_old', '/notifications', now() - interval '200 days', NULL),
      (u1, e2, 'operational', 'crontest_read', '/notifications', now() - interval '120 days', now() - interval '100 days'),
      (u1, e3, 'operational', 'crontest_new', '/notifications', now(), NULL);
    SELECT * INTO r FROM public.notification_retention_run(5000, 20);
    SELECT count(*) INTO n2 FROM public.notifications WHERE user_id = u1;
    SELECT count(*) INTO n FROM public.notification_events WHERE user_id = u1;
    rep := rep || format('T2[notification_retention_run]=%s(status=%s fake_notifs_left=%s/3 expected 1 (e3), fake_events_left=%s/3 expected 2 (e3 + e2: e2 has <180 d), run2=%s) ',
      CASE WHEN r.status = 'OK' AND n2 = 1 AND n = 2 AND EXISTS (SELECT 1 FROM public.notifications WHERE event_id = e3) THEN 'PASS' ELSE 'FAIL' END,
      r.status, n2, n, (SELECT row_to_json(x) FROM public.notification_retention_run(5000, 20) x));
  EXCEPTION WHEN OTHERS THEN rep := rep || 'T2=ERROR(' || SQLSTATE || ':' || left(SQLERRM, 80) || ') '; END;

  -- T10 team_change_dispatch: fake active team, 2 members; outbox from the member trigger;
  -- the actor is not notified, the other member is; 2nd run dispatches nothing
  BEGIN
    INSERT INTO public.teams (slug, name, name_normalized, owner_user_id, status)
    VALUES ('crontest-' || left(replace(u1::text, '-', ''), 12), 'Cron Test Team', 'cron test team ' || u1, u1, 'active')
    RETURNING id INTO t_active;
    INSERT INTO public.team_members (team_id, user_id, admin_role, roster_type, consented_at, consent_version)
    VALUES (t_active, u1, 'owner', 'starter', now(), 1), (t_active, u2, 'player', 'starter', now(), 1);
    DELETE FROM public.team_change_outbox WHERE team_id = t_active;  -- start clean (rolled back anyway)
    INSERT INTO public.team_change_outbox (team_id, event, actor_user_id, subject, path, dedupe_key)
    VALUES (t_active, 'profile_updated', u1, 'Cron Test Team', '/team', 'crontest-' || t_active);
    j := public.team_change_dispatch(200);
    SELECT count(*) INTO n FROM public.notifications WHERE user_id = u2 AND type = 'team_profile_updated';
    SELECT count(*) INTO n2 FROM public.notifications WHERE user_id = u1 AND type = 'team_profile_updated';
    j2 := public.team_change_dispatch(200);
    rep := rep || format('T10[team_change_dispatch]=%s(run1=%s member_notified=%s actor_notified=%s run2=%s outbox_pending=%s) ',
      CASE WHEN n = 1 AND n2 = 0 AND (j2->>'rows')::int = 0 THEN 'PASS' ELSE 'FAIL' END, j, n, n2, j2,
      (SELECT count(*) FROM public.team_change_outbox WHERE team_id = t_active AND dispatched_at IS NULL));
  EXCEPTION WHEN OTHERS THEN rep := rep || 'T10=ERROR(' || SQLSTATE || ':' || left(SQLERRM, 80) || ') '; END;

  -- T4 team_retention_run: a user may be in one active team only, so the archived team uses u3.
  -- Due archived team purged (anonymized, members removed, media queued); a not-yet-due archived
  -- team untouched; 2nd run purges nothing
  BEGIN
    INSERT INTO public.teams (slug, name, name_normalized, owner_user_id, status, purge_after, logo_path, archived_at)
    VALUES ('crontestarch-' || left(replace(u3::text, '-', ''), 12), 'Cron Archived', 'cron archived ' || u3, u3, 'archived',
            now() - interval '1 day', 'crontest/' || u3 || '/logo.png', now() - interval '40 days')
    RETURNING id INTO t_arch;
    INSERT INTO public.team_members (team_id, user_id, admin_role, roster_type, consented_at, consent_version)
    VALUES (t_arch, u3, 'owner', 'starter', now(), 1);
    INSERT INTO public.teams (slug, name, name_normalized, owner_user_id, status, purge_after, archived_at)
    VALUES ('crontestfut-' || left(replace(u1::text, '-', ''), 12), 'Cron Not Due', 'cron not due ' || u1, u1, 'archived',
            now() + interval '10 days', now() - interval '5 days')
    RETURNING id INTO t_future;
    j := public.team_retention_run(50);
    SELECT * INTO r FROM public.teams WHERE id = t_arch;
    j2 := public.team_retention_run(50);
    rep := rep || format('T4[team_retention_run]=%s(run1=%s due_status=%s owner_cleared=%s name=%s members_left=%s media_queued=%s not_due_status=%s run2=%s) ',
      CASE WHEN r.status = 'purged' AND r.owner_user_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM public.team_members WHERE team_id = t_arch)
            AND EXISTS (SELECT 1 FROM public.team_media_purge_queue WHERE path = 'crontest/' || u3 || '/logo.png')
            AND (SELECT status FROM public.teams WHERE id = t_future) = 'archived'
            AND (j2->>'purged')::int = 0
           THEN 'PASS' ELSE 'FAIL' END,
      j, r.status, (r.owner_user_id IS NULL), r.name,
      (SELECT count(*) FROM public.team_members WHERE team_id = t_arch),
      EXISTS (SELECT 1 FROM public.team_media_purge_queue WHERE path = 'crontest/' || u3 || '/logo.png'),
      (SELECT status FROM public.teams WHERE id = t_future), j2);
  EXCEPTION WHEN OTHERS THEN rep := rep || 'T4=ERROR(' || SQLSTATE || ':' || left(SQLERRM, 80) || ') '; END;

  -- T3 notification_campaign_run is a PROCEDURE that COMMITs between batches, so it cannot run
  -- inside this transaction (PostgreSQL forbids it). Only its pre-condition is recorded here.
  rep := rep || format('T3[notification_campaign_run]=NOT_RUN_HERE(campaigns_due=%s) ',
    (SELECT count(*) FROM public.notification_campaigns WHERE (status = 'SCHEDULED' AND scheduled_at <= now()) OR (status = 'SENDING' AND lease_until < now())));

  RAISE EXCEPTION 'CRON_TEST_RESULT %', rep;
END $$;
