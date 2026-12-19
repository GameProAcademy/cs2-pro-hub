-- GamePro ID back-channel logout: find the local account(s) of a GamePro ID subject.
-- By issuer + subject only (auth.identities of provider custom:gamepro, or the identity_links made
-- when the accounts were provisioned), never by e-mail. Server only (service_role).
CREATE OR REPLACE FUNCTION public.gamepro_user_ids_by_subject(_subject text)
RETURNS TABLE (user_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.user_id FROM auth.identities i
   WHERE i.provider = 'custom:gamepro' AND i.provider_id = _subject
  UNION
  SELECT l.user_id FROM public.identity_links l
   WHERE l.issuer = 'https://id.gamepro.gg' AND l.subject = _subject
$$;
REVOKE ALL ON FUNCTION public.gamepro_user_ids_by_subject(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamepro_user_ids_by_subject(text) TO service_role;
