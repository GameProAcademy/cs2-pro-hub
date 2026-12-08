-- CS2 PRO TIMES — T11 Tactical Lab (plan §13): collaborative board in real time.
--
-- Boards belong to a team. Shapes live in `team_board_shapes` (current state, tombstones) and every
-- structural change is an operation in `team_board_ops` with a monotonic per-board `seq`, applied
-- ONLY through `apply_board_ops` (member + `edit_board`), which then broadcasts the confirmed op
-- from the server on the PRIVATE Realtime channel `team-board:<board_id>` (realtime.send).
-- Last writer wins per shape by server seq; delete is a tombstone; updating a deleted shape is
-- rejected (`DELETED`); `client_op_id` makes retries idempotent. Cursors and presence use the same
-- private channel; `realtime.messages` RLS lets only members of the board's team join it.
-- Fallback when Realtime is unavailable: clients poll `team_board_ops` after their last seq.

CREATE TABLE IF NOT EXISTS public.team_boards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 80),
  map text NOT NULL CHECK (map ~ '^de_[a-z0-9]{2,20}$'),
  level text NOT NULL DEFAULT 'default' CHECK (level IN ('default','lower')),
  side text NOT NULL DEFAULT 'both' CHECK (side IN ('ct','t','both')),
  kind text NOT NULL DEFAULT 'free' CHECK (kind IN ('default','execute','retake','anti_eco','post_plant','defense','setup','rotation','free')),
  situation text NOT NULL DEFAULT '' CHECK (char_length(situation) <= 200),
  steps jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) <= 12 AND pg_column_size(steps) <= 32768),
  last_seq bigint NOT NULL DEFAULT 0,
  version int NOT NULL DEFAULT 0,
  archived boolean NOT NULL DEFAULT false,
  created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_boards_team_idx ON public.team_boards (team_id, archived, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.team_board_shapes (
  board_id uuid NOT NULL REFERENCES public.team_boards(id) ON DELETE CASCADE,
  shape_id text NOT NULL CHECK (shape_id ~ '^[A-Za-z0-9_-]{6,40}$'),
  shape jsonb NULL CHECK (shape IS NULL OR pg_column_size(shape) <= 16384),
  deleted boolean NOT NULL DEFAULT false,
  seq bigint NOT NULL,
  author uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  PRIMARY KEY (board_id, shape_id)
);

CREATE TABLE IF NOT EXISTS public.team_board_ops (
  board_id uuid NOT NULL REFERENCES public.team_boards(id) ON DELETE CASCADE,
  seq bigint NOT NULL,
  client_op_id text NOT NULL CHECK (client_op_id ~ '^[A-Za-z0-9_-]{6,64}$'),
  op text NOT NULL CHECK (op IN ('add','update','delete')),
  shape_id text NOT NULL,
  shape jsonb NULL,
  author uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, seq),
  UNIQUE (board_id, client_op_id)
);

CREATE TABLE IF NOT EXISTS public.team_board_versions (
  board_id uuid NOT NULL REFERENCES public.team_boards(id) ON DELETE CASCADE,
  version int NOT NULL,
  seq bigint NOT NULL,
  shapes jsonb NOT NULL,
  steps jsonb NOT NULL,
  saved_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, version)
);

ALTER TABLE public.team_boards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_board_shapes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_board_ops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_board_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_boards, public.team_board_shapes, public.team_board_ops, public.team_board_versions
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.team_boards, public.team_board_shapes, public.team_board_ops, public.team_board_versions TO authenticated;
GRANT ALL ON public.team_boards, public.team_board_shapes, public.team_board_ops, public.team_board_versions TO service_role;

