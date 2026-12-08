-- CS2 PRO TIMES — T1 foundation (docs/team/TEAM_IMPLEMENTATION_PLAN.md §3–4, §8;
-- docs/team/TEAM_DATA_GOVERNANCE.md). ADDITIVE ONLY: new tables, helpers and RPCs. No existing
-- table, function, policy, canonical object or pipeline object is changed.
--
-- Model:
--   team_feature_requests  activation request -> admin master decision (approve / reject / changes)
--   teams                  the team (slug immutable, status active | suspended | archived)
--   team_members           membership (admin role owner|coach|player, roster starter|substitute|staff,
--                          sport roles, delegable permissions, consent, public visibility)
--   team_roster_history    every roster change (lineup in force at a date)
--   team_admin_events      audit trail of admin master and owner core actions
--
-- Security: RLS on every table; NO insert/update/delete grant to authenticated (writes only through
-- SECURITY DEFINER RPCs that check role, permission, team state and limits); nothing for anon.
--
-- Rollback (loses only Times data):
--   DROP FUNCTION IF EXISTS public.team_* , public.request_team_activation, ... (see list at the end);
--   DROP TABLE IF EXISTS public.team_admin_events, public.team_roster_history, public.team_members,
--     public.teams, public.team_feature_requests CASCADE;

-- 0 ─ constants ──────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.team_consent_version()
RETURNS smallint LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 1::smallint $$;

-- 1 ─ activation requests ────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.team_feature_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  team_name text NOT NULL CHECK (char_length(btrim(team_name)) BETWEEN 3 AND 32),
  team_tag text NULL CHECK (team_tag IS NULL OR team_tag ~ '^[A-Za-z0-9]{2,5}$'),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  region text NULL CHECK (region IS NULL OR region ~ '^[a-z_]{2,24}$'),
  country text NULL CHECK (country IS NULL OR country ~ '^[A-Z]{2}$'),
  languages text[] NOT NULL DEFAULT '{}' CHECK (cardinality(languages) <= 5),
  competitive_goal text NULL CHECK (competitive_goal IS NULL OR competitive_goal IN ('casual','competitive','semi_pro')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected','changes_requested','cancelled','consumed')),
  decision_reason text NULL CHECK (decision_reason IS NULL OR char_length(decision_reason) <= 500),
  decided_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at timestamptz NULL,
  team_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- one open request (pending / changes_requested / approved-not-yet-used) per user
CREATE UNIQUE INDEX IF NOT EXISTS team_feature_requests_one_open_idx
  ON public.team_feature_requests (user_id)
  WHERE status IN ('pending','changes_requested','approved');
CREATE INDEX IF NOT EXISTS team_feature_requests_status_idx
  ON public.team_feature_requests (status, created_at DESC);

-- 2 ─ teams ──────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 3 AND 32),
  name_normalized text NOT NULL,
  tag text NULL CHECK (tag IS NULL OR tag ~ '^[A-Za-z0-9]{2,5}$'),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  coach_mode text NOT NULL DEFAULT 'none' CHECK (coach_mode IN ('none','dedicated','player')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','archived')),
  is_public boolean NOT NULL DEFAULT false,
  recruiting boolean NOT NULL DEFAULT false,
  publish_blocked boolean NOT NULL DEFAULT false,
  recruiting_blocked boolean NOT NULL DEFAULT false,
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  history text NOT NULL DEFAULT '' CHECK (char_length(history) <= 2000),
  goals text NOT NULL DEFAULT '' CHECK (char_length(goals) <= 1000),
  region text NULL CHECK (region IS NULL OR region ~ '^[a-z_]{2,24}$'),
  country text NULL CHECK (country IS NULL OR country ~ '^[A-Z]{2}$'),
  languages text[] NOT NULL DEFAULT '{}' CHECK (cardinality(languages) <= 5),
  team_type text NULL CHECK (team_type IS NULL OR team_type IN ('casual','competitive','semi_pro')),
  logo_path text NULL CHECK (logo_path IS NULL OR char_length(logo_path) <= 200),
  banner_path text NULL CHECK (banner_path IS NULL OR char_length(banner_path) <= 200),
  contact jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(contact) = 'object' AND pg_column_size(contact) <= 4096),
  request_id uuid NULL REFERENCES public.team_feature_requests(id) ON DELETE SET NULL,
  suspended_at timestamptz NULL,
  suspended_reason text NULL CHECK (suspended_reason IS NULL OR char_length(suspended_reason) <= 500),
  archived_at timestamptz NULL,
  purge_after timestamptz NULL,
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- official name unique among live teams (case/accents-insensitive)
CREATE UNIQUE INDEX IF NOT EXISTS teams_name_live_idx
  ON public.teams (name_normalized) WHERE status IN ('active','suspended');
