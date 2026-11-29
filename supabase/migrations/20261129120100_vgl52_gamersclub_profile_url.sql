-- VGL 5.2 (12): the Gamers Club public profile link the player types in the profile.
--
-- A declaration, not a proof: it is stored only as the canonical URL that the app's pure parser
-- produced (https://gamersclub.com.br/player/<locator>), shown back to the owner and in the
-- Upload "Fontes de dados" panel as "link informado". It is NOT an identity: it never fills
-- gamersclub_player_id, player_identities or any attachment rule (Gamers Club stays blocked
-- without proven identity). Written by the owner under player_profiles_rw (unchanged RLS).

ALTER TABLE public.player_profiles
  ADD COLUMN IF NOT EXISTS gamersclub_profile_url text,
  ADD COLUMN IF NOT EXISTS gamersclub_profile_url_set_at timestamptz;

ALTER TABLE public.player_profiles
  DROP CONSTRAINT IF EXISTS player_profiles_gamersclub_profile_url_shape;
ALTER TABLE public.player_profiles
  ADD CONSTRAINT player_profiles_gamersclub_profile_url_shape CHECK (
    gamersclub_profile_url IS NULL
    OR gamersclub_profile_url ~ '^https://gamersclub\.com\.br/player/[a-z0-9][a-z0-9._-]{0,30}$'
  );
