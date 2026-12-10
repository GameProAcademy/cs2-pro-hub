-- Terms of Use acceptance, recorded separately from marketing consent (2026-12-10).
--
-- The sign-up form has two independent boxes (owner's decision, both shown pre-checked):
--   * "Receber as novidades por e-mail"  → marketing consent (existing marketing_consents flow);
--   * "Concordo com os Termos de Uso"    → THIS table. A account cannot be created from the form
--     without it (client + signupPrecheck); the database records version and time of acceptance.
-- The value travels in the auth metadata (terms_accepted, terms_version, terms_default_checked)
-- and is recorded when the profile row is created, exactly like the marketing capture. Nothing
-- here can block account creation (the trigger swallows its own errors) and nothing is inferred:
-- users created before this migration, or by other paths (admin, OAuth), simply have no row.
--
-- Idempotent. Rollback: DROP TRIGGER terms_acceptance_from_signup ON public.profiles;
--   DROP FUNCTION public.terms_acceptance_from_signup(), public.my_terms_acceptance();
--   DROP TABLE public.terms_acceptances;

CREATE TABLE IF NOT EXISTS public.terms_acceptances (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  terms_version text NOT NULL CHECK (terms_version ~ '^terms-[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL CHECK (source IN ('signup')),
  -- the box was shown pre-checked on the form (kept for the audit trail)
  default_checked boolean NOT NULL DEFAULT false,
  UNIQUE (user_id, terms_version)
);
CREATE INDEX IF NOT EXISTS terms_acceptances_user_idx ON public.terms_acceptances (user_id);
ALTER TABLE public.terms_acceptances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.terms_acceptances FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.terms_acceptances TO authenticated;
GRANT ALL ON public.terms_acceptances TO service_role;
DROP POLICY IF EXISTS terms_acceptances_own ON public.terms_acceptances;
CREATE POLICY terms_acceptances_own ON public.terms_acceptances FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.terms_acceptance_from_signup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _meta jsonb; _version text;
BEGIN
  SELECT raw_user_meta_data INTO _meta FROM auth.users WHERE id = NEW.id;
  _version := _meta->>'terms_version';
  IF (_meta->>'terms_accepted') = 'true'
     AND _version ~ '^terms-[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    INSERT INTO public.terms_acceptances (user_id, terms_version, source, default_checked)
    VALUES (NEW.id, _version, 'signup', coalesce((_meta->>'terms_default_checked') = 'true', false))
    ON CONFLICT (user_id, terms_version) DO NOTHING;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW; -- recording must never block account creation
END $$;
REVOKE ALL ON FUNCTION public.terms_acceptance_from_signup() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS terms_acceptance_from_signup ON public.profiles;
CREATE TRIGGER terms_acceptance_from_signup AFTER INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.terms_acceptance_from_signup();

-- The caller's own acceptances (latest first); nobody else's.
CREATE OR REPLACE FUNCTION public.my_terms_acceptance()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'version', a.terms_version, 'acceptedAt', a.accepted_at, 'source', a.source)
           ORDER BY a.accepted_at DESC), '[]'::jsonb)
    FROM public.terms_acceptances a WHERE a.user_id = auth.uid()
$$;
REVOKE ALL ON FUNCTION public.my_terms_acceptance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_terms_acceptance() TO authenticated;
