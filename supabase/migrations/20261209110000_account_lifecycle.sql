-- Missão 3 (Frente 2) — account lifecycle: network audit (IP), bans, 30-day inactivity,
-- reactivation and permanent deletion of inactive accounts.
--
-- Everything here is service-role only or admin-master-only RPCs (is_admin_master(auth.uid())),
-- SECURITY DEFINER with search_path ''. IP addresses are personal data: they are written only
-- by the server (the Cloudflare-set cf-connecting-ip header), readable only by the admin master
-- through an audited RPC, and cleared after 180 days. Bans store SHA-256 hashes, never the
-- e-mail or IP in clear, and a blocked person is never told which indicator matched.

-- ── 1. lifecycle state (kept apart from profiles, whose privileged fields are guarded) ──────
CREATE TABLE IF NOT EXISTS public.account_lifecycle (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  deactivation_reason text NULL CHECK (deactivation_reason IN ('admin', 'inactivity', 'ban')),
  deactivated_at timestamptz NULL,
  inactivity_warned_at timestamptz NULL,
  reactivated_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.account_lifecycle ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_lifecycle FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_lifecycle TO service_role;

-- system-initiated lifecycle events (admin_audit_logs requires an administrator as actor)
CREATE TABLE IF NOT EXISTS public.account_lifecycle_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  action text NOT NULL CHECK (action IN ('deactivated_inactivity', 'reactivated_by_demo', 'blocked_by_ban', 'account_deleted')),
  user_id uuid NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.account_lifecycle_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_lifecycle_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_lifecycle_events TO service_role;

-- any deactivation that did not say why is an administrator's decision; activation clears it
CREATE OR REPLACE FUNCTION public.account_lifecycle_on_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.status::text = 'inactive' AND OLD.status::text <> 'inactive' THEN
    INSERT INTO public.account_lifecycle (user_id, deactivation_reason, deactivated_at)
    VALUES (NEW.id, coalesce(nullif(current_setting('cs2.deactivation_reason', true), ''), 'admin'), now())
    ON CONFLICT (user_id) DO UPDATE
      SET deactivation_reason = coalesce(nullif(current_setting('cs2.deactivation_reason', true), ''), 'admin'),
          deactivated_at = now(), updated_at = now();
  ELSIF NEW.status::text = 'active' AND OLD.status::text <> 'active' THEN
    UPDATE public.account_lifecycle
       SET deactivation_reason = NULL, deactivated_at = NULL, inactivity_warned_at = NULL,
           reactivated_at = now(), updated_at = now()
     WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.account_lifecycle_on_status() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS account_lifecycle_on_status ON public.profiles;
CREATE TRIGGER account_lifecycle_on_status AFTER UPDATE OF status ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.account_lifecycle_on_status();

-- ── 2. network audit (IP) ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.account_network (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_ip inet NULL,
  created_ip_at timestamptz NULL,
  last_ip inet NULL,
  last_ip_at timestamptz NULL
);
ALTER TABLE public.account_network ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_network FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_network TO service_role;

-- server only: the first recorded IP is the creation IP (never overwritten)
CREATE OR REPLACE FUNCTION public.account_network_touch(_user_id uuid, _ip text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _addr inet;
BEGIN
  BEGIN _addr := _ip::inet; EXCEPTION WHEN OTHERS THEN RETURN; END;
  INSERT INTO public.account_network (user_id, created_ip, created_ip_at, last_ip, last_ip_at)
  VALUES (_user_id, _addr, now(), _addr, now())
  ON CONFLICT (user_id) DO UPDATE SET last_ip = EXCLUDED.last_ip, last_ip_at = now(),
    created_ip = coalesce(public.account_network.created_ip, EXCLUDED.created_ip),
    created_ip_at = coalesce(public.account_network.created_ip_at, EXCLUDED.created_ip_at);
END $$;
REVOKE ALL ON FUNCTION public.account_network_touch(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_network_touch(uuid, text) TO service_role;

-- admin master only; every read is audited
CREATE OR REPLACE FUNCTION public.admin_account_network(_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n public.account_network;
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _n FROM public.account_network WHERE user_id = _user_id;
  INSERT INTO public.admin_audit_logs (admin_user_id, action, target_user_id, metadata)
  VALUES (auth.uid(), 'account_network_viewed', _user_id, '{}'::jsonb);
  RETURN jsonb_build_object(
    'createdIp', host(_n.created_ip), 'createdIpAt', _n.created_ip_at,
    'lastIp', host(_n.last_ip), 'lastIpAt', _n.last_ip_at);
END $$;
REVOKE ALL ON FUNCTION public.admin_account_network(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_account_network(uuid) TO authenticated, service_role;

-- ── 3. bans ───────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ban_hash(_kind text, _value text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN _value IS NULL OR btrim(_value) = '' THEN NULL ELSE
    encode(extensions.digest('cs2pro-ban:' || _kind || ':' || lower(btrim(_value)), 'sha256'), 'hex') END
$$;
REVOKE ALL ON FUNCTION public.ban_hash(text, text) FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.account_bans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('email', 'ip', 'combined')),
  email_hash text NULL CHECK (email_hash ~ '^[0-9a-f]{64}$'),
  ip_hash text NULL CHECK (ip_hash ~ '^[0-9a-f]{64}$'),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 500),
  source_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NULL,
  revoked_at timestamptz NULL,
  revoked_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  revoke_reason text NULL CHECK (revoke_reason IS NULL OR char_length(revoke_reason) <= 500),
  CHECK ((kind = 'email' AND email_hash IS NOT NULL AND ip_hash IS NULL)
      OR (kind = 'ip' AND ip_hash IS NOT NULL AND email_hash IS NULL)
      OR (kind = 'combined' AND email_hash IS NOT NULL AND ip_hash IS NOT NULL)),
  -- no blind IP blocking: an IP-only ban always expires, within 30 days
  CHECK (kind <> 'ip' OR (expires_at IS NOT NULL AND expires_at <= created_at + interval '30 days'))
);
CREATE INDEX IF NOT EXISTS account_bans_email_idx ON public.account_bans (email_hash) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS account_bans_ip_idx ON public.account_bans (ip_hash) WHERE revoked_at IS NULL;
ALTER TABLE public.account_bans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_bans FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_bans TO service_role;

-- server only: does any active ban match? (boolean only: the caller never learns which one)
CREATE OR REPLACE FUNCTION public.account_ban_check(_email text, _ip text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.account_bans b
     WHERE b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > now())
       AND ((b.kind = 'email' AND b.email_hash = public.ban_hash('email', _email))
         OR (b.kind = 'ip' AND b.ip_hash = public.ban_hash('ip', _ip))
         OR (b.kind = 'combined' AND b.email_hash = public.ban_hash('email', _email)
                                 AND b.ip_hash = public.ban_hash('ip', _ip))))
$$;
REVOKE ALL ON FUNCTION public.account_ban_check(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_ban_check(text, text) TO service_role;

-- admin master: ban the e-mail and/or the last IP of an account (values never leave the DB)
CREATE OR REPLACE FUNCTION public.admin_ban_account(_user_id uuid, _kind text, _reason text, _days int)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _email text; _ip text; _id uuid; _exp timestamptz;
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  IF _user_id = auth.uid() OR public.is_admin_master(_user_id) THEN RAISE EXCEPTION 'ADMIN_SELF_OR_ADMIN' USING ERRCODE = '42501'; END IF;
  SELECT email INTO _email FROM public.profiles WHERE id = _user_id;
  SELECT host(last_ip) INTO _ip FROM public.account_network WHERE user_id = _user_id;
  IF _kind IN ('ip', 'combined') AND _ip IS NULL THEN RAISE EXCEPTION 'ADMIN_NO_IP' USING ERRCODE = '22023'; END IF;
  IF _kind IN ('email', 'combined') AND _email IS NULL THEN RAISE EXCEPTION 'ADMIN_NO_EMAIL' USING ERRCODE = '22023'; END IF;
  _exp := CASE WHEN _days IS NULL OR _days <= 0 THEN NULL ELSE now() + make_interval(days => least(_days, 3650)) END;
  IF _kind = 'ip' THEN _exp := now() + make_interval(days => least(greatest(coalesce(_days, 7), 1), 30)); END IF;
  INSERT INTO public.account_bans (kind, email_hash, ip_hash, reason, source_user_id, created_by, expires_at)
  VALUES (_kind,
          CASE WHEN _kind IN ('email', 'combined') THEN public.ban_hash('email', _email) END,
          CASE WHEN _kind IN ('ip', 'combined') THEN public.ban_hash('ip', _ip) END,
          btrim(_reason), _user_id, auth.uid(), _exp)
  RETURNING id INTO _id;
  PERFORM set_config('cs2.deactivation_reason', 'ban', true);
  UPDATE public.profiles SET status = 'inactive' WHERE id = _user_id AND status::text = 'active';
  INSERT INTO public.admin_audit_logs (admin_user_id, action, target_user_id, metadata)
  VALUES (auth.uid(), 'account_banned', _user_id,
          jsonb_build_object('ban_id', _id, 'kind', _kind, 'expires_at', _exp));
  RETURN _id;
END $$;
REVOKE ALL ON FUNCTION public.admin_ban_account(uuid, text, text, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_ban_account(uuid, text, text, int) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_revoke_ban(_ban_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  UPDATE public.account_bans SET revoked_at = now(), revoked_by = auth.uid(), revoke_reason = btrim(_reason)
   WHERE id = _ban_id AND revoked_at IS NULL;
  INSERT INTO public.admin_audit_logs (admin_user_id, action, target_user_id, metadata)
  VALUES (auth.uid(), 'account_ban_revoked', NULL, jsonb_build_object('ban_id', _ban_id));
END $$;
REVOKE ALL ON FUNCTION public.admin_revoke_ban(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_revoke_ban(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_list_bans()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id', b.id, 'kind', b.kind, 'reason', b.reason, 'createdAt', b.created_at, 'expiresAt', b.expires_at,
      'revokedAt', b.revoked_at, 'revokeReason', b.revoke_reason,
      'active', b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > now()),
      'sourceNickname', (SELECT nickname FROM public.profiles WHERE id = b.source_user_id))
      ORDER BY b.created_at DESC) FROM public.account_bans b), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.admin_list_bans() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_bans() TO authenticated, service_role;

-- ── 4. 30-day inactivity ──────────────────────────────────────────────────────────────────
-- Exclusions: administrators, accounts younger than 30 days, accounts already inactive.
CREATE OR REPLACE FUNCTION public.account_inactivity_candidates(_stage text, _limit int DEFAULT 200)
RETURNS TABLE (user_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id FROM public.profiles p
   LEFT JOIN public.account_lifecycle l ON l.user_id = p.id
   WHERE p.status::text = 'active'
     AND p.role::text NOT IN ('admin', 'admin_master')
     AND p.created_at < now() - interval '30 days'
     AND coalesce(p.last_login_at, p.created_at) <
         CASE WHEN _stage = 'warn' THEN now() - interval '23 days' ELSE now() - interval '30 days' END
     AND (_stage <> 'warn' OR l.inactivity_warned_at IS NULL
          OR l.inactivity_warned_at < coalesce(p.last_login_at, p.created_at))
     AND (_stage <> 'deactivate' OR (l.inactivity_warned_at IS NOT NULL
          AND l.inactivity_warned_at > coalesce(p.last_login_at, p.created_at)
          AND l.inactivity_warned_at < now() - interval '6 days'))
   ORDER BY p.created_at LIMIT greatest(1, least(_limit, 1000))
$$;
REVOKE ALL ON FUNCTION public.account_inactivity_candidates(text, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_inactivity_candidates(text, int) TO service_role;

CREATE OR REPLACE FUNCTION public.account_mark_warned(_user_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.account_lifecycle (user_id, inactivity_warned_at) VALUES (_user_id, now())
  ON CONFLICT (user_id) DO UPDATE SET inactivity_warned_at = now(), updated_at = now();
$$;
REVOKE ALL ON FUNCTION public.account_mark_warned(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_mark_warned(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.account_deactivate_inactive(_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.account_inactivity_candidates('deactivate', 1000) c WHERE c.user_id = _user_id) THEN
    RETURN false;
  END IF;
  PERFORM set_config('cs2.deactivation_reason', 'inactivity', true);
  UPDATE public.profiles SET status = 'inactive' WHERE id = _user_id AND status::text = 'active';
  INSERT INTO public.account_lifecycle_events (action, user_id) VALUES ('deactivated_inactivity', _user_id);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.account_deactivate_inactive(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_deactivate_inactive(uuid) TO service_role;

-- ── 5. reactivation (deactivated for inactivity only) ─────────────────────────────────────
-- The caller's own state: whether the restricted reactivation session applies.
CREATE OR REPLACE FUNCTION public.my_reactivation_state()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'eligible', p.status::text = 'inactive' AND l.deactivation_reason = 'inactivity',
    'deactivatedAt', l.deactivated_at)
    FROM public.profiles p LEFT JOIN public.account_lifecycle l ON l.user_id = p.id
   WHERE p.id = auth.uid()
$$;
REVOKE ALL ON FUNCTION public.my_reactivation_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_reactivation_state() TO authenticated;

-- Reactivates ONLY when a demo of the caller, created after the deactivation, finished
-- processing validly (status processed, attached to the caller, not superseded).
CREATE OR REPLACE FUNCTION public.reactivate_my_account()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _l public.account_lifecycle;
BEGIN
  SELECT * INTO _l FROM public.account_lifecycle WHERE user_id = auth.uid();
  IF NOT FOUND OR _l.deactivation_reason IS DISTINCT FROM 'inactivity' THEN RETURN false; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.demo_jobs j
     WHERE j.user_id = auth.uid() AND j.status::text = 'processed' AND j.created_at > _l.deactivated_at
       AND j.match_id IS NOT NULL AND j.superseded_by_job_id IS NULL
       AND j.attachment_state = 'attached') THEN
    RETURN false;
  END IF;
  UPDATE public.profiles SET status = 'active' WHERE id = auth.uid() AND status::text = 'inactive';
  INSERT INTO public.account_lifecycle_events (action, user_id) VALUES ('reactivated_by_demo', auth.uid());
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.reactivate_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reactivate_my_account() TO authenticated;

-- ── 6. permanent deletion (inactive accounts only) ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.account_deletion_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  requested_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 500),
  mode text NOT NULL CHECK (mode IN ('erase', 'anonymize')),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'running', 'done', 'failed')),
  step text NULL,
  impact jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text NULL CHECK (error IS NULL OR char_length(error) <= 200),
  attempts int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS account_deletion_jobs_open_idx
  ON public.account_deletion_jobs (user_id) WHERE state IN ('pending', 'running');
ALTER TABLE public.account_deletion_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletion_jobs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_deletion_jobs TO service_role;

-- minimized record of deleted accounts: no e-mail, no nickname, no IP
CREATE TABLE IF NOT EXISTS public.deleted_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL UNIQUE,
  ref text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('erase', 'anonymize')),
  reason text NOT NULL,
  deleted_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  summary jsonb NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.deleted_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.deleted_accounts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.deleted_accounts TO service_role;

-- impact of deleting an account (also tells which mode is possible)
CREATE OR REPLACE FUNCTION public.account_deletion_impact(_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _players uuid[]; _r jsonb; _blockers text[] := '{}'; _immutable int; _shared int;
BEGIN
  SELECT coalesce(array_agg(id), '{}') INTO _players FROM public.player_profiles WHERE user_id = _user_id;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user_id) THEN _blockers := array_append(_blockers, 'NOT_FOUND'); END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = _user_id AND status::text <> 'inactive') THEN _blockers := array_append(_blockers, 'NOT_INACTIVE'); END IF;
  IF public.is_admin_master(_user_id) OR EXISTS (SELECT 1 FROM public.profiles WHERE id = _user_id AND role::text IN ('admin','admin_master'))
    THEN _blockers := array_append(_blockers, 'IS_ADMIN'); END IF;
  IF EXISTS (SELECT 1 FROM public.teams WHERE owner_user_id = _user_id AND status <> 'purged') THEN _blockers := array_append(_blockers, 'OWNS_TEAM'); END IF;
  IF EXISTS (SELECT 1 FROM public.demo_jobs WHERE user_id = _user_id AND status::text IN ('pending', 'processing', 'cancel_requested'))
    THEN _blockers := array_append(_blockers, 'JOBS_IN_FLIGHT'); END IF;
  IF EXISTS (SELECT 1 FROM public.uploads o WHERE o.user_id <> _user_id AND o.controlled_replay_source_upload_id IN
             (SELECT id FROM public.uploads WHERE user_id = _user_id)) THEN _blockers := array_append(_blockers, 'REPLAY_SOURCE'); END IF;
  SELECT (SELECT count(*) FROM public.raw_admission_decisions d JOIN public.demo_jobs j ON j.id = d.job_id WHERE j.user_id = _user_id)
       + (SELECT count(*) FROM public.h3e_attempt_authorizations a JOIN public.demo_jobs j ON j.id = a.job_id WHERE j.user_id = _user_id)
       + (SELECT count(*) FROM public.canonical_match_quarantine q JOIN public.matches m ON m.id = q.match_id WHERE m.player_id = ANY(_players))
    INTO _immutable;
  SELECT count(*) INTO _shared FROM public.matches m WHERE m.player_id = ANY(_players) AND (
      EXISTS (SELECT 1 FROM public.match_participants mp WHERE mp.match_id = m.id
               AND mp.internal_player_id IS NOT NULL AND NOT (mp.internal_player_id = ANY(_players)))
   OR EXISTS (SELECT 1 FROM public.match_metrics mm WHERE mm.match_id = m.id AND NOT (mm.player_id = ANY(_players))));
  _r := jsonb_build_object(
    'blockers', to_jsonb(_blockers),
    'mode', CASE WHEN _immutable > 0 THEN 'anonymize' ELSE 'erase' END,
    'immutableEvidence', _immutable,
    'uploads', (SELECT count(*) FROM public.uploads WHERE user_id = _user_id),
    'matches', (SELECT count(*) FROM public.matches WHERE player_id = ANY(_players)),
    'sharedMatchesPreserved', _shared,
    'coachConversations', (SELECT count(*) FROM public.coach_conversations WHERE player_id = ANY(_players)),
    'teamMemberships', (SELECT count(*) FROM public.team_members WHERE user_id = _user_id AND left_at IS NULL));
  RETURN _r;
END $$;
REVOKE ALL ON FUNCTION public.account_deletion_impact(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_deletion_impact(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_account_deletion_impact(_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r jsonb;
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  _r := public.account_deletion_impact(_user_id);
  IF _user_id = auth.uid() THEN _r := jsonb_set(_r, '{blockers}', (_r->'blockers') || '"SELF"'::jsonb); END IF;
  RETURN _r;
END $$;
REVOKE ALL ON FUNCTION public.admin_account_deletion_impact(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_account_deletion_impact(uuid) TO authenticated, service_role;

-- request (idempotent: an open job for the account is returned as is)
CREATE OR REPLACE FUNCTION public.admin_request_account_deletion(_user_id uuid, _confirm_email text, _reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _impact jsonb; _id uuid; _email text;
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  IF _user_id = auth.uid() THEN RAISE EXCEPTION 'ADMIN_SELF_DELETE' USING ERRCODE = '42501'; END IF;
  SELECT email INTO _email FROM public.profiles WHERE id = _user_id;
  IF _email IS NULL OR lower(btrim(_confirm_email)) <> lower(_email) THEN
    RAISE EXCEPTION 'ADMIN_CONFIRMATION_MISMATCH' USING ERRCODE = '22023';
  END IF;
  SELECT id INTO _id FROM public.account_deletion_jobs WHERE user_id = _user_id AND state IN ('pending', 'running');
  IF _id IS NOT NULL THEN RETURN _id; END IF;
  _impact := public.account_deletion_impact(_user_id);
  IF jsonb_array_length(_impact->'blockers') > 0 THEN
    RAISE EXCEPTION 'ADMIN_DELETION_BLOCKED:%', (SELECT string_agg(x, ',') FROM jsonb_array_elements_text(_impact->'blockers') x)
      USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.account_deletion_jobs (user_id, requested_by, reason, mode, impact)
  VALUES (_user_id, auth.uid(), btrim(_reason), _impact->>'mode', _impact) RETURNING id INTO _id;
  INSERT INTO public.admin_audit_logs (admin_user_id, action, target_user_id, metadata)
  VALUES (auth.uid(), 'account_deletion_requested', _user_id,
          jsonb_build_object('job_id', _id, 'mode', _impact->>'mode'));
  RETURN _id;
END $$;
REVOKE ALL ON FUNCTION public.admin_request_account_deletion(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_request_account_deletion(uuid, text, text) TO authenticated, service_role;

-- database part of a job (service): re-checks, preserves shared matches, removes own data.
-- Returns the storage prefixes to clean. Auth deletion/anonymization is done by the server.
CREATE OR REPLACE FUNCTION public.account_deletion_prepare(_job_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _j public.account_deletion_jobs; _impact jsonb; _players uuid[]; _preserved int; _uploads text[];
BEGIN
  SELECT * INTO _j FROM public.account_deletion_jobs WHERE id = _job_id FOR UPDATE;
  IF NOT FOUND OR _j.state NOT IN ('pending', 'running') THEN RETURN jsonb_build_object('skip', true); END IF;
  _impact := public.account_deletion_impact(_j.user_id);
  IF jsonb_array_length(_impact->'blockers') > 0 THEN
    UPDATE public.account_deletion_jobs SET state = 'failed', step = 'precheck', finished_at = now(),
      error = left('BLOCKED:' || (SELECT string_agg(x, ',') FROM jsonb_array_elements_text(_impact->'blockers') x), 200)
     WHERE id = _job_id;
    RETURN jsonb_build_object('failed', true);
  END IF;
  UPDATE public.account_deletion_jobs SET state = 'running', step = 'database', attempts = attempts + 1, mode = _impact->>'mode'
   WHERE id = _job_id;
  SELECT coalesce(array_agg(id), '{}') INTO _players FROM public.player_profiles WHERE user_id = _j.user_id;
  -- other players' data stays: shared matches lose their owner instead of being deleted
  UPDATE public.matches m SET player_id = NULL WHERE m.player_id = ANY(_players) AND (
      EXISTS (SELECT 1 FROM public.match_participants mp WHERE mp.match_id = m.id
               AND mp.internal_player_id IS NOT NULL AND NOT (mp.internal_player_id = ANY(_players)))
   OR EXISTS (SELECT 1 FROM public.match_metrics mm WHERE mm.match_id = m.id AND NOT (mm.player_id = ANY(_players))));
  GET DIAGNOSTICS _preserved = ROW_COUNT;
  SELECT coalesce(array_agg(storage_path), '{}') INTO _uploads FROM public.uploads
   WHERE user_id = _j.user_id AND storage_path IS NOT NULL;
  -- personal data that never feeds other users
  DELETE FROM public.coach_conversations WHERE player_id = ANY(_players);
  DELETE FROM public.player_identities WHERE player_id = ANY(_players);
  DELETE FROM public.account_network WHERE user_id = _j.user_id;
  UPDATE public.team_members SET left_at = coalesce(left_at, now()) WHERE user_id = _j.user_id;
  IF _impact->>'mode' = 'erase' THEN
    -- RESTRICT references among the account's own rows are cut first, then the mutable
    -- evidence of its own uploads/jobs (immutable ledgers would have selected 'anonymize')
    UPDATE public.demo_jobs SET supersedes_job_id = NULL, superseded_by_job_id = NULL
     WHERE user_id = _j.user_id AND (supersedes_job_id IS NOT NULL OR superseded_by_job_id IS NOT NULL);
    UPDATE public.uploads SET supersedes_job_id = NULL WHERE user_id = _j.user_id AND supersedes_job_id IS NOT NULL;
    DELETE FROM public.raw_evidence_artifacts
     WHERE upload_id IN (SELECT id FROM public.uploads WHERE user_id = _j.user_id)
        OR job_id IN (SELECT id FROM public.demo_jobs WHERE user_id = _j.user_id);
  ELSE
    -- immutable forensic ledgers keep the pseudonymous job rows; everything personal is scrubbed
    UPDATE public.player_profiles SET nickname = NULL, public_profile = false WHERE user_id = _j.user_id;
    UPDATE public.profiles SET nickname = NULL, display_name = NULL, avatar_url = NULL, country = NULL
     WHERE id = _j.user_id;
  END IF;
  UPDATE public.account_deletion_jobs
     SET step = 'storage', impact = impact || jsonb_build_object('preservedMatches', _preserved)
   WHERE id = _job_id;
  RETURN jsonb_build_object('userId', _j.user_id, 'mode', _impact->>'mode', 'uploads', to_jsonb(_uploads),
                            'preserved', _preserved);
END $$;
REVOKE ALL ON FUNCTION public.account_deletion_prepare(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_deletion_prepare(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.account_deletion_finish(_job_id uuid, _ok boolean, _error text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _j public.account_deletion_jobs;
BEGIN
  SELECT * INTO _j FROM public.account_deletion_jobs WHERE id = _job_id FOR UPDATE;
  IF NOT FOUND OR _j.state <> 'running' THEN RETURN; END IF;
  IF _ok THEN
    UPDATE public.account_deletion_jobs SET state = 'done', step = 'done', finished_at = now(), error = NULL WHERE id = _job_id;
    INSERT INTO public.deleted_accounts (job_id, ref, mode, reason, deleted_by, summary)
    VALUES (_job_id, left(encode(extensions.digest(_j.user_id::text, 'sha256'), 'hex'), 12), _j.mode, _j.reason, _j.requested_by,
            _j.impact - 'blockers')
    ON CONFLICT (job_id) DO NOTHING;
    IF _j.requested_by IS NOT NULL THEN
      INSERT INTO public.admin_audit_logs (admin_user_id, action, target_user_id, metadata)
      VALUES (_j.requested_by, 'account_deleted', NULL, jsonb_build_object('job_id', _job_id, 'mode', _j.mode));
    END IF;
    INSERT INTO public.account_lifecycle_events (action, user_id, metadata)
    VALUES ('account_deleted', NULL, jsonb_build_object('job_id', _job_id, 'mode', _j.mode));
  ELSE
    UPDATE public.account_deletion_jobs
       SET state = CASE WHEN attempts >= 5 THEN 'failed' ELSE 'pending' END, error = left(_error, 200)
     WHERE id = _job_id;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.account_deletion_finish(uuid, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_deletion_finish(uuid, boolean, text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_list_deleted_accounts()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'deleted', coalesce((SELECT jsonb_agg(jsonb_build_object('ref', d.ref, 'mode', d.mode, 'reason', d.reason,
        'deletedAt', d.deleted_at, 'summary', d.summary) ORDER BY d.deleted_at DESC) FROM public.deleted_accounts d), '[]'::jsonb),
    'jobs', coalesce((SELECT jsonb_agg(jsonb_build_object('id', j.id, 'state', j.state, 'step', j.step, 'mode', j.mode,
        'error', j.error, 'createdAt', j.created_at) ORDER BY j.created_at DESC)
        FROM public.account_deletion_jobs j WHERE j.state <> 'done'), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.admin_list_deleted_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_deleted_accounts() TO authenticated, service_role;

-- ── 7. retention: IPs older than 180 days are cleared ─────────────────────────────────────
CREATE OR REPLACE FUNCTION public.account_network_retention()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n int;
BEGIN
  UPDATE public.account_network SET created_ip = NULL WHERE created_ip_at < now() - interval '180 days' AND created_ip IS NOT NULL;
  UPDATE public.account_network SET last_ip = NULL WHERE last_ip_at < now() - interval '180 days' AND last_ip IS NOT NULL;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;
REVOKE ALL ON FUNCTION public.account_network_retention() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_network_retention() TO service_role;

-- daily: lifecycle e-mails/deactivation and deletion jobs run in the app (needs e-mail and
-- Storage); the database retention runs here.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'account-network-retention';
    PERFORM cron.schedule('account-network-retention', '41 3 * * *', 'SELECT public.account_network_retention()');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'account-lifecycle';
    PERFORM cron.schedule('account-lifecycle', '17 * * * *', $job$
      select net.http_post(
        url := 'https://gamepro.network/api/public/account-lifecycle-cron',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization',
                   'Bearer ' || (select token from private.pipeline_scheduler_secret where id = true)),
        body := '{}'::jsonb, timeout_milliseconds := 30000) as request_id;
    $job$);
  END IF;
END $$;

-- ── 8. sign-in enforcement helper (service): a banned account is deactivated (reason ban) ──
CREATE OR REPLACE FUNCTION public.account_block_banned(_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.is_admin_master(_user_id) THEN RETURN; END IF;
  PERFORM set_config('cs2.deactivation_reason', 'ban', true);
  UPDATE public.profiles SET status = 'inactive' WHERE id = _user_id AND status::text = 'active';
  INSERT INTO public.account_lifecycle_events (action, user_id) VALUES ('blocked_by_ban', _user_id);
END $$;
REVOKE ALL ON FUNCTION public.account_block_banned(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_block_banned(uuid) TO service_role;

-- admin master: the account's lifecycle state (for the user page)
CREATE OR REPLACE FUNCTION public.admin_account_lifecycle(_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT jsonb_build_object('reason', l.deactivation_reason, 'deactivatedAt', l.deactivated_at,
            'warnedAt', l.inactivity_warned_at, 'reactivatedAt', l.reactivated_at)
            FROM public.account_lifecycle l WHERE l.user_id = _user_id);
END $$;
REVOKE ALL ON FUNCTION public.admin_account_lifecycle(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_account_lifecycle(uuid) TO authenticated, service_role;
