-- CS2 PRO TIMES — T4 public team profile (plan §5; governance §4). ADDITIVE ONLY.
--   * set_team_publication: the owner publishes/unpublishes (refused while the admin blocked
--     publication or the team is not active);
--   * set_team_media: the owner records logo/banner storage paths (files are uploaded by the server
--     into the private `team-media` bucket after type/size checks; never by the client);
--   * team-media bucket: private; read only through short signed URLs generated server-side.
-- Public reads never touch these tables from the client: a server function builds a whitelist.
-- Rollback: DROP FUNCTION public.set_team_publication(uuid, boolean), public.set_team_media(uuid, text, text);
--           DELETE FROM storage.buckets WHERE id = 'team-media' (after emptying it).

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('team-media', 'team-media', false, 3145728, ARRAY['image/png','image/jpeg','image/webp'])
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.set_team_publication(_team_id uuid, _is_public boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams;
BEGIN
  _t := public.team_require_owner(_team_id);
  IF _is_public AND _t.publish_blocked THEN
    RAISE EXCEPTION 'TEAM_PUBLISH_BLOCKED' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.teams SET is_public = _is_public, updated_at = now(), last_activity_at = now()
   WHERE id = _team_id;
  PERFORM public.team_log_admin(_team_id, NULL, 'owner',
    CASE WHEN _is_public THEN 'team_published' ELSE 'team_unpublished' END, NULL,
    jsonb_build_object('is_public', _t.is_public), jsonb_build_object('is_public', _is_public));
END $$;

CREATE OR REPLACE FUNCTION public.set_team_media(_team_id uuid, _logo_path text, _banner_path text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.team_require_owner(_team_id);
  IF (_logo_path IS NOT NULL AND _logo_path !~ ('^' || _team_id::text || '/logo-[0-9]{10,16}\.(png|jpg|webp)$'))
     OR (_banner_path IS NOT NULL AND _banner_path !~ ('^' || _team_id::text || '/banner-[0-9]{10,16}\.(png|jpg|webp)$')) THEN
    RAISE EXCEPTION 'TEAM_BAD_MEDIA' USING ERRCODE = '22023';
  END IF;
  UPDATE public.teams SET
    logo_path = coalesce(_logo_path, logo_path),
    banner_path = coalesce(_banner_path, banner_path),
    updated_at = now()
   WHERE id = _team_id;
END $$;

-- a suspended team or an admin publication block also hides an already public profile
-- (enforced in the public reader; publication flag itself is kept for reactivation)

DO $$
DECLARE _f text;
BEGIN
  FOREACH _f IN ARRAY ARRAY['public.set_team_publication(uuid, boolean)',
                            'public.set_team_media(uuid, text, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', _f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', _f);
  END LOOP;
END $$;
