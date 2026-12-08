-- CS2 PRO TIMES — T5 Team Finder (plan §6; governance §2, §7). ADDITIVE ONLY.
--   team_player_preferences   the player's "looking for team" (LFT) profile
--   team_recruitment_listings one listing per team (openings, roles, level range, schedule, instructions)
--   team_applications         applications to teams, with a status workflow
-- Accepting an application issues a targeted invite (team_invites, channel public_id) that the
-- player accepts with consent — joining always goes through team_join_from_invite (T2).
-- Levels use the CS2 PRO Score value (0–100) as computed by pro-score-v1; no new scale is created.
-- Rollback: DROP FUNCTION the RPCs at the end; DROP TABLE team_applications,
--           team_recruitment_listings, team_player_preferences.

CREATE TABLE IF NOT EXISTS public.team_player_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'unavailable'
    CHECK (status IN ('looking','open_to_offers','unavailable','tryout')),
  title text NOT NULL DEFAULT '' CHECK (char_length(title) <= 80),
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 1000),
  primary_role text NULL CHECK (primary_role IS NULL OR primary_role IN
    ('igl','awp','entry','support','lurker','anchor','rifle','coach')),
  secondary_roles text[] NOT NULL DEFAULT '{}' CHECK (cardinality(secondary_roles) <= 4 AND secondary_roles <@
    ARRAY['igl','awp','entry','support','lurker','anchor','rifle','coach']::text[]),
  maps text[] NOT NULL DEFAULT '{}' CHECK (cardinality(maps) <= 10),
  languages text[] NOT NULL DEFAULT '{}' CHECK (cardinality(languages) <= 5),
  region text NULL CHECK (region IS NULL OR region ~ '^[a-z_]{2,24}$'),
  country text NULL CHECK (country IS NULL OR country ~ '^[A-Z]{2}$'),
  days smallint[] NOT NULL DEFAULT '{}' CHECK (days <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
  periods text[] NOT NULL DEFAULT '{}' CHECK (periods <@ ARRAY['morning','afternoon','night','late']::text[]),
  goal text NULL CHECK (goal IS NULL OR goal IN ('casual','competitive','semi_pro')),
  experience text NOT NULL DEFAULT '' CHECK (char_length(experience) <= 500),
  wants_starter boolean NOT NULL DEFAULT true,
  wants_substitute boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_player_preferences_status_idx
  ON public.team_player_preferences (status) WHERE status IN ('looking','open_to_offers');

CREATE TABLE IF NOT EXISTS public.team_recruitment_listings (
  team_id uuid PRIMARY KEY REFERENCES public.teams(id) ON DELETE CASCADE,
  roles text[] NOT NULL DEFAULT '{}' CHECK (cardinality(roles) <= 9 AND roles <@
    ARRAY['igl','awp','entry','support','lurker','anchor','rifle','coach']::text[]),
  starter_slots smallint NOT NULL DEFAULT 0 CHECK (starter_slots BETWEEN 0 AND 5),
  substitute_slots smallint NOT NULL DEFAULT 0 CHECK (substitute_slots BETWEEN 0 AND 2),
  coach_slot boolean NOT NULL DEFAULT false,
  score_min smallint NULL CHECK (score_min IS NULL OR score_min BETWEEN 0 AND 100),
  score_max smallint NULL CHECK (score_max IS NULL OR score_max BETWEEN 0 AND 100),
  languages text[] NOT NULL DEFAULT '{}' CHECK (cardinality(languages) <= 5),
  maps text[] NOT NULL DEFAULT '{}' CHECK (cardinality(maps) <= 10),
  days smallint[] NOT NULL DEFAULT '{}' CHECK (days <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
  periods text[] NOT NULL DEFAULT '{}' CHECK (periods <@ ARRAY['morning','afternoon','night','late']::text[]),
  requirements text NOT NULL DEFAULT '' CHECK (char_length(requirements) <= 1000),
  instructions text NOT NULL DEFAULT '' CHECK (char_length(instructions) <= 1000),
  updated_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (score_min IS NULL OR score_max IS NULL OR score_min <= score_max)
);

CREATE TABLE IF NOT EXISTS public.team_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  applicant_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('igl','awp','entry','support','lurker','anchor','rifle','coach')),
  message text NOT NULL CHECK (char_length(btrim(message)) BETWEEN 10 AND 2000),
  experience text NOT NULL DEFAULT '' CHECK (char_length(experience) <= 1000),
  days smallint[] NOT NULL DEFAULT '{}' CHECK (days <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
  periods text[] NOT NULL DEFAULT '{}' CHECK (periods <@ ARRAY['morning','afternoon','night','late']::text[]),
  maps text[] NOT NULL DEFAULT '{}' CHECK (cardinality(maps) <= 10),
  goals text NOT NULL DEFAULT '' CHECK (char_length(goals) <= 500),
  extra text NOT NULL DEFAULT '' CHECK (char_length(extra) <= 1000),
  status text NOT NULL DEFAULT 'sent' CHECK (status IN
    ('sent','viewed','in_review','tryout_invited','accepted','rejected','cancelled','expired')),
  decision_note text NULL CHECK (decision_note IS NULL OR char_length(decision_note) <= 500),
  decided_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  invite_id uuid NULL REFERENCES public.team_invites(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '15 days',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS team_applications_one_open_idx ON public.team_applications (team_id, applicant_user_id)
  WHERE status IN ('sent','viewed','in_review','tryout_invited');
CREATE INDEX IF NOT EXISTS team_applications_team_idx ON public.team_applications (team_id, created_at DESC);
CREATE INDEX IF NOT EXISTS team_applications_applicant_idx ON public.team_applications (applicant_user_id, created_at DESC);

ALTER TABLE public.team_player_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_recruitment_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_applications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_player_preferences, public.team_recruitment_listings, public.team_applications
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.team_player_preferences, public.team_recruitment_listings, public.team_applications
  TO authenticated;
GRANT ALL ON public.team_player_preferences, public.team_recruitment_listings, public.team_applications
  TO service_role;

-- own LFT profile only (the finder lists others through a server-side whitelist)
CREATE POLICY team_player_preferences_own ON public.team_player_preferences FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin_master(auth.uid()));
CREATE POLICY team_recruitment_listings_read ON public.team_recruitment_listings FOR SELECT TO authenticated
  USING (public.is_team_member(team_id) OR public.is_admin_master(auth.uid()));
CREATE POLICY team_applications_read ON public.team_applications FOR SELECT TO authenticated
  USING (applicant_user_id = auth.uid() OR public.team_can(team_id, 'manage_applications')
         OR public.is_admin_master(auth.uid()));

CREATE OR REPLACE FUNCTION public.upsert_my_lft_profile(_p jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.player_profiles WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'TEAM_PROFILE_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  -- being listed requires the individual public profile (plan §6.1)
  IF coalesce(_p->>'status','unavailable') IN ('looking','open_to_offers')
     AND NOT EXISTS (SELECT 1 FROM public.player_profiles WHERE user_id = auth.uid() AND public_profile) THEN
    RAISE EXCEPTION 'TEAM_PUBLIC_PROFILE_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.team_player_preferences AS p (user_id, status, title, bio, primary_role, secondary_roles,
    maps, languages, region, country, days, periods, goal, experience, wants_starter, wants_substitute, updated_at)
  VALUES (auth.uid(), coalesce(_p->>'status','unavailable'), coalesce(_p->>'title',''), coalesce(_p->>'bio',''),
    nullif(_p->>'primary_role',''),
    coalesce(ARRAY(SELECT jsonb_array_elements_text(_p->'secondary_roles')), '{}'),
    coalesce(ARRAY(SELECT jsonb_array_elements_text(_p->'maps')), '{}'),
    coalesce(ARRAY(SELECT jsonb_array_elements_text(_p->'languages')), '{}'),
    nullif(_p->>'region',''), nullif(_p->>'country',''),
    coalesce(ARRAY(SELECT (jsonb_array_elements_text(_p->'days'))::smallint), '{}'),
    coalesce(ARRAY(SELECT jsonb_array_elements_text(_p->'periods')), '{}'),
    nullif(_p->>'goal',''), coalesce(_p->>'experience',''),
    coalesce((_p->>'wants_starter')::boolean, true), coalesce((_p->>'wants_substitute')::boolean, false), now())
  ON CONFLICT (user_id) DO UPDATE SET status = EXCLUDED.status, title = EXCLUDED.title, bio = EXCLUDED.bio,
    primary_role = EXCLUDED.primary_role, secondary_roles = EXCLUDED.secondary_roles, maps = EXCLUDED.maps,
    languages = EXCLUDED.languages, region = EXCLUDED.region, country = EXCLUDED.country, days = EXCLUDED.days,
    periods = EXCLUDED.periods, goal = EXCLUDED.goal, experience = EXCLUDED.experience,
    wants_starter = EXCLUDED.wants_starter, wants_substitute = EXCLUDED.wants_substitute, updated_at = now();
END $$;

-- owner or `publish_listing`: listing content + recruiting on/off (never while blocked/suspended,
-- never "on" with a full starting five unless substitute/coach slots are offered)
CREATE OR REPLACE FUNCTION public.set_team_recruitment(_team_id uuid, _recruiting boolean, _l jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams; _starters int;
BEGIN
  SELECT * INTO _t FROM public.teams WHERE id = _team_id FOR UPDATE;
  IF NOT FOUND OR NOT public.team_can(_team_id, 'publish_listing') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF _t.status <> 'active' THEN RAISE EXCEPTION 'TEAM_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
  IF _recruiting AND _t.recruiting_blocked THEN RAISE EXCEPTION 'TEAM_RECRUITING_BLOCKED' USING ERRCODE = 'P0001'; END IF;
  SELECT count(*) INTO _starters FROM public.team_members
   WHERE team_id = _team_id AND left_at IS NULL AND roster_type = 'starter';
  INSERT INTO public.team_recruitment_listings AS l (team_id, roles, starter_slots, substitute_slots, coach_slot,
    score_min, score_max, languages, maps, days, periods, requirements, instructions, updated_by, updated_at)
  VALUES (_team_id,
    coalesce(ARRAY(SELECT jsonb_array_elements_text(_l->'roles')), '{}'),
    least(coalesce((_l->>'starter_slots')::smallint, 0), greatest(0, 5 - _starters))::smallint,
    coalesce((_l->>'substitute_slots')::smallint, 0), coalesce((_l->>'coach_slot')::boolean, false),
    (_l->>'score_min')::smallint, (_l->>'score_max')::smallint,
    coalesce(ARRAY(SELECT jsonb_array_elements_text(_l->'languages')), '{}'),
    coalesce(ARRAY(SELECT jsonb_array_elements_text(_l->'maps')), '{}'),
    coalesce(ARRAY(SELECT (jsonb_array_elements_text(_l->'days'))::smallint), '{}'),
    coalesce(ARRAY(SELECT jsonb_array_elements_text(_l->'periods')), '{}'),
    coalesce(_l->>'requirements',''), coalesce(_l->>'instructions',''), auth.uid(), now())
  ON CONFLICT (team_id) DO UPDATE SET roles = EXCLUDED.roles, starter_slots = EXCLUDED.starter_slots,
    substitute_slots = EXCLUDED.substitute_slots, coach_slot = EXCLUDED.coach_slot,
    score_min = EXCLUDED.score_min, score_max = EXCLUDED.score_max, languages = EXCLUDED.languages,
    maps = EXCLUDED.maps, days = EXCLUDED.days, periods = EXCLUDED.periods,
    requirements = EXCLUDED.requirements, instructions = EXCLUDED.instructions,
    updated_by = auth.uid(), updated_at = now();
  IF _recruiting AND NOT EXISTS (SELECT 1 FROM public.team_recruitment_listings
      WHERE team_id = _team_id AND (starter_slots > 0 OR substitute_slots > 0 OR coach_slot)) THEN
    RAISE EXCEPTION 'TEAM_NO_OPENINGS' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.teams SET recruiting = _recruiting, updated_at = now(), last_activity_at = now()
   WHERE id = _team_id;
END $$;

CREATE OR REPLACE FUNCTION public.apply_to_team(_team_id uuid, _a jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams; _id uuid; _open int;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.player_profiles WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'TEAM_PROFILE_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF public.my_active_team() IS NOT NULL THEN RAISE EXCEPTION 'TEAM_ALREADY_MEMBER' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO _t FROM public.teams WHERE id = _team_id;
  IF NOT FOUND OR _t.status <> 'active' OR NOT _t.is_public OR _t.publish_blocked
     OR NOT _t.recruiting OR _t.recruiting_blocked THEN
    RAISE EXCEPTION 'TEAM_NOT_RECRUITING' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.team_applications SET status = 'expired', updated_at = now()
   WHERE applicant_user_id = auth.uid() AND status IN ('sent','viewed','in_review') AND expires_at <= now();
  SELECT count(*) INTO _open FROM public.team_applications
   WHERE applicant_user_id = auth.uid() AND status IN ('sent','viewed','in_review','tryout_invited');
  IF _open >= 10 THEN RAISE EXCEPTION 'TEAM_APPLICATION_LIMIT' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.team_applications (team_id, applicant_user_id, role, message, experience, days, periods,
    maps, goals, extra)
  VALUES (_team_id, auth.uid(), _a->>'role', btrim(coalesce(_a->>'message','')), coalesce(_a->>'experience',''),
    coalesce(ARRAY(SELECT (jsonb_array_elements_text(_a->'days'))::smallint), '{}'),
    coalesce(ARRAY(SELECT jsonb_array_elements_text(_a->'periods')), '{}'),
    coalesce(ARRAY(SELECT jsonb_array_elements_text(_a->'maps')), '{}'),
    coalesce(_a->>'goals',''), coalesce(_a->>'extra',''))
  RETURNING id INTO _id;
  RETURN _id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'TEAM_APPLICATION_ALREADY_OPEN' USING ERRCODE = 'P0001';
END $$;

CREATE OR REPLACE FUNCTION public.cancel_team_application(_application_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.team_applications SET status = 'cancelled', updated_at = now()
   WHERE id = _application_id AND applicant_user_id = auth.uid()
     AND status IN ('sent','viewed','in_review','tryout_invited');
  IF NOT FOUND THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
END $$;

-- team side: viewed / in_review / tryout_invited / rejected / accepted (accept issues an invite)
CREATE OR REPLACE FUNCTION public.decide_team_application(_application_id uuid, _status text, _note text)
RETURNS public.team_applications LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _a public.team_applications; _inv uuid;
BEGIN
  SELECT * INTO _a FROM public.team_applications WHERE id = _application_id FOR UPDATE;
  IF NOT FOUND OR NOT public.team_can(_a.team_id, 'manage_applications') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF _status NOT IN ('viewed','in_review','tryout_invited','rejected','accepted') THEN
    RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023';
  END IF;
  IF _a.status NOT IN ('sent','viewed','in_review','tryout_invited') THEN
    RAISE EXCEPTION 'TEAM_APPLICATION_CLOSED' USING ERRCODE = 'P0001';
  END IF;
  IF _a.expires_at <= now() AND _status <> 'rejected' THEN
    UPDATE public.team_applications SET status = 'expired', updated_at = now() WHERE id = _a.id;
    RAISE EXCEPTION 'TEAM_APPLICATION_CLOSED' USING ERRCODE = 'P0001';
  END IF;
  IF _status = 'accepted' THEN
    IF NOT EXISTS (SELECT 1 FROM public.teams WHERE id = _a.team_id AND status = 'active') THEN
      RAISE EXCEPTION 'TEAM_NOT_ACTIVE' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.team_invites (team_id, invited_by, channel, target_user_id, intended_role)
    VALUES (_a.team_id, auth.uid(), 'public_id', _a.applicant_user_id,
            CASE WHEN _a.role = 'coach' THEN 'coach' ELSE 'player' END)
    ON CONFLICT DO NOTHING
    RETURNING id INTO _inv;
  END IF;
  UPDATE public.team_applications SET status = _status, decision_note = nullif(btrim(_note), ''),
         decided_by = auth.uid(), invite_id = coalesce(_inv, invite_id), updated_at = now()
   WHERE id = _a.id RETURNING * INTO _a;
  RETURN _a;
END $$;

DO $$
DECLARE _f text;
BEGIN
  FOREACH _f IN ARRAY ARRAY['public.upsert_my_lft_profile(jsonb)',
    'public.set_team_recruitment(uuid, boolean, jsonb)', 'public.apply_to_team(uuid, jsonb)',
    'public.cancel_team_application(uuid)', 'public.decide_team_application(uuid, text, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', _f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', _f);
  END LOOP;
END $$;