CREATE OR REPLACE FUNCTION public.team_board_team(_board_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT team_id FROM public.team_boards WHERE id = _board_id
$$;
REVOKE ALL ON FUNCTION public.team_board_team(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.team_board_team(uuid) TO authenticated, service_role;

CREATE POLICY team_boards_read ON public.team_boards FOR SELECT TO authenticated
  USING (public.is_team_member(team_id) OR public.is_admin_master(auth.uid()));
CREATE POLICY team_board_shapes_read ON public.team_board_shapes FOR SELECT TO authenticated
  USING (public.is_team_member(public.team_board_team(board_id)));
CREATE POLICY team_board_ops_read ON public.team_board_ops FOR SELECT TO authenticated
  USING (public.is_team_member(public.team_board_team(board_id)));
CREATE POLICY team_board_versions_read ON public.team_board_versions FOR SELECT TO authenticated
  USING (public.is_team_member(public.team_board_team(board_id)));

-- private Realtime channel `team-board:<uuid>`: only members of that board's team
CREATE OR REPLACE FUNCTION public.team_board_topic_allowed(_topic text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid;
BEGIN
  IF _topic IS NULL OR _topic !~ '^team-board:[0-9a-f-]{36}$' THEN RETURN false; END IF;
  _id := substr(_topic, 12)::uuid;
  RETURN public.is_team_member(public.team_board_team(_id));
EXCEPTION WHEN others THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.team_board_topic_allowed(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.team_board_topic_allowed(text) TO authenticated, service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'realtime' AND table_name = 'messages') THEN
    EXECUTE 'DROP POLICY IF EXISTS team_board_realtime_read ON realtime.messages';
    EXECUTE 'DROP POLICY IF EXISTS team_board_realtime_write ON realtime.messages';
    EXECUTE $p$CREATE POLICY team_board_realtime_read ON realtime.messages FOR SELECT TO authenticated
      USING (public.team_board_topic_allowed(realtime.topic()))$p$;
    EXECUTE $p$CREATE POLICY team_board_realtime_write ON realtime.messages FOR INSERT TO authenticated
      WITH CHECK (public.team_board_topic_allowed(realtime.topic()) AND extension IN ('broadcast','presence'))$p$;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.create_team_board(_title text, _map text, _side text, _kind text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _team uuid := public.my_active_team(); _id uuid;
BEGIN
  IF _team IS NULL OR NOT public.team_can(_team, 'edit_board') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF (SELECT count(*) FROM public.team_boards WHERE team_id = _team AND NOT archived) >= 200 THEN
    RAISE EXCEPTION 'TEAM_BOARD_LIMIT' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.team_boards (team_id, title, map, side, kind, created_by)
  VALUES (_team, btrim(_title), _map, coalesce(_side, 'both'), coalesce(_kind, 'free'), auth.uid())
  RETURNING id INTO _id;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.update_team_board(_board_id uuid, _meta jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _team uuid := public.team_board_team(_board_id);
BEGIN
  IF _team IS NULL OR NOT public.team_can(_team, 'edit_board') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  UPDATE public.team_boards SET
    title = coalesce(nullif(btrim(_meta->>'title'), ''), title),
    side = coalesce(_meta->>'side', side), kind = coalesce(_meta->>'kind', kind),
    level = coalesce(_meta->>'level', level),
    situation = coalesce(_meta->>'situation', situation),
    steps = coalesce(_meta->'steps', steps),
    archived = coalesce((_meta->>'archived')::boolean, archived),
    updated_at = now()
   WHERE id = _board_id;
END $$;

-- confirmed structural operations; returns [{client_op_id, seq, status}] (status: ok | dup | DELETED | BAD)
CREATE OR REPLACE FUNCTION public.apply_board_ops(_board_id uuid, _ops jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _team uuid := public.team_board_team(_board_id);
  _b public.team_boards; _op jsonb; _res jsonb := '[]'::jsonb; _seq bigint; _existing public.team_board_shapes;
  _cid text; _kind text; _sid text; _dup bigint; _status text;
BEGIN
  IF _team IS NULL OR NOT public.team_can(_team, 'edit_board') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(_ops) <> 'array' OR jsonb_array_length(_ops) > 50 THEN
    RAISE EXCEPTION 'TEAM_BAD_ACTION' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO _b FROM public.team_boards WHERE id = _board_id FOR UPDATE;
  IF _b.archived THEN RAISE EXCEPTION 'TEAM_BOARD_ARCHIVED' USING ERRCODE = 'P0001'; END IF;
  _seq := _b.last_seq;
  FOR _op IN SELECT * FROM jsonb_array_elements(_ops) LOOP
    _cid := _op->>'client_op_id'; _kind := _op->>'op'; _sid := _op->>'shape_id';
    SELECT seq INTO _dup FROM public.team_board_ops WHERE board_id = _board_id AND client_op_id = _cid;
    IF _dup IS NOT NULL THEN
      _res := _res || jsonb_build_object('client_op_id', _cid, 'seq', _dup, 'status', 'dup');
      CONTINUE;
    END IF;
    IF _cid IS NULL OR _cid !~ '^[A-Za-z0-9_-]{6,64}$' OR _sid IS NULL OR _sid !~ '^[A-Za-z0-9_-]{6,40}$'
       OR _kind NOT IN ('add','update','delete')
       OR (_kind <> 'delete' AND (jsonb_typeof(_op->'shape') <> 'object' OR pg_column_size(_op->'shape') > 16384)) THEN
      _res := _res || jsonb_build_object('client_op_id', _cid, 'seq', NULL, 'status', 'BAD');
      CONTINUE;
    END IF;
    SELECT * INTO _existing FROM public.team_board_shapes WHERE board_id = _board_id AND shape_id = _sid;
    IF _kind = 'update' AND (_existing.shape_id IS NULL OR _existing.deleted) THEN
      _res := _res || jsonb_build_object('client_op_id', _cid, 'seq', NULL, 'status', 'DELETED');
      CONTINUE;
    END IF;
    IF _kind = 'add' AND _existing.deleted THEN
      _res := _res || jsonb_build_object('client_op_id', _cid, 'seq', NULL, 'status', 'DELETED');
      CONTINUE;
    END IF;
    IF _kind = 'add' AND _existing.shape_id IS NULL
       AND (SELECT count(*) FROM public.team_board_shapes WHERE board_id = _board_id AND NOT deleted) >= 300 THEN
      _res := _res || jsonb_build_object('client_op_id', _cid, 'seq', NULL, 'status', 'LIMIT');
      CONTINUE;
    END IF;
    _seq := _seq + 1;
    INSERT INTO public.team_board_ops (board_id, seq, client_op_id, op, shape_id, shape, author)
    VALUES (_board_id, _seq, _cid, _kind, _sid, CASE WHEN _kind = 'delete' THEN NULL ELSE _op->'shape' END, auth.uid());
    INSERT INTO public.team_board_shapes AS s (board_id, shape_id, shape, deleted, seq, author)
    VALUES (_board_id, _sid, CASE WHEN _kind = 'delete' THEN NULL ELSE _op->'shape' END, _kind = 'delete', _seq, auth.uid())
    ON CONFLICT (board_id, shape_id) DO UPDATE SET shape = EXCLUDED.shape, deleted = EXCLUDED.deleted,
      seq = EXCLUDED.seq, author = EXCLUDED.author;
    _res := _res || jsonb_build_object('client_op_id', _cid, 'seq', _seq, 'status', 'ok');
    BEGIN
      PERFORM realtime.send(
        jsonb_build_object('seq', _seq, 'op', _kind, 'shape_id', _sid, 'client_op_id', _cid,
                           'shape', CASE WHEN _kind = 'delete' THEN NULL ELSE _op->'shape' END),
        'op', 'team-board:' || _board_id::text, true);
    EXCEPTION WHEN others THEN NULL; -- clients catch up by polling the op log
    END;
  END LOOP;
  UPDATE public.team_boards SET last_seq = _seq, updated_at = now() WHERE id = _board_id;
  RETURN _res;
END $$;

CREATE OR REPLACE FUNCTION public.save_team_board_version(_board_id uuid)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _team uuid := public.team_board_team(_board_id); _b public.team_boards; _v int;
BEGIN
  IF _team IS NULL OR NOT public.team_can(_team, 'edit_board') THEN
    RAISE EXCEPTION 'TEAM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO _b FROM public.team_boards WHERE id = _board_id FOR UPDATE;
  _v := _b.version + 1;
  INSERT INTO public.team_board_versions (board_id, version, seq, shapes, steps, saved_by)
  VALUES (_board_id, _v, _b.last_seq,
    coalesce((SELECT jsonb_agg(jsonb_build_object('id', shape_id, 'shape', shape) ORDER BY seq)
                FROM public.team_board_shapes WHERE board_id = _board_id AND NOT deleted), '[]'::jsonb),
    _b.steps, auth.uid());
  UPDATE public.team_boards SET version = _v, updated_at = now() WHERE id = _board_id;
  RETURN _v;
END $$;

-- retention (T7) also purges the boards of a dissolved team
CREATE OR REPLACE FUNCTION public.team_retention_run(_limit int DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.teams; _n int := 0; _media int := 0; _c int;
BEGIN
  FOR _t IN SELECT * FROM public.teams
             WHERE status = 'archived' AND purge_after IS NOT NULL AND purge_after <= now()
             ORDER BY purge_after LIMIT greatest(1, least(_limit, 200))
             FOR UPDATE SKIP LOCKED LOOP
    -- media: profile paths and anything stored under the team's folder
    INSERT INTO public.team_media_purge_queue (path)
    SELECT p FROM (
      SELECT _t.logo_path AS p UNION SELECT _t.banner_path
      UNION SELECT o.name FROM storage.objects o
             WHERE o.bucket_id = 'team-media' AND o.name LIKE _t.id::text || '/%'
    ) x WHERE p IS NOT NULL
    ON CONFLICT (path) DO NOTHING;
    GET DIAGNOSTICS _c = ROW_COUNT; _media := _media + _c;

    DELETE FROM public.team_applications WHERE team_id = _t.id;
    DELETE FROM public.team_invites WHERE team_id = _t.id;
    DELETE FROM public.team_recruitment_listings WHERE team_id = _t.id;
    DELETE FROM public.team_player_favorites WHERE team_id = _t.id;
    DELETE FROM public.team_tryouts WHERE team_id = _t.id;
    -- T9 read model and team-upload marks (canonical matches/uploads are never touched)
    DELETE FROM public.team_matches WHERE team_id = _t.id;
    DELETE FROM public.team_demo_uploads WHERE team_id = _t.id;
    -- T11 strategies (boards, shapes, ops, versions cascade)
    DELETE FROM public.team_boards WHERE team_id = _t.id;

    UPDATE public.team_roster_history SET user_id = NULL, actor_user_id = NULL WHERE team_id = _t.id;
    DELETE FROM public.team_members WHERE team_id = _t.id;
    UPDATE public.team_admin_events SET actor_user_id = NULL, reason = NULL, before = NULL, after = NULL
     WHERE team_id = _t.id;

    UPDATE public.teams SET
      status = 'purged', purged_at = now(), owner_user_id = NULL,
      slug = 'purged-' || substr(replace(_t.id::text, '-', ''), 1, 12),
      name = 'Purged team', name_normalized = 'purged-' || _t.id::text, tag = NULL,
      description = '', history = '', goals = '', region = NULL, country = NULL, languages = '{}',
      team_type = NULL, logo_path = NULL, banner_path = NULL, contact = '{}'::jsonb,
      is_public = false, recruiting = false, suspended_reason = NULL, updated_at = now()
     WHERE id = _t.id;

    INSERT INTO public.team_admin_events (team_id, actor_kind, action)
    VALUES (_t.id, 'system', 'team_purged');
    _n := _n + 1;
  END LOOP;
  RETURN jsonb_build_object('purged', _n, 'media_queued', _media);
END $$;

DO $$
DECLARE _f text;
BEGIN
  FOREACH _f IN ARRAY ARRAY['public.create_team_board(text, text, text, text)',
    'public.update_team_board(uuid, jsonb)', 'public.apply_board_ops(uuid, jsonb)',
    'public.save_team_board_version(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', _f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', _f);
  END LOOP;
END $$;
