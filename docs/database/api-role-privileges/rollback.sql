-- Rollback of supabase/migrations/20261224200000_api_roles_least_privilege.sql: the rights read before it.
-- It reopens what the migration closed. Use it only if a legitimate feature breaks. Run as postgres.
-- A table created after the migration keeps the rights it was given then.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '10s';
GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON public.gamepro_entitlements TO anon, authenticated;
GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON public.death_feedback, public.match_trajectories, public.round_trajectories, public.player_goal_notes TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
COMMIT;
