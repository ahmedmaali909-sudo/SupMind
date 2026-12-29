-- Phase 4 : limitation distribuée et anti-doublons. Relecture/application MANUELLES.
-- Aucune modification de documents, embeddings, conversations ou politiques existantes.
BEGIN;
CREATE TABLE IF NOT EXISTS private.chat_user_limits (
    user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    window_start timestamptz NOT NULL DEFAULT now(),
    request_count integer NOT NULL DEFAULT 0 CHECK (request_count BETWEEN 0 AND 10),
    active_request_id uuid,
    active_until timestamptz
);
CREATE TABLE IF NOT EXISTS private.chat_request_receipts (
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    request_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(user_id,request_id)
);
CREATE INDEX IF NOT EXISTS chat_request_receipts_age ON private.chat_request_receipts(created_at);
ALTER TABLE private.chat_user_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.chat_request_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.chat_user_limits,private.chat_request_receipts FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.reserve_chat_request(request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); limits private.chat_user_limits%ROWTYPE;
BEGIN
    IF actor IS NULL OR auth.role() IS DISTINCT FROM 'authenticated'
        OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=actor AND p.role IN ('student','admin')) THEN
        RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE='42501';
    END IF;
    IF request_id IS NULL THEN RAISE EXCEPTION 'REQUEST_REQUIRED'; END IF;
    INSERT INTO private.chat_user_limits(user_id) VALUES(actor) ON CONFLICT DO NOTHING;
    SELECT * INTO limits FROM private.chat_user_limits x WHERE x.user_id=actor FOR UPDATE;
    DELETE FROM private.chat_request_receipts x WHERE x.user_id=actor AND x.created_at<now()-interval '15 minutes';
    IF EXISTS(SELECT 1 FROM private.chat_request_receipts x WHERE x.user_id=actor AND x.request_id=reserve_chat_request.request_id) THEN
        RETURN jsonb_build_object('outcome','duplicate','retryAfter',1);
    END IF;
    IF limits.active_until>now() THEN
        RETURN jsonb_build_object('outcome','busy','retryAfter',greatest(1,ceil(extract(epoch FROM limits.active_until-now()))::integer));
    END IF;
    IF limits.window_start<=now()-interval '60 seconds' THEN limits.window_start:=now(); limits.request_count:=0; END IF;
    IF limits.request_count>=10 THEN
        RETURN jsonb_build_object('outcome','rate_limited','retryAfter',greatest(1,ceil(extract(epoch FROM limits.window_start+interval '60 seconds'-now()))::integer));
    END IF;
    INSERT INTO private.chat_request_receipts(user_id,request_id) VALUES(actor,reserve_chat_request.request_id);
    UPDATE private.chat_user_limits SET window_start=limits.window_start,request_count=limits.request_count+1,
        active_request_id=reserve_chat_request.request_id,active_until=now()+interval '90 seconds' WHERE user_id=actor;
    RETURN jsonb_build_object('outcome','accepted');
END;
$$;
CREATE OR REPLACE FUNCTION public.release_chat_request(request_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
    IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
    UPDATE private.chat_user_limits SET active_request_id=NULL,active_until=NULL
        WHERE user_id=auth.uid() AND active_request_id=release_chat_request.request_id;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_chat_request(uuid),public.release_chat_request(uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.reserve_chat_request(uuid),public.release_chat_request(uuid) TO authenticated;
COMMIT;
