-- Application manuelle après 001–004. Aucune reprise des conversations locales.
BEGIN;

CREATE TABLE IF NOT EXISTS private.analytics_start (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  started_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO private.analytics_start DEFAULT VALUES ON CONFLICT DO NOTHING;

-- Aucun texte, réponse, titre de conversation, adresse IP ou e-mail.
CREATE TABLE IF NOT EXISTS private.question_events (
  actor uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  student boolean NOT NULL,
  satisfied boolean,
  PRIMARY KEY (actor, request_id)
);
CREATE INDEX IF NOT EXISTS question_events_time ON private.question_events(submitted_at);
CREATE TABLE IF NOT EXISTS private.admin_notices (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('registration','upload','deletion','completed','failed')),
  title text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS private.admin_notice_reads (
  admin_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  notice_id bigint NOT NULL REFERENCES private.admin_notices(id) ON DELETE CASCADE,
  PRIMARY KEY (admin_id, notice_id)
);
-- Variations nettes des stocks, suppressions comprises.
CREATE TABLE IF NOT EXISTS private.admin_daily_changes (
  day date PRIMARY KEY,
  users_delta int NOT NULL DEFAULT 0,
  docs_delta int NOT NULL DEFAULT 0
);
ALTER TABLE private.analytics_start ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.question_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.admin_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.admin_notice_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.admin_daily_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.analytics_start, private.question_events, private.admin_notices,
  private.admin_notice_reads, private.admin_daily_changes FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_question_event(actor_id uuid, event_id uuid, submitted timestamptz)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO private.question_events(actor,request_id,student,submitted_at)
    SELECT p.id,event_id,p.role='student',submitted FROM public.profiles p
    WHERE p.id=actor_id AND p.role IN ('student','admin')
  ON CONFLICT DO NOTHING;
$$;

CREATE OR REPLACE FUNCTION private.capture_admin_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  kind_value text;
  doc_title text;
  delta integer := CASE WHEN TG_OP='INSERT' THEN 1 ELSE -1 END;
BEGIN
  IF TG_TABLE_NAME IN ('profiles','documents') AND TG_OP IN ('INSERT','DELETE') THEN
    INSERT INTO private.admin_daily_changes AS c(day,users_delta,docs_delta)
      VALUES ((now() AT TIME ZONE 'UTC')::date,
        CASE WHEN TG_TABLE_NAME='profiles' THEN delta ELSE 0 END,
        CASE WHEN TG_TABLE_NAME='documents' THEN delta ELSE 0 END)
      ON CONFLICT(day) DO UPDATE SET users_delta=c.users_delta+excluded.users_delta,
        docs_delta=c.docs_delta+excluded.docs_delta;
  END IF;
  IF TG_TABLE_NAME='profiles' THEN
    IF TG_OP='INSERT' AND NEW.role='student' THEN kind_value := 'registration'; END IF;
  ELSIF TG_TABLE_NAME='documents' THEN
    IF TG_OP='DELETE' THEN
      kind_value := 'deletion';
      doc_title := OLD.title;
    ELSIF NEW.upload_state='uploaded' AND (TG_OP='INSERT' OR OLD.upload_state IS DISTINCT FROM NEW.upload_state) THEN
      kind_value := 'upload';
      doc_title := NEW.title;
    END IF;
  ELSIF TG_TABLE_NAME='document_indexing_jobs' THEN
    IF NEW.state IN ('completed','failed') AND OLD.state IS DISTINCT FROM NEW.state THEN
      kind_value := NEW.state;
      SELECT title INTO doc_title FROM public.documents WHERE id=NEW.document_id;
    END IF;
  END IF;
  IF kind_value IS NOT NULL THEN
    INSERT INTO private.admin_notices(kind,title) VALUES(kind_value,doc_title);
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE TRIGGER admin_profile_change AFTER INSERT OR DELETE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION private.capture_admin_change();
CREATE OR REPLACE TRIGGER admin_document_change AFTER INSERT OR UPDATE OF upload_state OR DELETE ON public.documents
FOR EACH ROW EXECUTE FUNCTION private.capture_admin_change();
CREATE OR REPLACE TRIGGER admin_index_change AFTER UPDATE OF state ON public.document_indexing_jobs
FOR EACH ROW EXECUTE FUNCTION private.capture_admin_change();

CREATE OR REPLACE FUNCTION public.admin_activity(admin_actor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'UTC')::date;
  first_day date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=admin_actor AND role='admin') THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE='42501';
  END IF;
  SELECT (started_at AT TIME ZONE 'UTC')::date INTO first_day FROM private.analytics_start;
  RETURN (
    WITH events AS (
      SELECT (submitted_at AT TIME ZONE 'UTC')::date AS day,actor,student
      FROM private.question_events WHERE submitted_at >= ((today-59)::timestamp AT TIME ZONE 'UTC')
        AND submitted_at <= now()
    ), daily AS (
      SELECT day,count(*) AS questions FROM events GROUP BY day
    ), calendar AS (
      SELECT today-i AS day FROM generate_series(0,least(59,today-first_day)) AS i
    )
    SELECT jsonb_build_object(
      'start',first_day,
      'days',(SELECT jsonb_agg(jsonb_build_object('date',day,'questions',coalesce(questions,0)) ORDER BY day)
        FROM calendar LEFT JOIN daily USING(day)),
      'active',(SELECT count(DISTINCT actor) FROM events WHERE student AND day>=today-6),
      'previousActive',(SELECT count(DISTINCT actor) FROM events WHERE student AND day BETWEEN today-13 AND today-7),
      'usersDelta',(SELECT coalesce(sum(users_delta),0) FROM private.admin_daily_changes WHERE day>=today-6),
      'docsDelta',(SELECT coalesce(sum(docs_delta),0) FROM private.admin_daily_changes WHERE day>=today-6),
      'satisfaction',(SELECT round(100*avg(satisfied::int),1) FROM private.question_events WHERE satisfied IS NOT NULL)
    )
  );
END;
$$;

-- NULL = lecture, 0 = tout marquer comme lu, sinon une seule notification.
CREATE OR REPLACE FUNCTION public.admin_inbox(admin_actor uuid, mark_id bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=admin_actor AND role='admin') THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF mark_id IS NOT NULL THEN
    INSERT INTO private.admin_notice_reads(admin_id,notice_id)
      SELECT admin_actor,id FROM private.admin_notices WHERE mark_id=0 OR id=mark_id
      ON CONFLICT DO NOTHING;
  END IF;
  RETURN (
    WITH inbox AS (
      SELECT n.id,n.kind,n.title,n.created_at,r.notice_id IS NOT NULL AS read
      FROM private.admin_notices n LEFT JOIN private.admin_notice_reads r
        ON r.notice_id=n.id AND r.admin_id=admin_actor
    )
    SELECT jsonb_build_object(
      'unread',(SELECT count(*) FROM inbox WHERE NOT read),
      'items',coalesce((SELECT jsonb_agg(to_jsonb(item) ORDER BY item.id DESC)
        FROM (SELECT * FROM inbox ORDER BY id DESC LIMIT 50) AS item),'[]'::jsonb)
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION private.capture_admin_change() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_question_event(uuid,uuid,timestamptz),
  public.admin_activity(uuid),public.admin_inbox(uuid,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_question_event(uuid,uuid,timestamptz),
  public.admin_activity(uuid),public.admin_inbox(uuid,bigint) TO service_role;
COMMIT;
