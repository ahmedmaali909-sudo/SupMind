-- Appliquer manuellement après 005.
BEGIN;
CREATE TABLE IF NOT EXISTS public.admin_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  enabled boolean NOT NULL DEFAULT true,
  maintenance boolean NOT NULL DEFAULT false,
  pdf_mib integer NOT NULL DEFAULT 20 CHECK(pdf_mib BETWEEN 1 AND 20),
  chat_rate integer NOT NULL DEFAULT 10 CHECK(chat_rate BETWEEN 1 AND 10),
  language text NOT NULL DEFAULT 'fr' CHECK(language IN ('fr','ar','en')),
  registrations boolean NOT NULL DEFAULT true,
  documents boolean NOT NULL DEFAULT true,
  indexing boolean NOT NULL DEFAULT true
);
INSERT INTO public.admin_settings DEFAULT VALUES ON CONFLICT DO NOTHING;
ALTER TABLE public.admin_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_settings FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,UPDATE ON public.admin_settings TO service_role;

CREATE OR REPLACE FUNCTION public.chat_policy() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('enabled',s.enabled,'maintenance',s.maintenance AND p.role<>'admin',
 'language',s.language,'rate',s.chat_rate) FROM public.admin_settings s
 JOIN public.profiles p ON p.id=auth.uid()
$$;
REVOKE ALL ON FUNCTION public.chat_policy() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.chat_policy() TO authenticated;

-- Storage contrôle aussi les transferts TUS déjà autorisés. Garder le plafond
-- initial du bucket si l'installation utilise une limite inférieure à 20 Mio.
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS storage_ceiling bigint;
UPDATE public.admin_settings SET storage_ceiling=least(20971520,
  coalesce((SELECT file_size_limit FROM storage.buckets WHERE id='documents'),20971520))
WHERE storage_ceiling IS NULL;
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS storage_lock_until timestamptz,
  ADD COLUMN IF NOT EXISTS storage_pending_limit bigint;

CREATE OR REPLACE FUNCTION private.pdf_size_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF greatest(NEW.upload_expected_size,NEW.file_size) >
   (SELECT pdf_mib*1048576 FROM public.admin_settings) THEN
   RAISE EXCEPTION 'PDF_SIZE_LIMIT' USING ERRCODE='22023';
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER configured_pdf_size BEFORE INSERT OR UPDATE OF upload_expected_size,file_size
ON public.documents FOR EACH ROW EXECUTE FUNCTION private.pdf_size_limit();

CREATE OR REPLACE FUNCTION private.notice_preference() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF (SELECT CASE NEW.kind WHEN 'registration' THEN registrations WHEN 'upload' THEN documents
 WHEN 'deletion' THEN documents ELSE indexing END FROM public.admin_settings) THEN RETURN NEW; END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER configured_notifications BEFORE INSERT ON private.admin_notices
FOR EACH ROW EXECUTE FUNCTION private.notice_preference();
REVOKE ALL ON FUNCTION private.notice_preference(), private.pdf_size_limit() FROM PUBLIC,anon,authenticated;

ALTER TABLE private.question_events ADD COLUMN IF NOT EXISTS answer_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS question_events_answer ON private.question_events(answer_id);
CREATE OR REPLACE FUNCTION public.register_answer(actor_id uuid,event_id uuid,submitted timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result uuid;
BEGIN
 PERFORM public.record_question_event(actor_id,event_id,submitted);
 UPDATE private.question_events SET answer_id=coalesce(answer_id,gen_random_uuid())
 WHERE actor=actor_id AND request_id=event_id RETURNING answer_id INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.register_answer(uuid,uuid,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.register_answer(uuid,uuid,timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.answer_vote(answer uuid,vote boolean DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE current_vote boolean;
BEGIN
 IF vote IS NULL THEN
   SELECT satisfied INTO current_vote FROM private.question_events WHERE actor=auth.uid() AND answer_id=answer;
 ELSE
   UPDATE private.question_events SET satisfied=vote WHERE actor=auth.uid() AND answer_id=answer RETURNING satisfied INTO current_vote;
 END IF;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('vote', current_vote);
END $$;
REVOKE ALL ON FUNCTION public.answer_vote(uuid,boolean) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.answer_vote(uuid,boolean) TO authenticated;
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
    IF limits.request_count>=(SELECT chat_rate FROM public.admin_settings) THEN
        RETURN jsonb_build_object('outcome','rate_limited','retryAfter',greatest(1,ceil(extract(epoch FROM limits.window_start+interval '60 seconds'-now()))::integer));
    END IF;
    INSERT INTO private.chat_request_receipts(user_id,request_id) VALUES(actor,reserve_chat_request.request_id);
    UPDATE private.chat_user_limits SET window_start=limits.window_start,request_count=limits.request_count+1,
        active_request_id=reserve_chat_request.request_id,active_until=now()+interval '90 seconds' WHERE user_id=actor;
    RETURN jsonb_build_object('outcome','accepted');
END;
$$;
COMMIT;
