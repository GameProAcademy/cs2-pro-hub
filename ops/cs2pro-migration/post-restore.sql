-- Passo do papel `postgres` no `cs2pro`, depois de migrate.sh terminar com `migration_verified`.
-- Executado em uma transação. Só DDL e cópia interna (private.mig_auth_* -> auth.*): nenhum dado
-- pessoal passa por fora do banco. Gerado do export de 15/12/2026 (FKs/trigger/policies/buckets).
BEGIN;

-- 1. Posse: tudo o que o gp_migrator criou passa para postgres (dono no Lovable Cloud).
GRANT gp_migrator TO postgres WITH INHERIT TRUE, SET TRUE;
REASSIGN OWNED BY gp_migrator TO postgres;

-- 2. Usuários do Auth: interseção de colunas (versões do GoTrue podem diferir), sem as geradas.
--    Antes do trigger on_auth_user_created (os perfis já vieram no restore).
DO $$
DECLARE _t text; _cols text; _src bigint; _dst bigint;
BEGIN
  FOREACH _t IN ARRAY ARRAY['users','identities'] LOOP
    SELECT string_agg(quote_ident(a.attname), ',' ORDER BY a.attnum) INTO _cols
      FROM pg_attribute a
     WHERE a.attrelid = format('auth.%I', _t)::regclass AND a.attnum > 0 AND NOT a.attisdropped
       AND a.attgenerated = ''
       AND EXISTS (SELECT 1 FROM pg_attribute b
                    WHERE b.attrelid = format('private.mig_auth_%s', _t)::regclass
                      AND b.attname = a.attname AND NOT b.attisdropped);
    EXECUTE format('INSERT INTO auth.%I (%s) SELECT %s FROM private.%I', _t, _cols, _cols, 'mig_auth_' || _t);
    EXECUTE format('SELECT count(*) FROM private.%I', 'mig_auth_' || _t) INTO _src;
    EXECUTE format('SELECT count(*) FROM auth.%I', _t) INTO _dst;
    IF _src <> _dst THEN RAISE EXCEPTION 'AUTH_COUNT_MISMATCH % source=% target=%', _t, _src, _dst; END IF;
  END LOOP;
END $$;

