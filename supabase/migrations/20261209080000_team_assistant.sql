-- Missão 3 (Frente 1.4) — "Assistente Técnico" (ex-Team Coach): private history per member,
-- server-side concurrency lock and idempotency.
--
-- * team_assistant_messages: each member's OWN conversation with the assistant about THEIR team.
--   Service role only (RLS on, no grants to anon/authenticated); the server reads it filtered by
--   (team, caller). Removed with the team (CASCADE) or the account (CASCADE).
-- * team_assistant_begin: one call per question. Under an advisory lock per (team, member):
--     - the same request id already answered  -> {state:"replay", answer}  (nothing re-billed)
--     - another question still in flight       -> {state:"busy"}           (no parallel sends)
--     - over the team's hourly limit           -> {state:"limit"}
--     - otherwise records the question as pending and the usage row      -> {state:"go"}
--   A pending question older than 3 minutes is considered abandoned (failed) and never blocks.
-- * team_assistant_finish: closes the pending question (answer stored, or failed so a retry with
--   the same request id can run again).

CREATE TABLE IF NOT EXISTS public.team_assistant_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 8000),
  status text NOT NULL DEFAULT 'done' CHECK (status IN ('pending', 'done', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, user_id, request_id, role)
);
CREATE INDEX IF NOT EXISTS team_assistant_messages_owner_idx
  ON public.team_assistant_messages (team_id, user_id, created_at DESC);
ALTER TABLE public.team_assistant_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_assistant_messages FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.team_assistant_messages TO service_role;

CREATE OR REPLACE FUNCTION public.team_assistant_begin(
  _team_id uuid, _user_id uuid, _request_id uuid, _question text, _limit int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _answer text; _q public.team_assistant_messages;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.team_members m JOIN public.teams t ON t.id = m.team_id
                  WHERE m.team_id = _team_id AND m.user_id = _user_id AND m.left_at IS NULL
                    AND t.status = 'active') THEN
    RETURN jsonb_build_object('state', 'forbidden');
  END IF;
  IF _question IS NULL OR char_length(btrim(_question)) NOT BETWEEN 3 AND 2000 THEN
    RETURN jsonb_build_object('state', 'invalid');
  END IF;
  -- one question at a time per member (serializes double clicks / two tabs)
  PERFORM pg_advisory_xact_lock(hashtext('team-assistant:' || _team_id::text || ':' || _user_id::text));

  -- idempotency: this request was already answered
  SELECT content INTO _answer FROM public.team_assistant_messages
   WHERE team_id = _team_id AND user_id = _user_id AND request_id = _request_id AND role = 'assistant';
  IF FOUND THEN RETURN jsonb_build_object('state', 'replay', 'answer', _answer); END IF;

  -- abandoned questions never block
  UPDATE public.team_assistant_messages SET status = 'failed'
   WHERE team_id = _team_id AND user_id = _user_id AND role = 'user' AND status = 'pending'
     AND created_at < now() - interval '3 minutes';

  IF EXISTS (SELECT 1 FROM public.team_assistant_messages
              WHERE team_id = _team_id AND user_id = _user_id AND role = 'user' AND status = 'pending') THEN
    RETURN jsonb_build_object('state', 'busy');
  END IF;

  -- team hourly limit (shared with the T13 usage log)
  PERFORM pg_advisory_xact_lock(hashtext('team-coach:' || _team_id::text));
  IF (SELECT count(*) FROM public.team_coach_usage
       WHERE team_id = _team_id AND at > now() - interval '1 hour') >= greatest(_limit, 0) THEN
    RETURN jsonb_build_object('state', 'limit');
  END IF;

  SELECT * INTO _q FROM public.team_assistant_messages
   WHERE team_id = _team_id AND user_id = _user_id AND request_id = _request_id AND role = 'user';
  IF FOUND THEN
    -- a failed attempt of the same request: run it again
    UPDATE public.team_assistant_messages SET status = 'pending', created_at = now() WHERE id = _q.id;
  ELSE
    INSERT INTO public.team_assistant_messages (team_id, user_id, request_id, role, content, status)
    VALUES (_team_id, _user_id, _request_id, 'user', btrim(_question), 'pending');
  END IF;
  INSERT INTO public.team_coach_usage (team_id, user_id, prompt_version)
  VALUES (_team_id, _user_id, 'team-coach-v1');
  RETURN jsonb_build_object('state', 'go');
END $$;
REVOKE ALL ON FUNCTION public.team_assistant_begin(uuid, uuid, uuid, text, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_assistant_begin(uuid, uuid, uuid, text, int) TO service_role;

CREATE OR REPLACE FUNCTION public.team_assistant_finish(
  _team_id uuid, _user_id uuid, _request_id uuid, _answer text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('team-assistant:' || _team_id::text || ':' || _user_id::text));
  IF _answer IS NULL OR btrim(_answer) = '' THEN
    UPDATE public.team_assistant_messages SET status = 'failed'
     WHERE team_id = _team_id AND user_id = _user_id AND request_id = _request_id
       AND role = 'user' AND status = 'pending';
    RETURN false;
  END IF;
  UPDATE public.team_assistant_messages SET status = 'done'
   WHERE team_id = _team_id AND user_id = _user_id AND request_id = _request_id AND role = 'user';
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.team_assistant_messages (team_id, user_id, request_id, role, content, status)
  VALUES (_team_id, _user_id, _request_id, 'assistant', left(btrim(_answer), 8000), 'done')
  ON CONFLICT (team_id, user_id, request_id, role) DO NOTHING;
  -- keep each member's history bounded (last 200 messages)
  DELETE FROM public.team_assistant_messages
   WHERE id IN (SELECT id FROM public.team_assistant_messages
                 WHERE team_id = _team_id AND user_id = _user_id
                 ORDER BY created_at DESC, role OFFSET 200);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.team_assistant_finish(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_assistant_finish(uuid, uuid, uuid, text) TO service_role;

-- a member who leaves the team loses access, and their private history with it
CREATE OR REPLACE FUNCTION public.team_assistant_on_leave()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.left_at IS NOT NULL AND OLD.left_at IS NULL THEN
    DELETE FROM public.team_assistant_messages WHERE team_id = NEW.team_id AND user_id = NEW.user_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.team_assistant_on_leave() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS team_assistant_on_leave ON public.team_members;
CREATE TRIGGER team_assistant_on_leave AFTER UPDATE OF left_at ON public.team_members
  FOR EACH ROW EXECUTE FUNCTION public.team_assistant_on_leave();