CREATE INDEX IF NOT EXISTS teams_status_idx ON public.teams (status, created_at DESC);

ALTER TABLE public.team_feature_requests
  ADD CONSTRAINT team_feature_requests_team_fk
  FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE SET NULL;

-- 3 ─ members ────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.team_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  player_id uuid NULL REFERENCES public.player_profiles(id) ON DELETE SET NULL,
  admin_role text NOT NULL CHECK (admin_role IN ('owner','coach','player')),
  roster_type text NOT NULL CHECK (roster_type IN ('starter','substitute','staff')),
  is_coach boolean NOT NULL DEFAULT false,
  sport_roles text[] NOT NULL DEFAULT '{}'
    CHECK (sport_roles <@ ARRAY['igl','captain','awp','entry','support','lurker','anchor','rifle']::text[]),
  slot smallint NULL CHECK (slot IS NULL OR slot BETWEEN 1 AND 7),
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(permissions) = 'object'),
  show_publicly boolean NOT NULL DEFAULT true,
  fanout_opt_out boolean NOT NULL DEFAULT false,
  consented_at timestamptz NOT NULL,
  consent_version smallint NOT NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz NULL,
  left_reason text NULL CHECK (left_reason IS NULL OR left_reason IN ('left','removed','team_archived','ownership_lost')),
  -- a dedicated coach is staff; players are starters or substitutes
  CHECK ((admin_role = 'coach') = (roster_type = 'staff'))
);
CREATE UNIQUE INDEX IF NOT EXISTS team_members_one_active_team_idx
  ON public.team_members (user_id) WHERE left_at IS NULL;
CREATE INDEX IF NOT EXISTS team_members_team_idx ON public.team_members (team_id) WHERE left_at IS NULL;

-- 4 ─ roster history & admin audit ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.team_roster_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.team_members(id) ON DELETE CASCADE,
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  event text NOT NULL CHECK (event IN ('joined','left','removed','role_changed','roster_changed',
                                       'sport_roles_changed','ownership_received','ownership_transferred',
                                       'team_archived')),
  admin_role text NOT NULL,
  roster_type text NOT NULL,
  is_coach boolean NOT NULL,
  sport_roles text[] NOT NULL,
  actor_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_roster_history_team_idx ON public.team_roster_history (team_id, at);

CREATE TABLE IF NOT EXISTS public.team_admin_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  team_id uuid NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  request_id uuid NULL REFERENCES public.team_feature_requests(id) ON DELETE CASCADE,
  actor_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_kind text NOT NULL CHECK (actor_kind IN ('admin_master','owner','system')),
  action text NOT NULL CHECK (char_length(action) <= 48),
  reason text NULL CHECK (reason IS NULL OR char_length(reason) <= 500),
  before jsonb NULL,
  after jsonb NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_admin_events_team_idx ON public.team_admin_events (team_id, at DESC);
CREATE INDEX IF NOT EXISTS team_admin_events_request_idx ON public.team_admin_events (request_id, at DESC);