-- 3. FKs para auth.users (o gp_migrator não tem REFERENCES em auth.*) e o trigger de cadastro.
ALTER TABLE ONLY public.account_bans ADD CONSTRAINT account_bans_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.account_bans ADD CONSTRAINT account_bans_revoked_by_fkey FOREIGN KEY (revoked_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.account_bans ADD CONSTRAINT account_bans_source_user_id_fkey FOREIGN KEY (source_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.account_deletion_jobs ADD CONSTRAINT account_deletion_jobs_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.account_email_links ADD CONSTRAINT account_email_links_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.account_lifecycle ADD CONSTRAINT account_lifecycle_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.account_lifecycle_settings ADD CONSTRAINT account_lifecycle_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.account_network ADD CONSTRAINT account_network_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.account_reengagement_sends ADD CONSTRAINT account_reengagement_sends_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.account_second_factor ADD CONSTRAINT account_second_factor_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.adaptive_training_plan_versions ADD CONSTRAINT adaptive_training_plan_versions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.adaptive_training_plans ADD CONSTRAINT adaptive_training_plans_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.adaptive_training_sessions ADD CONSTRAINT adaptive_training_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.admin_alert_settings ADD CONSTRAINT admin_alert_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.deleted_accounts ADD CONSTRAINT deleted_accounts_deleted_by_fkey FOREIGN KEY (deleted_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.demo_problem_reports ADD CONSTRAINT demo_problem_reports_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.email_delivery_logs ADD CONSTRAINT email_delivery_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.gc_match_imports ADD CONSTRAINT gc_match_imports_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.guided_tour_progress ADD CONSTRAINT guided_tour_progress_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.marketing_consents ADD CONSTRAINT marketing_consents_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.match_demo_requests ADD CONSTRAINT match_demo_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.moment_bookmarks ADD CONSTRAINT moment_bookmarks_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.moment_collection_items ADD CONSTRAINT moment_collection_items_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.moment_collections ADD CONSTRAINT moment_collections_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.oauth_connection_states ADD CONSTRAINT oauth_connection_states_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.second_factor_codes ADD CONSTRAINT second_factor_codes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.session_second_factor ADD CONSTRAINT session_second_factor_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.steam_discovered_matches ADD CONSTRAINT steam_discovered_matches_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.steam_history_authorizations ADD CONSTRAINT steam_history_authorizations_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.steam_link_attempts ADD CONSTRAINT steam_link_attempts_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.steam_sync_runs ADD CONSTRAINT steam_sync_runs_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tactical_annotations ADD CONSTRAINT tactical_annotations_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.team_admin_events ADD CONSTRAINT team_admin_events_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_applications ADD CONSTRAINT team_applications_applicant_user_id_fkey FOREIGN KEY (applicant_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.team_applications ADD CONSTRAINT team_applications_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_assistant_messages ADD CONSTRAINT team_assistant_messages_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.team_board_favorites ADD CONSTRAINT team_board_favorites_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.team_board_ops ADD CONSTRAINT team_board_ops_author_fkey FOREIGN KEY (author) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_board_shapes ADD CONSTRAINT team_board_shapes_author_fkey FOREIGN KEY (author) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_board_versions ADD CONSTRAINT team_board_versions_saved_by_fkey FOREIGN KEY (saved_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_boards ADD CONSTRAINT team_boards_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_coach_usage ADD CONSTRAINT team_coach_usage_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_demo_uploads ADD CONSTRAINT team_demo_uploads_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_events ADD CONSTRAINT team_events_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_feature_requests ADD CONSTRAINT team_feature_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_feature_requests ADD CONSTRAINT team_feature_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.team_invites ADD CONSTRAINT team_invites_accepted_by_fkey FOREIGN KEY (accepted_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_invites ADD CONSTRAINT team_invites_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_invites ADD CONSTRAINT team_invites_target_user_id_fkey FOREIGN KEY (target_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.team_members ADD CONSTRAINT team_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.team_opponents ADD CONSTRAINT team_opponents_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_player_favorites ADD CONSTRAINT team_player_favorites_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_player_favorites ADD CONSTRAINT team_player_favorites_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.team_player_preferences ADD CONSTRAINT team_player_preferences_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.team_recruitment_listings ADD CONSTRAINT team_recruitment_listings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_review_actions ADD CONSTRAINT team_review_actions_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_reviews ADD CONSTRAINT team_reviews_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_roster_history ADD CONSTRAINT team_roster_history_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_roster_history ADD CONSTRAINT team_roster_history_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_tryouts ADD CONSTRAINT team_tryouts_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.team_tryouts ADD CONSTRAINT team_tryouts_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.teams ADD CONSTRAINT teams_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES auth.users(id);
ALTER TABLE ONLY public.terms_acceptances ADD CONSTRAINT terms_acceptances_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.user_roles ADD CONSTRAINT user_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 4. Storage: buckets que continuam no Supabase (demos novas vão para o R2; evidências RAW idem).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('avatars', 'avatars', false, 204800, NULL),
       ('team-media', 'team-media', false, 3145728, ARRAY['image/png','image/jpeg','image/webp'])
ON CONFLICT (id) DO NOTHING;
CREATE POLICY account_access_required_storage ON storage.objects AS RESTRICTIVE TO authenticated USING (
CASE
    WHEN (bucket_id = 'demos'::text) THEN (( SELECT public.caller_account_access() AS caller_account_access) = ANY (ARRAY['full'::text, 'reactivation'::text]))
    ELSE (( SELECT public.caller_account_access() AS caller_account_access) = 'full'::text)
END) WITH CHECK (
CASE
    WHEN (bucket_id = 'demos'::text) THEN (( SELECT public.caller_account_access() AS caller_account_access) = ANY (ARRAY['full'::text, 'reactivation'::text]))
    ELSE (( SELECT public.caller_account_access() AS caller_account_access) = 'full'::text)
END);
CREATE POLICY avatars_delete_own ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'avatars'::text) AND (name = ((( SELECT auth.uid() AS uid))::text || '/avatar.webp'::text)) AND (owner_id = (( SELECT auth.uid() AS uid))::text)));
CREATE POLICY avatars_insert_own ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND (name = ((( SELECT auth.uid() AS uid))::text || '/avatar.webp'::text)) AND (owner_id = (( SELECT auth.uid() AS uid))::text) AND (COALESCE((metadata ->> 'mimetype'::text), 'image/webp'::text) = ANY (ARRAY['image/jpeg'::text, 'image/png'::text, 'image/webp'::text]))));
CREATE POLICY avatars_select_own ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'avatars'::text) AND (((storage.foldername(name))[1] = (auth.uid())::text) OR public.is_admin_master(auth.uid()))));
CREATE POLICY avatars_update_own ON storage.objects FOR UPDATE TO authenticated USING (((bucket_id = 'avatars'::text) AND (name = ((( SELECT auth.uid() AS uid))::text || '/avatar.webp'::text)) AND (owner_id = (( SELECT auth.uid() AS uid))::text))) WITH CHECK (((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND (name = ((( SELECT auth.uid() AS uid))::text || '/avatar.webp'::text)) AND (owner_id = (( SELECT auth.uid() AS uid))::text) AND (COALESCE((metadata ->> 'mimetype'::text), 'image/webp'::text) = ANY (ARRAY['image/jpeg'::text, 'image/png'::text, 'image/webp'::text]))));

-- 5. Fila do pipeline (vazia; o arquivo histórico a_demo_parse não é migrado).
SELECT pgmq.create('demo_parse') WHERE NOT EXISTS (SELECT 1 FROM pgmq.list_queues() WHERE queue_name = 'demo_parse');

-- 6. Limpeza: tabelas de passagem e o papel temporário sem login nem privilégios.
DROP TABLE private.mig_auth_users, private.mig_auth_identities;
REVOKE authenticated FROM gp_migrator;
REVOKE CREATE ON DATABASE postgres FROM gp_migrator;
REVOKE USAGE, CREATE ON SCHEMA public FROM gp_migrator;
ALTER ROLE gp_migrator NOLOGIN;

COMMIT;
