-- GamePro Core plans → CS2 INSIGHTS (mission "Global Billing & Identity", 2026-12-21). Additive.
-- The GamePro Core is the only source of access rights. It sends a signed `entitlements.update` event with the
-- full current snapshot for this platform; we keep the newest per person (by `version`), so a repeated or late
-- event never overwrites a newer state. Only STORED: nothing in the app is gated by it yet (owner decision).
CREATE TABLE public.gamepro_entitlements (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  version bigint NOT NULL CHECK (version >= 0),
  entitlements jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(entitlements) = 'array'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.gamepro_entitlements ENABLE ROW LEVEL SECURITY;
CREATE POLICY gamepro_entitlements_select_own ON public.gamepro_entitlements
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
REVOKE INSERT, UPDATE, DELETE ON public.gamepro_entitlements FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.gamepro_entitlements_event(_subject text, _data jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  _uid uuid;
  _version bigint;
  _ents jsonb;
  _done int;
BEGIN
  IF _subject IS NULL OR _subject = '' THEN RAISE EXCEPTION 'SUBJECT_REQUIRED' USING ERRCODE = '22023'; END IF;
  IF coalesce(_data->>'version', '') !~ '^[0-9]{1,19}$' THEN RETURN jsonb_build_object('result', 'invalid'); END IF;
  _version := (_data->>'version')::bigint;
  _ents := CASE WHEN jsonb_typeof(_data->'entitlements') = 'array' THEN _data->'entitlements' END;
  IF _ents IS NULL OR jsonb_array_length(_ents) > 50 THEN RETURN jsonb_build_object('result', 'invalid'); END IF;
  -- Same person resolution as account events: issuer + subject, never e-mail.
  SELECT user_id INTO _uid FROM public.gamepro_user_ids_by_subject(_subject) LIMIT 1;
  IF _uid IS NULL THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  INSERT INTO public.gamepro_entitlements AS g (user_id, version, entitlements, updated_at)
  VALUES (_uid, _version, _ents, now())
  ON CONFLICT (user_id) DO UPDATE
    SET version = excluded.version, entitlements = excluded.entitlements, updated_at = now()
    WHERE g.version < excluded.version;
  GET DIAGNOSTICS _done = ROW_COUNT;
  RETURN jsonb_build_object('result', CASE WHEN _done > 0 THEN 'updated' ELSE 'stale' END);
END $$;
REVOKE EXECUTE ON FUNCTION public.gamepro_entitlements_event(text, jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamepro_entitlements_event(text, jsonb) TO service_role;

-- For the UI: the signed-in person's current GamePro access here (active or in grace period).
CREATE OR REPLACE FUNCTION public.my_gamepro_access()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'active', coalesce(jsonb_array_length(g.entitlements) > 0, false),
    'entitlements', coalesce(g.entitlements, '[]'::jsonb),
    'updated_at', g.updated_at)
  FROM (SELECT 1) one
  LEFT JOIN public.gamepro_entitlements g ON g.user_id = (SELECT auth.uid());
$$;
REVOKE EXECUTE ON FUNCTION public.my_gamepro_access() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_gamepro_access() TO authenticated;