-- 5 ─ helpers ────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.team_normalize_name(_name text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT regexp_replace(
           lower(translate(btrim(_name),
             'ÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñÝýÿ',
             'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNnYyy')),
           '\s+', ' ', 'g')
$$;

CREATE OR REPLACE FUNCTION public.team_slugify(_name text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT nullif(btrim(regexp_replace(regexp_replace(public.team_normalize_name(_name),
           '[^a-z0-9]+', '-', 'g'), '-{2,}', '-', 'g'), '-'), '')
$$;

-- unique, immutable slug; reserved words and collisions get a numeric suffix
CREATE OR REPLACE FUNCTION public.team_unique_slug(_name text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _base text := left(coalesce(public.team_slugify(_name), 'team'), 40);
  _candidate text;
  _n int := 1;
BEGIN
  _base := btrim(_base, '-');
  IF char_length(_base) < 3 THEN _base := 'team-' || _base; END IF;
  IF _base IN ('compare','new','admin','api','teams','team','settings','invite','activate') THEN
    _base := _base || '-team';
  END IF;
  _candidate := _base;
  WHILE EXISTS (SELECT 1 FROM public.teams WHERE slug = _candidate) LOOP
    _n := _n + 1;
    _candidate := _base || '-' || _n;
  END LOOP;
  RETURN _candidate;
END $$;

CREATE OR REPLACE FUNCTION public.my_active_team()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.team_id FROM public.team_members m
   WHERE m.user_id = auth.uid() AND m.left_at IS NULL LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.is_team_member(_team_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.team_members m
                  WHERE m.team_id = _team_id AND m.user_id = auth.uid() AND m.left_at IS NULL)
$$;

CREATE OR REPLACE FUNCTION public.team_member_role(_team_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.admin_role FROM public.team_members m
   WHERE m.team_id = _team_id AND m.user_id = auth.uid() AND m.left_at IS NULL LIMIT 1
$$;

-- owner can everything; others only what the owner delegated (permissions->>perm = 'true')
CREATE OR REPLACE FUNCTION public.team_can(_team_id uuid, _permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.team_members m
     WHERE m.team_id = _team_id AND m.user_id = auth.uid() AND m.left_at IS NULL
       AND (m.admin_role = 'owner' OR coalesce((m.permissions ->> _permission)::boolean, false))
  )
$$;

CREATE OR REPLACE FUNCTION public.team_log_roster(_member public.team_members, _event text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.team_roster_history
    (team_id, member_id, user_id, event, admin_role, roster_type, is_coach, sport_roles, actor_user_id)
  VALUES (_member.team_id, _member.id, _member.user_id, _event, _member.admin_role,
          _member.roster_type, _member.is_coach, _member.sport_roles, auth.uid())
$$;

CREATE OR REPLACE FUNCTION public.team_log_admin(
  _team_id uuid, _request_id uuid, _actor_kind text, _action text, _reason text, _before jsonb, _after jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.team_admin_events (team_id, request_id, actor_user_id, actor_kind, action, reason, before, after)
  VALUES (_team_id, _request_id, auth.uid(), _actor_kind, _action, _reason, _before, _after)
$$;

CREATE OR REPLACE FUNCTION public.team_require_admin_master()
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin_master(auth.uid()) THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
END $$;

-- the caller must be the owner of an ACTIVE team; returns the team row (locked)
CREATE OR REPLACE FUNCTION public.team_require_owner(_team_id uuid)
RETURNS public.teams LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams;
BEGIN
  SELECT * INTO _t FROM public.teams WHERE id = _team_id FOR UPDATE;
  IF NOT FOUND OR _t.owner_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF _t.status <> 'active' THEN
    RAISE EXCEPTION 'TEAM_NOT_ACTIVE' USING ERRCODE = 'P0001';
  END IF;
  RETURN _t;
END $$;

-- 6 ─ activation request RPCs ────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.request_team_activation(
  _team_name text, _team_tag text, _description text, _region text, _country text,
  _languages text[], _competitive_goal text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.player_profiles WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'TEAM_PROFILE_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF public.my_active_team() IS NOT NULL THEN
    RAISE EXCEPTION 'TEAM_ALREADY_MEMBER' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.teams
              WHERE name_normalized = public.team_normalize_name(_team_name)
                AND status IN ('active','suspended')) THEN
    RAISE EXCEPTION 'TEAM_NAME_TAKEN' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.team_feature_requests
    (user_id, team_name, team_tag, description, region, country, languages, competitive_goal)
  VALUES (auth.uid(), btrim(_team_name), nullif(btrim(_team_tag), ''), coalesce(_description, ''),
          _region, _country, coalesce(_languages, '{}'), _competitive_goal)
  RETURNING id INTO _id;
  PERFORM public.team_log_admin(NULL, _id, 'owner', 'request_created', NULL, NULL,
    jsonb_build_object('team_name', btrim(_team_name)));
  RETURN _id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'TEAM_REQUEST_ALREADY_OPEN' USING ERRCODE = 'P0001';
END $$;

-- resubmit after changes_requested (same row, back to pending)
CREATE OR REPLACE FUNCTION public.update_team_activation_request(
  _request_id uuid, _team_name text, _team_tag text, _description text, _region text,
  _country text, _languages text[], _competitive_goal text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.team_feature_requests;
BEGIN
  SELECT * INTO _r FROM public.team_feature_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND OR _r.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF _r.status NOT IN ('pending','changes_requested') THEN
    RAISE EXCEPTION 'TEAM_REQUEST_NOT_EDITABLE' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.team_feature_requests SET
    team_name = btrim(_team_name), team_tag = nullif(btrim(_team_tag), ''),
    description = coalesce(_description, ''), region = _region, country = _country,
    languages = coalesce(_languages, '{}'), competitive_goal = _competitive_goal,
    status = 'pending', updated_at = now()
  WHERE id = _request_id;
  PERFORM public.team_log_admin(NULL, _request_id, 'owner', 'request_resubmitted', NULL, NULL, NULL);
END $$;

CREATE OR REPLACE FUNCTION public.cancel_team_activation_request(_request_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.team_feature_requests SET status = 'cancelled', updated_at = now()
   WHERE id = _request_id AND user_id = auth.uid()
     AND status IN ('pending','changes_requested','approved');
  IF NOT FOUND THEN RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  PERFORM public.team_log_admin(NULL, _request_id, 'owner', 'request_cancelled', NULL, NULL, NULL);
END $$;

-- admin master decision: approve | reject | changes_requested
CREATE OR REPLACE FUNCTION public.admin_decide_team_request(
  _request_id uuid, _decision text, _reason text)
RETURNS public.team_feature_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.team_feature_requests; _new text;
BEGIN
  PERFORM public.team_require_admin_master();
  _new := CASE _decision WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected'
                         WHEN 'changes' THEN 'changes_requested' ELSE NULL END;
  IF _new IS NULL THEN RAISE EXCEPTION 'TEAM_BAD_DECISION' USING ERRCODE = '22023'; END IF;
  IF _new <> 'approved' AND coalesce(btrim(_reason), '') = '' THEN
    RAISE EXCEPTION 'TEAM_REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO _r FROM public.team_feature_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TEAM_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF _r.status <> 'pending' THEN RAISE EXCEPTION 'TEAM_REQUEST_NOT_PENDING' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.team_feature_requests SET status = _new, decision_reason = nullif(btrim(_reason), ''),
         decided_by = auth.uid(), decided_at = now(), updated_at = now()
   WHERE id = _request_id RETURNING * INTO _r;
  PERFORM public.team_log_admin(NULL, _request_id, 'admin_master', 'request_' || _new, _reason,
    jsonb_build_object('status','pending'), jsonb_build_object('status', _new));
  RETURN _r;
END $$;

-- 7 ─ team creation from an approved request ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.create_team_from_request(
  _request_id uuid, _name text, _tag text, _coach_mode text, _sport_roles text[], _consent_version smallint)
RETURNS public.teams LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.team_feature_requests; _t public.teams; _m public.team_members; _player uuid;
BEGIN
  SELECT * INTO _r FROM public.team_feature_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND OR _r.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF _r.status <> 'approved' THEN RAISE EXCEPTION 'TEAM_REQUEST_NOT_APPROVED' USING ERRCODE = 'P0001'; END IF;
  IF _consent_version IS DISTINCT FROM public.team_consent_version() THEN
    RAISE EXCEPTION 'TEAM_CONSENT_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF public.my_active_team() IS NOT NULL THEN RAISE EXCEPTION 'TEAM_ALREADY_MEMBER' USING ERRCODE = 'P0001'; END IF;
  IF _coach_mode NOT IN ('none','dedicated','player') THEN
    RAISE EXCEPTION 'TEAM_BAD_COACH_MODE' USING ERRCODE = '22023';
  END IF;
  SELECT id INTO _player FROM public.player_profiles WHERE user_id = auth.uid();
  IF _player IS NULL THEN RAISE EXCEPTION 'TEAM_PROFILE_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM public.teams WHERE name_normalized = public.team_normalize_name(_name)
                                          AND status IN ('active','suspended')) THEN
    RAISE EXCEPTION 'TEAM_NAME_TAKEN' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.teams (slug, name, name_normalized, tag, owner_user_id, coach_mode, region, country,
                            languages, team_type, description, request_id)
  VALUES (public.team_unique_slug(_name), btrim(_name), public.team_normalize_name(_name),
          nullif(btrim(_tag), ''), auth.uid(), _coach_mode, _r.region, _r.country, _r.languages,
          _r.competitive_goal, _r.description, _r.id)
  RETURNING * INTO _t;

  INSERT INTO public.team_members (team_id, user_id, player_id, admin_role, roster_type, is_coach,
                                   sport_roles, slot, consented_at, consent_version)
  VALUES (_t.id, auth.uid(), _player, 'owner', 'starter', false,
          coalesce(_sport_roles, '{}'), 1, now(), _consent_version)
  RETURNING * INTO _m;
  PERFORM public.team_log_roster(_m, 'joined');

  UPDATE public.team_feature_requests SET status = 'consumed', team_id = _t.id, updated_at = now()
   WHERE id = _r.id;
  PERFORM public.team_log_admin(_t.id, _r.id, 'owner', 'team_created', NULL, NULL,
    jsonb_build_object('slug', _t.slug, 'name', _t.name));
  RETURN _t;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'TEAM_NAME_TAKEN' USING ERRCODE = 'P0001';
END $$;

-- 8 ─ owner core settings ────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.rename_team(_team_id uuid, _name text, _tag text)
RETURNS public.teams LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams; _before jsonb;
BEGIN
  _t := public.team_require_owner(_team_id);
  _before := jsonb_build_object('name', _t.name, 'tag', _t.tag);
  IF char_length(btrim(_name)) NOT BETWEEN 3 AND 32 THEN RAISE EXCEPTION 'TEAM_BAD_NAME' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.teams WHERE id <> _team_id AND status IN ('active','suspended')
                AND name_normalized = public.team_normalize_name(_name)) THEN
    RAISE EXCEPTION 'TEAM_NAME_TAKEN' USING ERRCODE = 'P0001';
  END IF;
  -- the slug is IMMUTABLE: renaming never changes the public URL
  UPDATE public.teams SET name = btrim(_name), name_normalized = public.team_normalize_name(_name),
         tag = nullif(btrim(_tag), ''), updated_at = now(), last_activity_at = now()
   WHERE id = _team_id RETURNING * INTO _t;
  PERFORM public.team_log_admin(_team_id, NULL, 'owner', 'team_renamed', NULL, _before,
    jsonb_build_object('name', _t.name, 'tag', _t.tag));
  RETURN _t;
END $$;

CREATE OR REPLACE FUNCTION public.set_team_coach_mode(_team_id uuid, _coach_mode text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams;
BEGIN
  _t := public.team_require_owner(_team_id);
  IF _coach_mode NOT IN ('none','dedicated','player') THEN
    RAISE EXCEPTION 'TEAM_BAD_COACH_MODE' USING ERRCODE = '22023';
  END IF;
  IF _coach_mode <> 'dedicated' AND EXISTS (SELECT 1 FROM public.team_members
       WHERE team_id = _team_id AND left_at IS NULL AND admin_role = 'coach') THEN
    RAISE EXCEPTION 'TEAM_DEDICATED_COACH_PRESENT' USING ERRCODE = 'P0001';
  END IF;
  IF _coach_mode <> 'player' THEN
    UPDATE public.team_members SET is_coach = false WHERE team_id = _team_id AND left_at IS NULL AND is_coach;
  END IF;
  UPDATE public.teams SET coach_mode = _coach_mode, updated_at = now() WHERE id = _team_id;
  PERFORM public.team_log_admin(_team_id, NULL, 'owner', 'coach_mode_set', NULL,
    jsonb_build_object('coach_mode', _t.coach_mode), jsonb_build_object('coach_mode', _coach_mode));
END $$;

-- profile / contact fields of the team (public profile content; publication itself is T4)
CREATE OR REPLACE FUNCTION public.update_team_profile(
  _team_id uuid, _description text, _history text, _goals text, _region text, _country text,
  _languages text[], _team_type text, _contact jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.team_require_owner(_team_id);
  UPDATE public.teams SET description = coalesce(_description, ''), history = coalesce(_history, ''),
         goals = coalesce(_goals, ''), region = _region, country = _country,
         languages = coalesce(_languages, '{}'), team_type = _team_type,
         contact = coalesce(_contact, '{}'::jsonb), updated_at = now(), last_activity_at = now()
   WHERE id = _team_id;
END $$;

-- 9 ─ member management ──────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_team_member_roles(
  _member_id uuid, _roster_type text, _is_coach boolean, _sport_roles text[], _slot smallint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _m public.team_members; _t public.teams; _starters int; _subs int;
BEGIN
  SELECT * INTO _m FROM public.team_members WHERE id = _member_id AND left_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TEAM_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  _t := public.team_require_owner(_m.team_id);
  IF _m.admin_role = 'coach' THEN
    IF _roster_type <> 'staff' THEN RAISE EXCEPTION 'TEAM_COACH_IS_STAFF' USING ERRCODE = 'P0001'; END IF;
  ELSE
    IF _roster_type NOT IN ('starter','substitute') THEN RAISE EXCEPTION 'TEAM_BAD_ROSTER' USING ERRCODE = '22023'; END IF;
    SELECT count(*) FILTER (WHERE roster_type = 'starter'), count(*) FILTER (WHERE roster_type = 'substitute')
      INTO _starters, _subs FROM public.team_members
     WHERE team_id = _m.team_id AND left_at IS NULL AND id <> _m.id;
    IF _roster_type = 'starter' AND _starters >= 5 THEN RAISE EXCEPTION 'TEAM_STARTERS_FULL' USING ERRCODE = 'P0001'; END IF;
    IF _roster_type = 'substitute' AND _subs >= 2 THEN RAISE EXCEPTION 'TEAM_SUBS_FULL' USING ERRCODE = 'P0001'; END IF;
  END IF;
  IF coalesce(_is_coach, false) AND (_t.coach_mode <> 'player' OR _m.admin_role = 'coach') THEN
    RAISE EXCEPTION 'TEAM_BAD_COACH_MODE' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(_is_coach, false) THEN
    UPDATE public.team_members SET is_coach = false
     WHERE team_id = _m.team_id AND left_at IS NULL AND is_coach AND id <> _m.id;
  END IF;
  UPDATE public.team_members SET roster_type = _roster_type, is_coach = coalesce(_is_coach, false),
         sport_roles = coalesce(_sport_roles, '{}'), slot = _slot
   WHERE id = _member_id RETURNING * INTO _m;
  PERFORM public.team_log_roster(_m, 'roster_changed');
END $$;

CREATE OR REPLACE FUNCTION public.set_team_member_permissions(_member_id uuid, _permissions jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _m public.team_members; _clean jsonb := '{}'::jsonb; _k text;
BEGIN
  SELECT * INTO _m FROM public.team_members WHERE id = _member_id AND left_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TEAM_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.team_require_owner(_m.team_id);
  IF _m.admin_role = 'owner' THEN RAISE EXCEPTION 'TEAM_OWNER_HAS_ALL' USING ERRCODE = 'P0001'; END IF;
  FOREACH _k IN ARRAY ARRAY['invite','upload_demo','edit_board','manage_reviews',
                            'manage_applications','publish_listing'] LOOP
    _clean := _clean || jsonb_build_object(_k, coalesce((_permissions ->> _k)::boolean, false));
  END LOOP;
  UPDATE public.team_members SET permissions = _clean WHERE id = _member_id;
  PERFORM public.team_log_admin(_m.team_id, NULL, 'owner', 'permissions_set', NULL,
    jsonb_build_object('member', _member_id, 'permissions', _m.permissions),
    jsonb_build_object('member', _member_id, 'permissions', _clean));
END $$;

-- the member's own choices (visibility of the association, G3 opt-out)
CREATE OR REPLACE FUNCTION public.set_my_team_preferences(_show_publicly boolean, _fanout_opt_out boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.team_members SET show_publicly = coalesce(_show_publicly, show_publicly),
         fanout_opt_out = coalesce(_fanout_opt_out, fanout_opt_out)
   WHERE user_id = auth.uid() AND left_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'TEAM_NOT_MEMBER' USING ERRCODE = 'P0001'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.leave_team()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _m public.team_members;
BEGIN
  SELECT * INTO _m FROM public.team_members WHERE user_id = auth.uid() AND left_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TEAM_NOT_MEMBER' USING ERRCODE = 'P0001'; END IF;
  IF _m.admin_role = 'owner' THEN RAISE EXCEPTION 'TEAM_OWNER_MUST_TRANSFER' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.team_members SET left_at = now(), left_reason = 'left', is_coach = false
   WHERE id = _m.id RETURNING * INTO _m;
  PERFORM public.team_log_roster(_m, 'left');
END $$;

CREATE OR REPLACE FUNCTION public.remove_team_member(_member_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _m public.team_members;
BEGIN
  SELECT * INTO _m FROM public.team_members WHERE id = _member_id AND left_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TEAM_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.team_require_owner(_m.team_id);
  IF _m.admin_role = 'owner' THEN RAISE EXCEPTION 'TEAM_CANNOT_REMOVE_OWNER' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.team_members SET left_at = now(), left_reason = 'removed', is_coach = false
   WHERE id = _member_id RETURNING * INTO _m;
  PERFORM public.team_log_roster(_m, 'removed');
END $$;

CREATE OR REPLACE FUNCTION public.transfer_team_ownership(_team_id uuid, _to_member_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams; _old public.team_members; _new public.team_members;
BEGIN
  _t := public.team_require_owner(_team_id);
  SELECT * INTO _new FROM public.team_members
   WHERE id = _to_member_id AND team_id = _team_id AND left_at IS NULL FOR UPDATE;
  IF NOT FOUND OR _new.user_id = auth.uid() THEN RAISE EXCEPTION 'TEAM_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF _new.admin_role = 'coach' THEN RAISE EXCEPTION 'TEAM_OWNER_MUST_BE_PLAYER' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO _old FROM public.team_members
   WHERE team_id = _team_id AND user_id = auth.uid() AND left_at IS NULL FOR UPDATE;
  UPDATE public.team_members SET admin_role = 'player' WHERE id = _old.id RETURNING * INTO _old;
  UPDATE public.team_members SET admin_role = 'owner', permissions = '{}'::jsonb
   WHERE id = _new.id RETURNING * INTO _new;
  UPDATE public.teams SET owner_user_id = _new.user_id, updated_at = now() WHERE id = _team_id;
  PERFORM public.team_log_roster(_old, 'ownership_transferred');
  PERFORM public.team_log_roster(_new, 'ownership_received');
  PERFORM public.team_log_admin(_team_id, NULL, 'owner', 'ownership_transferred', NULL,
    jsonb_build_object('owner_member', _old.id), jsonb_build_object('owner_member', _new.id));
END $$;

-- dissolve: archived, members released, purge after 30 days (G5). Data is NOT deleted here.
CREATE OR REPLACE FUNCTION public.archive_team(_team_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams; _m public.team_members;
BEGIN
  _t := public.team_require_owner(_team_id);
  FOR _m IN UPDATE public.team_members SET left_at = now(), left_reason = 'team_archived', is_coach = false
             WHERE team_id = _team_id AND left_at IS NULL RETURNING * LOOP
    PERFORM public.team_log_roster(_m, 'team_archived');
  END LOOP;
  UPDATE public.teams SET status = 'archived', is_public = false, recruiting = false,
         archived_at = now(), purge_after = now() + interval '30 days', updated_at = now()
   WHERE id = _team_id;
  PERFORM public.team_log_admin(_team_id, NULL, 'owner', 'team_archived', NULL,
    jsonb_build_object('status', _t.status), jsonb_build_object('status', 'archived'));
END $$;

-- 10 ─ admin master: suspend / reactivate / block publication or recruiting ─────────────────────
CREATE OR REPLACE FUNCTION public.admin_set_team_state(
  _team_id uuid, _action text, _reason text)
RETURNS public.teams LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams; _before jsonb;
BEGIN
  PERFORM public.team_require_admin_master();
  IF coalesce(btrim(_reason), '') = '' THEN RAISE EXCEPTION 'TEAM_REASON_REQUIRED' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _t FROM public.teams WHERE id = _team_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TEAM_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  _before := jsonb_build_object('status', _t.status, 'publish_blocked', _t.publish_blocked,
                                'recruiting_blocked', _t.recruiting_blocked);
  IF _action = 'suspend' THEN
    IF _t.status <> 'active' THEN RAISE EXCEPTION 'TEAM_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
    UPDATE public.teams SET status = 'suspended', suspended_at = now(), suspended_reason = _reason,
           updated_at = now() WHERE id = _team_id RETURNING * INTO _t;
  ELSIF _action = 'reactivate' THEN
    IF _t.status <> 'suspended' THEN RAISE EXCEPTION 'TEAM_NOT_SUSPENDED' USING ERRCODE = 'P0001'; END IF;
    UPDATE public.teams SET status = 'active', suspended_at = NULL, suspended_reason = NULL,
           updated_at = now() WHERE id = _team_id RETURNING * INTO _t;
  ELSIF _action IN ('block_publish','unblock_publish') THEN
    UPDATE public.teams SET publish_blocked = (_action = 'block_publish'), updated_at = now()
     WHERE id = _team_id RETURNING * INTO _t;
  ELSIF _action IN ('block_recruiting','unblock_recruiting') THEN
    UPDATE public.teams SET recruiting_blocked = (_action = 'block_recruiting'),
           recruiting = CASE WHEN _action = 'block_recruiting' THEN false ELSE recruiting END,
           updated_at = now() WHERE id = _team_id RETURNING * INTO _t;
  ELSE
    RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023';
  END IF;
  PERFORM public.team_log_admin(_team_id, NULL, 'admin_master', _action, _reason, _before,
    jsonb_build_object('status', _t.status, 'publish_blocked', _t.publish_blocked,
                       'recruiting_blocked', _t.recruiting_blocked));
  RETURN _t;
END $$;

-- 11 ─ RLS: read-only for the right audience; no write grants (RPC only) ───────────────────────
ALTER TABLE public.team_feature_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_roster_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_admin_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.team_feature_requests, public.teams, public.team_members,
              public.team_roster_history, public.team_admin_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.team_feature_requests, public.teams, public.team_members,
              public.team_roster_history, public.team_admin_events TO authenticated;
GRANT ALL ON public.team_feature_requests, public.teams, public.team_members,
              public.team_roster_history, public.team_admin_events TO service_role;

CREATE POLICY team_feature_requests_read ON public.team_feature_requests FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin_master(auth.uid()));
CREATE POLICY teams_read ON public.teams FOR SELECT TO authenticated
  USING (public.is_team_member(id) OR public.is_admin_master(auth.uid()));
CREATE POLICY team_members_read ON public.team_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_team_member(team_id) OR public.is_admin_master(auth.uid()));
CREATE POLICY team_roster_history_read ON public.team_roster_history FOR SELECT TO authenticated
  USING (public.is_team_member(team_id) OR public.is_admin_master(auth.uid()));
CREATE POLICY team_admin_events_read ON public.team_admin_events FOR SELECT TO authenticated
  USING (public.is_admin_master(auth.uid())
         OR (team_id IS NOT NULL AND public.team_member_role(team_id) = 'owner'));

-- 12 ─ function grants: helpers/RPCs for authenticated only; nothing for anon ───────────────────
DO $$
DECLARE _f text;
BEGIN
  FOREACH _f IN ARRAY ARRAY[
    'public.team_consent_version()',
    'public.team_normalize_name(text)', 'public.team_slugify(text)', 'public.team_unique_slug(text)',
    'public.my_active_team()', 'public.is_team_member(uuid)', 'public.team_member_role(uuid)',
    'public.team_can(uuid, text)', 'public.team_log_roster(public.team_members, text)',
    'public.team_log_admin(uuid, uuid, text, text, text, jsonb, jsonb)',
    'public.team_require_admin_master()', 'public.team_require_owner(uuid)',
    'public.request_team_activation(text, text, text, text, text, text[], text)',
    'public.update_team_activation_request(uuid, text, text, text, text, text, text[], text)',
    'public.cancel_team_activation_request(uuid)',
    'public.admin_decide_team_request(uuid, text, text)',
    'public.create_team_from_request(uuid, text, text, text, text[], smallint)',
    'public.rename_team(uuid, text, text)', 'public.set_team_coach_mode(uuid, text)',
    'public.update_team_profile(uuid, text, text, text, text, text, text[], text, jsonb)',
    'public.set_team_member_roles(uuid, text, boolean, text[], smallint)',
    'public.set_team_member_permissions(uuid, jsonb)',
    'public.set_my_team_preferences(boolean, boolean)', 'public.leave_team()',
    'public.remove_team_member(uuid)', 'public.transfer_team_ownership(uuid, uuid)',
    'public.archive_team(uuid)', 'public.admin_set_team_state(uuid, text, text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', _f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', _f);
  END LOOP;
END $$;
-- internal helpers are not callable directly by clients
REVOKE EXECUTE ON FUNCTION public.team_log_roster(public.team_members, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.team_log_admin(uuid, uuid, text, text, text, jsonb, jsonb) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.team_require_owner(uuid) FROM authenticated;

COMMENT ON TABLE public.teams IS 'CS2 PRO Times (T1): a team. Slug immutable; writes only via RPC; see docs/team.';
COMMENT ON TABLE public.team_members IS 'CS2 PRO Times (T1): membership, roles, permissions, consent.';
COMMENT ON TABLE public.team_feature_requests IS 'CS2 PRO Times (T1): activation requests decided by admin master.';
COMMENT ON TABLE public.team_roster_history IS 'CS2 PRO Times (T1): roster changes (lineup in force at a date).';
COMMENT ON TABLE public.team_admin_events IS 'CS2 PRO Times (T1): audit of admin master and owner core actions.';
