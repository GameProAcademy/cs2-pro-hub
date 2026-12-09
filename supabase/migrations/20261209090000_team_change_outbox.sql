-- Missão 3 (Frente 11) — in-app notifications for relevant team changes.
--
-- One centralized, idempotent path:
--   1. AFTER triggers on the team tables write one row per relevant change to
--      team_change_outbox (event from a fixed catalog, the acting user = auth.uid(), a short
--      subject such as the member's nickname or the event title, a dedupe key).
--   2. team_change_dispatch() (pg_cron, every minute) turns each pending row into an in-app
--      notice for every ACTIVE member except the author, through the existing
--      notification_ingest (category 'operational', type 'team_<event>', idempotency key
--      'teamchg:<outbox id>:<user>'), then marks the row dispatched. Rows of a team that is no
--      longer active are closed without notices. Dispatched rows are kept 30 days.
-- Service role only; nothing here is readable or callable by users.

CREATE TABLE IF NOT EXISTS public.team_change_outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  event text NOT NULL CHECK (event IN (
    'member_joined', 'member_left', 'member_role_changed', 'member_roster_changed',
    'profile_updated', 'event_created', 'event_updated', 'event_removed', 'board_created')),
  actor_user_id uuid NULL,
  subject text NOT NULL DEFAULT '' CHECK (char_length(subject) <= 120),
  path text NOT NULL DEFAULT '/team' CHECK (path ~ '^/team(/[a-z]+)?$'),
  dedupe_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  dispatched_at timestamptz NULL,
  recipients int NULL
);
CREATE INDEX IF NOT EXISTS team_change_outbox_pending_idx
  ON public.team_change_outbox (created_at) WHERE dispatched_at IS NULL;
ALTER TABLE public.team_change_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_change_outbox FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.team_change_outbox TO service_role;

-- the single writer (internal)
CREATE OR REPLACE FUNCTION public.team_change_record(
  _team_id uuid, _event text, _subject text, _path text, _dedupe text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.teams WHERE id = _team_id AND status = 'active') THEN
    RETURN;
  END IF;
  INSERT INTO public.team_change_outbox (team_id, event, actor_user_id, subject, path, dedupe_key)
  VALUES (_team_id, _event, auth.uid(), left(coalesce(_subject, ''), 120), _path, _dedupe)
  ON CONFLICT (dedupe_key) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.team_change_record(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.team_change_nick(_user_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT nickname FROM public.player_profiles WHERE user_id = _user_id
                    ORDER BY created_at LIMIT 1), '')
$$;
REVOKE ALL ON FUNCTION public.team_change_nick(uuid) FROM PUBLIC, anon, authenticated;

-- members: joined, left, role, roster
CREATE OR REPLACE FUNCTION public.team_change_on_member()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _nick text := public.team_change_nick(NEW.user_id);
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.team_change_record(NEW.team_id, 'member_joined', _nick, '/team',
      'member_joined:' || NEW.id);
  ELSIF NEW.left_at IS NOT NULL AND OLD.left_at IS NULL THEN
    PERFORM public.team_change_record(NEW.team_id, 'member_left', _nick, '/team',
      'member_left:' || NEW.id);
  ELSIF NEW.left_at IS NULL THEN
    IF NEW.admin_role IS DISTINCT FROM OLD.admin_role OR NEW.is_coach IS DISTINCT FROM OLD.is_coach THEN
      PERFORM public.team_change_record(NEW.team_id, 'member_role_changed', _nick, '/team',
        'member_role_changed:' || NEW.id || ':' || coalesce(NEW.admin_role, '') || ':' || NEW.is_coach::text || ':' || txid_current());
    END IF;
    IF NEW.roster_type IS DISTINCT FROM OLD.roster_type THEN
      PERFORM public.team_change_record(NEW.team_id, 'member_roster_changed', _nick, '/team',
        'member_roster_changed:' || NEW.id || ':' || coalesce(NEW.roster_type, '') || ':' || txid_current());
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.team_change_on_member() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS team_change_on_member ON public.team_members;
CREATE TRIGGER team_change_on_member AFTER INSERT OR UPDATE OF left_at, admin_role, is_coach, roster_type
  ON public.team_members FOR EACH ROW EXECUTE FUNCTION public.team_change_on_member();

