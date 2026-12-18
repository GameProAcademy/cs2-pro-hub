-- Restores the PostgREST pre-request hook on the cs2pro project.
--
-- 20261210120000_security_account_session_access sets it with ALTER ROLE authenticator, a
-- role-level setting that is not part of the dumped schemas, so it did not travel with the data
-- to the cs2pro project. Without it, MFA-pending and revoked sessions were not refused by
-- PostgREST, and the login flow read the account as "inactive" instead of "MFA_REQUIRED"
-- (owner report, 18/12/2026). Idempotent; changes no data.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN
    EXECUTE 'ALTER ROLE authenticator SET pgrst.db_pre_request = ''public.pgrst_check_request''';
    NOTIFY pgrst, 'reload config';
  END IF;
END $$;
