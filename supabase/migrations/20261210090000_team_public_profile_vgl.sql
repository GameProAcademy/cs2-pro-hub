-- Team public profile VGL (2026-12-10).
--
-- 1. New teams start with the public profile ON. Only the column DEFAULT changes: existing rows
--    are NOT touched. `is_public` is NOT NULL and has no "never chosen" marker, so an existing
--    `false` cannot be told apart from an owner's explicit "private" choice; it is preserved.
--    `create_team` does not list is_public, so it picks up the new default. A publication block
--    (`publish_blocked`) and a non-active status still hide the profile in the public reader.
-- 2. clear_team_media: the owner removes the team banner or logo. Only the stored path is cleared
--    here; the server deletes the file from the private `team-media` bucket afterwards with the
--    path this function returns. Without a banner the UI falls back to a CS2 map artwork.
--
-- Idempotent. Rollback: ALTER TABLE public.teams ALTER COLUMN is_public SET DEFAULT false;
--                       DROP FUNCTION public.clear_team_media(uuid, text);

ALTER TABLE public.teams ALTER COLUMN is_public SET DEFAULT true;

CREATE OR REPLACE FUNCTION public.clear_team_media(_team_id uuid, _kind text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams; _old text;
BEGIN
  _t := public.team_require_owner(_team_id);
  IF _kind NOT IN ('logo', 'banner') THEN
    RAISE EXCEPTION 'TEAM_BAD_MEDIA' USING ERRCODE = '22023';
  END IF;
  _old := CASE WHEN _kind = 'logo' THEN _t.logo_path ELSE _t.banner_path END;
  IF _old IS NULL THEN
    RETURN NULL;
  END IF;
  UPDATE public.teams SET
    logo_path = CASE WHEN _kind = 'logo' THEN NULL ELSE logo_path END,
    banner_path = CASE WHEN _kind = 'banner' THEN NULL ELSE banner_path END,
    updated_at = now()
   WHERE id = _team_id;
  -- only a path of this team's own folder is ever handed back for deletion
  IF _old !~ ('^' || _team_id::text || '/(logo|banner)-[0-9]{10,16}\.(png|jpg|webp)$') THEN
    RETURN NULL;
  END IF;
  RETURN _old;
END $$;

REVOKE ALL ON FUNCTION public.clear_team_media(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_team_media(uuid, text) TO authenticated, service_role;
