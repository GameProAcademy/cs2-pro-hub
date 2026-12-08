-- Mission 2 — public id: 6 characters, upper-case letters and digits, no hyphen.
--
-- Alphabet: 2–9 and A–Z without I and O (32 symbols, no 0/O or 1/I confusion when people read
-- or type it): 32^6 ≈ 1.07 billion ids. Random (gen_random_uuid bytes), never derived from an
-- internal id. Uniqueness: the existing UNIQUE index, plus a transaction-scoped advisory lock in
-- the generator so two simultaneous sign-ups can never draw the same id (the second waits for the
-- first to commit and then sees its id).
--
-- Transition: every existing id moves to the new format; the previous one is kept in
-- legacy_public_id (unique) so old links /p/XXXXX-XXXXX resolve and redirect to the new id.
-- Internal ids (user, player, match) are untouched. Idempotent.
--
-- Rollback (manual): UPDATE player_profiles SET public_id = legacy_public_id WHERE legacy_public_id
-- IS NOT NULL; restore the 10-char generator and CHECK from 20261128120000; DROP COLUMN
-- legacy_public_id.

ALTER TABLE public.player_profiles
  ADD COLUMN IF NOT EXISTS legacy_public_id text;

CREATE UNIQUE INDEX IF NOT EXISTS player_profiles_legacy_public_id_key
  ON public.player_profiles (legacy_public_id)
  WHERE legacy_public_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.new_player_public_id()
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path TO ''
AS $$
DECLARE
  _alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  _hex text;
  _candidate text;
  _i int;
BEGIN
  -- Serialises id generation inside the calling transaction (released at commit/rollback).
  PERFORM pg_advisory_xact_lock(hashtextextended('player_profiles.public_id', 0));
  LOOP
    _hex := replace(gen_random_uuid()::text, '-', '');
    _candidate := '';
    FOR _i IN 0..5 LOOP
      _candidate := _candidate || substr(
        _alphabet,
        1 + (('x' || substr(_hex, 1 + _i * 2, 2))::bit(8)::int % 32),
        1
      );
    END LOOP;
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.player_profiles p
       WHERE p.public_id = _candidate OR p.legacy_public_id = _candidate
    );
  END LOOP;
  RETURN _candidate;
END;
$$;

REVOKE ALL ON FUNCTION public.new_player_public_id() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.player_profiles DROP CONSTRAINT IF EXISTS player_profiles_public_id_format;

-- Move every old-format id (runs as the migration role: auth.uid() is NULL, the guard allows it).
UPDATE public.player_profiles
   SET legacy_public_id = public_id
 WHERE public_id ~ '^[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$'
   AND legacy_public_id IS NULL;

DO $$
DECLARE
  _r record;
BEGIN
  FOR _r IN
    SELECT id FROM public.player_profiles WHERE public_id !~ '^[2-9A-HJ-NP-Z]{6}$'
  LOOP
    UPDATE public.player_profiles SET public_id = public.new_player_public_id() WHERE id = _r.id;
  END LOOP;
END $$;

ALTER TABLE public.player_profiles
  ADD CONSTRAINT player_profiles_public_id_format
  CHECK (public_id ~ '^[2-9A-HJ-NP-Z]{6}$');

COMMENT ON COLUMN public.player_profiles.public_id IS
  'Mission 2: shareable public id (6 chars, 2-9 A-Z without I/O, random, unique, immutable for clients).';
COMMENT ON COLUMN public.player_profiles.legacy_public_id IS
  'Mission 2: the previous XXXXX-XXXXX id, kept so old /p/ links redirect to public_id.';