-- team profile (coalesced: at most one notice per team every 10 minutes)
CREATE OR REPLACE FUNCTION public.team_change_on_team()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.status = 'active' AND (
       NEW.name IS DISTINCT FROM OLD.name OR NEW.tag IS DISTINCT FROM OLD.tag
    OR NEW.description IS DISTINCT FROM OLD.description OR NEW.history IS DISTINCT FROM OLD.history
    OR NEW.goals IS DISTINCT FROM OLD.goals OR NEW.region IS DISTINCT FROM OLD.region
    OR NEW.country IS DISTINCT FROM OLD.country OR NEW.languages IS DISTINCT FROM OLD.languages
    OR NEW.team_type IS DISTINCT FROM OLD.team_type OR NEW.logo_path IS DISTINCT FROM OLD.logo_path
    OR NEW.banner_path IS DISTINCT FROM OLD.banner_path OR NEW.is_public IS DISTINCT FROM OLD.is_public) THEN
    PERFORM public.team_change_record(NEW.id, 'profile_updated', '', '/team',
      'profile_updated:' || NEW.id || ':' || (extract(epoch FROM now())::bigint / 600)::text);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.team_change_on_team() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS team_change_on_team ON public.teams;
CREATE TRIGGER team_change_on_team AFTER UPDATE ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.team_change_on_team();

-- calendar
CREATE OR REPLACE FUNCTION public.team_change_on_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.team_change_record(NEW.team_id, 'event_created', NEW.title, '/team/calendar',
      'event_created:' || NEW.id);
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.title IS DISTINCT FROM OLD.title OR NEW.starts_at IS DISTINCT FROM OLD.starts_at
       OR NEW.ends_at IS DISTINCT FROM OLD.ends_at OR NEW.kind IS DISTINCT FROM OLD.kind THEN
      PERFORM public.team_change_record(NEW.team_id, 'event_updated', NEW.title, '/team/calendar',
        'event_updated:' || NEW.id || ':' || txid_current());
    END IF;
  ELSE
    PERFORM public.team_change_record(OLD.team_id, 'event_removed', OLD.title, '/team/calendar',
      'event_removed:' || OLD.id);
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.team_change_on_event() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS team_change_on_event ON public.team_events;
CREATE TRIGGER team_change_on_event AFTER INSERT OR UPDATE OR DELETE ON public.team_events
  FOR EACH ROW EXECUTE FUNCTION public.team_change_on_event();

-- tactical lab
CREATE OR REPLACE FUNCTION public.team_change_on_board()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.team_change_record(NEW.team_id, 'board_created', NEW.title, '/team/lab',
    'board_created:' || NEW.id);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.team_change_on_board() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS team_change_on_board ON public.team_boards;
CREATE TRIGGER team_change_on_board AFTER INSERT ON public.team_boards
  FOR EACH ROW EXECUTE FUNCTION public.team_change_on_board();

-- dispatcher (service role / pg_cron)
CREATE OR REPLACE FUNCTION public.team_change_dispatch(_limit int DEFAULT 200)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _o public.team_change_outbox; _team public.teams; _u uuid; _n int; _rows int := 0; _sent int := 0;
BEGIN
  FOR _o IN SELECT * FROM public.team_change_outbox WHERE dispatched_at IS NULL
             ORDER BY id LIMIT greatest(1, least(_limit, 1000)) FOR UPDATE SKIP LOCKED LOOP
    _rows := _rows + 1; _n := 0;
    SELECT * INTO _team FROM public.teams WHERE id = _o.team_id;
    IF FOUND AND _team.status = 'active' THEN
      FOR _u IN SELECT m.user_id FROM public.team_members m
                 WHERE m.team_id = _o.team_id AND m.left_at IS NULL
                   AND m.user_id IS DISTINCT FROM _o.actor_user_id LOOP
        BEGIN
          PERFORM public.notification_ingest(_u, jsonb_build_array(jsonb_build_object(
            'type', 'team_' || _o.event, 'version', 1, 'category', 'operational',
            'occurred_at', _o.created_at, 'source', 'team', 'source_ref', 'teamchg:' || _o.id,
            'payload', '{}'::jsonb, 'idempotency_key', 'teamchg:' || _o.id || ':' || _u,
            'link', _o.path,
            'params', jsonb_build_object('team', _team.name, 'subject', _o.subject))));
          _n := _n + 1;
        EXCEPTION WHEN OTHERS THEN
          NULL; -- one recipient never blocks the others; the row is still closed
        END;
      END LOOP;
    END IF;
    UPDATE public.team_change_outbox SET dispatched_at = now(), recipients = _n WHERE id = _o.id;
    _sent := _sent + _n;
  END LOOP;
  DELETE FROM public.team_change_outbox WHERE dispatched_at < now() - interval '30 days';
  RETURN jsonb_build_object('rows', _rows, 'notices', _sent);
END $$;
REVOKE ALL ON FUNCTION public.team_change_dispatch(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_change_dispatch(int) TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'team-change-dispatch';
    PERFORM cron.schedule('team-change-dispatch', '* * * * *', 'SELECT public.team_change_dispatch(200)');
  END IF;
END $$;
