-- Phase 3 : migration transactionnelle, à appliquer MANUELLEMENT après 002.
-- Ne modifie ni vector(384), ni les politiques applicatives existantes.
-- Les anciennes lignes de fragments restent intactes et leurs références sont conservées.
BEGIN;

-- Précondition Supabase Storage : pas de création ni de modification de son schéma.
DO $$
BEGIN
    IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='storage' AND table_name='objects'
        AND column_name IN ('id','bucket_id','name','version'))<>4 THEN RAISE EXCEPTION 'STORAGE_CATALOG_REQUIRED'; END IF;
    IF NOT has_schema_privilege('service_role','storage','USAGE')
       OR NOT has_table_privilege('service_role','storage.objects','SELECT')
       OR NOT has_table_privilege('service_role','storage.objects','UPDATE') THEN RAISE EXCEPTION 'STORAGE_SERVICE_PERMISSIONS_REQUIRED'; END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.document_embedding_spaces (
    id text PRIMARY KEY,
    model_name text NOT NULL,
    model_revision text NOT NULL,
    runtime_version text NOT NULL,
    dimensions integer NOT NULL CHECK (dimensions=384),
    dtype text NOT NULL CHECK (dtype='q8'),
    pooling text NOT NULL CHECK (pooling='mean'),
    normalized boolean NOT NULL CHECK (normalized),
    passage_prefix text NOT NULL CHECK (passage_prefix='passage: '),
    query_prefix text NOT NULL CHECK (query_prefix='query: '),
    max_tokens integer NOT NULL CHECK (max_tokens=512),
    active boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS document_embedding_spaces_one_active
    ON public.document_embedding_spaces(active) WHERE active;
INSERT INTO public.document_embedding_spaces
    (id,model_name,model_revision,runtime_version,dimensions,dtype,pooling,normalized,passage_prefix,query_prefix,max_tokens,active)
VALUES ('multilingual-e5-small-761b726-q8-mean-l2-v1','Xenova/multilingual-e5-small',
    '761b726dd34fb83930e26aab4e9ac3899aa1fa78','4.3.2',384,'q8','mean',true,'passage: ','query: ',512,true)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.document_indexing_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- Pas de FK document_id : garder la trace d'une annulation après suppression.
    document_id uuid NOT NULL,
    requested_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    embedding_space_id text NOT NULL REFERENCES public.document_embedding_spaces(id) ON DELETE RESTRICT,
    state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','processing','completed','failed','cancelled')),
    file_path text NOT NULL,
    file_size bigint NOT NULL CHECK (file_size BETWEEN 16 AND 20971520),
    storage_object_id uuid NOT NULL,
    storage_object_version text NOT NULL,
    worker_id uuid,
    lease_token uuid,
    lease_expires_at timestamptz,
    attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 3),
    page_count integer CHECK (page_count BETWEEN 1 AND 200),
    chunk_count integer CHECK (chunk_count BETWEEN 1 AND 256),
    duration_ms integer CHECK (duration_ms BETWEEN 0 AND 600000),
    error_code text,
    started_at timestamptz,
    completed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS document_indexing_jobs_one_active
    ON public.document_indexing_jobs(document_id) WHERE state IN ('queued','processing');
CREATE INDEX IF NOT EXISTS document_indexing_jobs_queue ON public.document_indexing_jobs(state,created_at);

ALTER TABLE public.documents
    ADD COLUMN IF NOT EXISTS indexing_job_id uuid,
    ADD COLUMN IF NOT EXISTS active_index_generation_id uuid,
    ADD COLUMN IF NOT EXISTS embedding_space_id text,
    ADD COLUMN IF NOT EXISTS embedding_model text,
    ADD COLUMN IF NOT EXISTS embedding_model_revision text,
    ADD COLUMN IF NOT EXISTS embedding_dimensions integer,
    ADD COLUMN IF NOT EXISTS indexed_page_count integer,
    ADD COLUMN IF NOT EXISTS indexed_chunk_count integer,
    ADD COLUMN IF NOT EXISTS index_duration_ms integer,
    ADD COLUMN IF NOT EXISTS indexed_at timestamptz,
    ADD COLUMN IF NOT EXISTS index_error_code text,
    ADD COLUMN IF NOT EXISTS index_valid boolean NOT NULL DEFAULT false;
ALTER TABLE public.document_chunks
    ADD COLUMN IF NOT EXISTS index_generation_id uuid,
    ADD COLUMN IF NOT EXISTS embedding_space_id text;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.documents'::regclass AND conname='documents_indexing_job_fk') THEN
        ALTER TABLE public.documents ADD CONSTRAINT documents_indexing_job_fk
            FOREIGN KEY (indexing_job_id) REFERENCES public.document_indexing_jobs(id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.documents'::regclass AND conname='documents_active_generation_fk') THEN
        ALTER TABLE public.documents ADD CONSTRAINT documents_active_generation_fk
            FOREIGN KEY (active_index_generation_id) REFERENCES public.document_indexing_jobs(id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.documents'::regclass AND conname='documents_embedding_space_fk') THEN
        ALTER TABLE public.documents ADD CONSTRAINT documents_embedding_space_fk
            FOREIGN KEY (embedding_space_id) REFERENCES public.document_embedding_spaces(id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.document_chunks'::regclass AND conname='document_chunks_generation_fk') THEN
        ALTER TABLE public.document_chunks ADD CONSTRAINT document_chunks_generation_fk
            FOREIGN KEY (index_generation_id) REFERENCES public.document_indexing_jobs(id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.document_chunks'::regclass AND conname='document_chunks_embedding_space_fk') THEN
        ALTER TABLE public.document_chunks ADD CONSTRAINT document_chunks_embedding_space_fk
            FOREIGN KEY (embedding_space_id) REFERENCES public.document_embedding_spaces(id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.document_chunks'::regclass AND conname='document_chunks_generation_pair_check') THEN
        ALTER TABLE public.document_chunks ADD CONSTRAINT document_chunks_generation_pair_check
            CHECK ((index_generation_id IS NULL) = (embedding_space_id IS NULL));
    END IF;
END;
$$;
-- Nécessaire pour conserver les générations antérieures et les message_sources qui les citent.
ALTER TABLE public.document_chunks DROP CONSTRAINT IF EXISTS document_chunks_document_chunk_unique;
CREATE UNIQUE INDEX IF NOT EXISTS document_chunks_generation_chunk_unique
    ON public.document_chunks(document_id,index_generation_id,chunk_index) WHERE index_generation_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS document_chunks_legacy_chunk_unique
    ON public.document_chunks(document_id,chunk_index) WHERE index_generation_id IS NULL;
CREATE INDEX IF NOT EXISTS document_chunks_generation_index ON public.document_chunks(index_generation_id);

ALTER TABLE public.document_embedding_spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_indexing_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.document_embedding_spaces, public.document_indexing_jobs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.document_embedding_spaces, public.document_indexing_jobs TO service_role;

CREATE OR REPLACE FUNCTION private.require_indexing_service() RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'SERVICE_REQUIRED' USING ERRCODE='42501'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.protect_embedding_space() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
    RAISE EXCEPTION 'EMBEDDING_SPACE_IMMUTABLE';
END;
$$;
DROP TRIGGER IF EXISTS protect_embedding_space ON public.document_embedding_spaces;
CREATE TRIGGER protect_embedding_space BEFORE UPDATE OR DELETE ON public.document_embedding_spaces
    FOR EACH ROW EXECUTE FUNCTION private.protect_embedding_space();

CREATE OR REPLACE FUNCTION private.cancel_document_indexing() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
    IF TG_OP='DELETE' OR NEW.upload_state IS DISTINCT FROM OLD.upload_state AND NEW.upload_state<>'uploaded'
       OR NEW.storage_object_id IS DISTINCT FROM OLD.storage_object_id
       OR NEW.storage_object_version IS DISTINCT FROM OLD.storage_object_version
       OR NEW.file_path IS DISTINCT FROM OLD.file_path OR NEW.file_size IS DISTINCT FROM OLD.file_size THEN
        UPDATE public.document_indexing_jobs SET state='cancelled',lease_expires_at=NULL,completed_at=now(),error_code='DOCUMENT_CHANGED'
        WHERE document_id=OLD.id AND state IN ('queued','processing');
        IF TG_OP<>'DELETE' THEN
            NEW.index_valid=false;
            IF NEW.upload_state='uploaded' THEN NEW.status='pending'; END IF;
        END IF;
    END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS cancel_document_indexing ON public.documents;
CREATE TRIGGER cancel_document_indexing BEFORE DELETE OR UPDATE OF upload_state,storage_object_id,storage_object_version,file_path,file_size ON public.documents
    FOR EACH ROW EXECUTE FUNCTION private.cancel_document_indexing();

CREATE OR REPLACE FUNCTION public.enqueue_document_indexing_job(
    document_id uuid, requested_by uuid, embedding_space_id text, force_reindex boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
    d public.documents%ROWTYPE;
    j public.document_indexing_jobs%ROWTYPE;
    s public.document_embedding_spaces%ROWTYPE;
BEGIN
    PERFORM private.require_indexing_service();
    IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=requested_by AND p.role='admin') THEN
        RETURN jsonb_build_object('outcome','admin_required');
    END IF;
    SELECT * INTO d FROM public.documents x WHERE x.id=document_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('outcome','not_found'); END IF;
    IF d.upload_state<>'uploaded' OR d.file_size IS NULL OR d.storage_object_id IS NULL OR d.storage_object_version IS NULL THEN
        RETURN jsonb_build_object('outcome','upload_not_verified');
    END IF;
    SELECT * INTO s FROM public.document_embedding_spaces x WHERE x.id=embedding_space_id AND x.active;
    IF NOT FOUND OR s.id<>'multilingual-e5-small-761b726-q8-mean-l2-v1'
        OR s.model_revision<>'761b726dd34fb83930e26aab4e9ac3899aa1fa78' OR s.runtime_version<>'4.3.2'
        OR s.model_name<>'Xenova/multilingual-e5-small' OR s.dimensions<>384 THEN
        RETURN jsonb_build_object('outcome','model_mismatch');
    END IF;
    IF NOT force_reindex AND d.status='ready' AND d.index_valid AND d.embedding_space_id=s.id AND d.active_index_generation_id IS NOT NULL THEN
        RETURN jsonb_build_object('outcome','ready','job_id',d.indexing_job_id,'document_id',d.id);
    END IF;
    SELECT * INTO j FROM public.document_indexing_jobs x WHERE x.document_id=d.id AND x.state IN ('queued','processing') LIMIT 1;
    IF FOUND THEN RETURN jsonb_build_object('outcome','existing','job_id',j.id,'document_id',d.id); END IF;
    INSERT INTO public.document_indexing_jobs(document_id,requested_by,embedding_space_id,file_path,file_size,storage_object_id,storage_object_version)
    VALUES(d.id,requested_by,s.id,d.file_path,d.file_size,d.storage_object_id,d.storage_object_version) RETURNING * INTO j;
    UPDATE public.documents SET status='processing',indexing_job_id=j.id,index_error_code=NULL WHERE id=d.id;
    RETURN jsonb_build_object('outcome','enqueued','job_id',j.id,'document_id',d.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_document_indexing_job(worker_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
    j public.document_indexing_jobs%ROWTYPE;
    d public.documents%ROWTYPE;
BEGIN
    PERFORM private.require_indexing_service();
    IF worker_id IS NULL THEN RAISE EXCEPTION 'WORKER_REQUIRED'; END IF;
    LOOP
        SELECT * INTO j FROM public.document_indexing_jobs x
        WHERE x.state='queued' OR (x.state='processing' AND x.lease_expires_at<now())
        ORDER BY x.created_at,x.id FOR UPDATE SKIP LOCKED LIMIT 1;
        IF NOT FOUND THEN RETURN NULL; END IF;
        BEGIN
            -- Ne jamais attendre un document verrouillé en gardant un verrou de job.
            SELECT * INTO d FROM public.documents x WHERE x.id=j.document_id FOR UPDATE NOWAIT;
        EXCEPTION WHEN lock_not_available THEN RETURN NULL;
        END;
        IF NOT FOUND OR d.upload_state<>'uploaded' OR d.indexing_job_id IS DISTINCT FROM j.id
            OR d.storage_object_id IS DISTINCT FROM j.storage_object_id
            OR d.storage_object_version IS DISTINCT FROM j.storage_object_version
            OR d.file_path IS DISTINCT FROM j.file_path OR d.file_size IS DISTINCT FROM j.file_size THEN
            UPDATE public.document_indexing_jobs SET state='cancelled',completed_at=now(),error_code='DOCUMENT_CHANGED',lease_expires_at=NULL WHERE id=j.id;
            CONTINUE;
        END IF;
        IF j.attempt_count>=3 THEN
            UPDATE public.document_indexing_jobs SET state='failed',completed_at=now(),error_code='WORKER_STOPPED',lease_expires_at=NULL WHERE id=j.id;
            UPDATE public.documents SET status='failed',index_error_code='WORKER_STOPPED' WHERE id=d.id AND indexing_job_id=j.id;
            CONTINUE;
        END IF;
        UPDATE public.document_indexing_jobs SET state='processing',worker_id=claim_document_indexing_job.worker_id,
            lease_token=gen_random_uuid(),lease_expires_at=now()+interval '120 seconds',
            attempt_count=attempt_count+1,started_at=now(),error_code=NULL WHERE id=j.id RETURNING * INTO j;
        RETURN jsonb_build_object('id',j.id,'document_id',j.document_id,'lease_token',j.lease_token,
            'embedding_space_id',j.embedding_space_id,'file_path',j.file_path,'file_size',j.file_size,
            'storage_object_id',j.storage_object_id,'storage_object_version',j.storage_object_version,'attempt_count',j.attempt_count);
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.renew_document_indexing_lease(job_id uuid, job_token uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
    PERFORM private.require_indexing_service();
    UPDATE public.document_indexing_jobs j SET lease_expires_at=now()+interval '120 seconds'
    WHERE j.id=job_id AND j.lease_token=job_token AND j.state='processing' AND j.lease_expires_at>now()
        AND EXISTS (SELECT 1 FROM public.documents d WHERE d.id=j.document_id AND d.upload_state='uploaded'
            AND d.indexing_job_id=j.id AND d.storage_object_id=j.storage_object_id AND d.storage_object_version=j.storage_object_version
            AND d.file_path=j.file_path AND d.file_size=j.file_size);
    RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.finish_document_indexing_job(
    job_id uuid, job_token uuid, chunks jsonb, page_count integer, duration_ms integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
    j public.document_indexing_jobs%ROWTYPE;
    d public.documents%ROWTYPE;
    s public.document_embedding_spaces%ROWTYPE;
    item jsonb;
    position integer:=0;
    magnitude double precision;
    vector_schema text;
BEGIN
    PERFORM private.require_indexing_service();
    -- Ordre de verrous identique à enqueue/delete : document puis job.
    SELECT x.document_id INTO d.id FROM public.document_indexing_jobs x WHERE x.id=job_id;
    SELECT * INTO d FROM public.documents x WHERE x.id=d.id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'DOCUMENT_REMOVED'; END IF;
    SELECT * INTO j FROM public.document_indexing_jobs x WHERE x.id=job_id FOR UPDATE;
    IF j.state='completed' AND j.lease_token=job_token THEN
        RETURN jsonb_build_object('page_count',j.page_count,'chunk_count',j.chunk_count,'duration_ms',j.duration_ms);
    END IF;
    IF j.state<>'processing' OR j.lease_token IS DISTINCT FROM job_token OR j.lease_expires_at<=now()
        OR d.indexing_job_id IS DISTINCT FROM j.id OR d.upload_state<>'uploaded'
        OR d.storage_object_id IS DISTINCT FROM j.storage_object_id
        OR d.storage_object_version IS DISTINCT FROM j.storage_object_version
        OR d.file_path IS DISTINCT FROM j.file_path OR d.file_size IS DISTINCT FROM j.file_size THEN RAISE EXCEPTION 'LEASE_LOST'; END IF;
    -- Fermer la fenêtre entre la dernière lecture HTTP et le commit de publication.
    -- Le verrou partagé empêche un remplacement/suppression Storage pendant ce commit.
    PERFORM 1 FROM storage.objects o WHERE o.id=j.storage_object_id AND o.bucket_id='documents'
        AND o.name=j.file_path AND o.version=j.storage_object_version FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'STORAGE_OBJECT_CHANGED'; END IF;
    SELECT * INTO s FROM public.document_embedding_spaces x WHERE x.id=j.embedding_space_id AND x.active;
    IF NOT FOUND OR s.id<>'multilingual-e5-small-761b726-q8-mean-l2-v1' THEN RAISE EXCEPTION 'MODEL_MISMATCH'; END IF;
    IF page_count IS NULL OR page_count NOT BETWEEN 1 AND 200 OR duration_ms IS NULL OR duration_ms NOT BETWEEN 0 AND 600000
        OR jsonb_typeof(chunks) IS DISTINCT FROM 'array' OR jsonb_array_length(chunks) NOT BETWEEN 1 AND 256 THEN RAISE EXCEPTION 'INVALID_INDEX'; END IF;
    SELECT n.nspname INTO vector_schema FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='vector';
    FOR item IN SELECT value FROM jsonb_array_elements(chunks) LOOP
        IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR item->>'document_id' IS DISTINCT FROM d.id::text
            OR (item->>'chunk_index')::integer IS DISTINCT FROM position
            OR coalesce(length(btrim(item->>'content')),0) NOT BETWEEN 1 AND 16384
            OR coalesce((item->>'page_number')::integer,0) NOT BETWEEN 1 AND page_count
            OR jsonb_typeof(item->'embedding') IS DISTINCT FROM 'array' OR jsonb_array_length(item->'embedding')<>384 THEN RAISE EXCEPTION 'INVALID_CHUNK'; END IF;
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(item->'embedding') v WHERE jsonb_typeof(v)<>'number') THEN RAISE EXCEPTION 'INVALID_EMBEDDING'; END IF;
        SELECT sqrt(sum((v::text)::double precision*(v::text)::double precision)) INTO magnitude FROM jsonb_array_elements(item->'embedding') v;
        IF magnitude IS NULL OR abs(magnitude-1)>0.001 OR magnitude='Infinity'::double precision OR magnitude='NaN'::double precision THEN RAISE EXCEPTION 'INVALID_EMBEDDING'; END IF;
        EXECUTE format('INSERT INTO public.document_chunks(document_id,chunk_index,content,page_number,embedding,index_generation_id,embedding_space_id)
            VALUES($1,$2,$3,$4,$5::%I.vector(384),$6,$7)',vector_schema)
            USING d.id,position,item->>'content',(item->>'page_number')::integer,(item->'embedding')::text,j.id,s.id;
        position:=position+1;
    END LOOP;
    UPDATE public.document_indexing_jobs SET state='completed',page_count=finish_document_indexing_job.page_count,
        chunk_count=position,duration_ms=finish_document_indexing_job.duration_ms,completed_at=now(),lease_expires_at=NULL,error_code=NULL WHERE id=j.id;
    UPDATE public.documents SET status='ready',active_index_generation_id=j.id,index_valid=true,
        embedding_space_id=s.id,embedding_model=s.model_name,embedding_model_revision=s.model_revision,embedding_dimensions=384,
        indexed_page_count=finish_document_indexing_job.page_count,indexed_chunk_count=position,
        index_duration_ms=finish_document_indexing_job.duration_ms,indexed_at=now(),index_error_code=NULL WHERE id=d.id;
    RETURN jsonb_build_object('page_count',page_count,'chunk_count',position,'duration_ms',duration_ms);
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_document_indexing_job(
    job_id uuid, job_token uuid, error_code text, page_count integer DEFAULT NULL, duration_ms integer DEFAULT NULL
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
    document_id uuid;
BEGIN
    PERFORM private.require_indexing_service();
    SELECT x.document_id INTO document_id FROM public.document_indexing_jobs x WHERE x.id=job_id;
    PERFORM 1 FROM public.documents d WHERE d.id=document_id FOR UPDATE;
    IF error_code NOT IN ('EMPTY_DOCUMENT','OCR_REQUIRED','PDF_ENCRYPTED','PDF_EXTRACTION_FAILED','PDF_LIMIT_EXCEEDED',
        'CHUNK_LIMIT_EXCEEDED','TOKEN_LIMIT_EXCEEDED','EMBEDDING_LOAD_FAILED','EMBEDDING_FAILED','EMBEDDING_INVALID',
        'EMBEDDING_SPACE_MISMATCH','STORAGE_OBJECT_CHANGED','STORAGE_UNAVAILABLE','JOB_TIMEOUT','MEMORY_LIMIT_EXCEEDED','WORKER_STOPPED','INDEXING_FAILED') THEN error_code:='INDEXING_FAILED'; END IF;
    UPDATE public.document_indexing_jobs j SET state='failed',error_code=fail_document_indexing_job.error_code,
        page_count=CASE WHEN fail_document_indexing_job.page_count BETWEEN 1 AND 200 THEN fail_document_indexing_job.page_count ELSE NULL END,
        duration_ms=CASE WHEN fail_document_indexing_job.duration_ms BETWEEN 0 AND 600000 THEN fail_document_indexing_job.duration_ms ELSE NULL END,
        completed_at=now(),lease_expires_at=NULL
    WHERE j.id=job_id AND j.lease_token=job_token AND j.state='processing' AND j.lease_expires_at>now()
    RETURNING j.document_id INTO document_id;
    IF NOT FOUND THEN RETURN false; END IF;
    UPDATE public.documents d SET status='failed',index_error_code=fail_document_indexing_job.error_code,
        index_valid=CASE WHEN error_code='STORAGE_OBJECT_CHANGED' THEN false ELSE d.index_valid END
    WHERE d.id=document_id AND d.indexing_job_id=job_id AND d.upload_state='uploaded';
    RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_document_indexing_status(document_ids uuid[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
    PERFORM private.require_indexing_service();
    IF coalesce(array_length(document_ids,1),0)>50 THEN RAISE EXCEPTION 'TOO_MANY_DOCUMENTS'; END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'documentId',d.id,'status',d.status,'jobId',j.id,'jobState',j.state,
        'pageCount',coalesce(j.page_count,d.indexed_page_count),'chunkCount',coalesce(j.chunk_count,d.indexed_chunk_count),
        'model',coalesce(s.model_name,d.embedding_model),'modelRevision',coalesce(s.model_revision,d.embedding_model_revision),
        'dimensions',coalesce(s.dimensions,d.embedding_dimensions),'durationMs',coalesce(j.duration_ms,d.index_duration_ms),
        'errorCode',d.index_error_code,'indexedAt',d.indexed_at,'activeIndexAvailable',d.index_valid
    )),'[]'::jsonb) INTO result FROM public.documents d
    LEFT JOIN public.document_indexing_jobs j ON j.id=d.indexing_job_id
    LEFT JOIN public.document_embedding_spaces s ON s.id=j.embedding_space_id
    WHERE d.id=ANY(document_ids);
    RETURN result;
END;
$$;

-- Signature et résultats existants conservés ; seuls les fragments publiés du bon espace sont lisibles.
DO $$
DECLARE vector_schema text;
BEGIN
    SELECT n.nspname INTO vector_schema FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='vector';
    EXECUTE format($fn$
        CREATE OR REPLACE FUNCTION public.match_documents(query_embedding %1$I.vector(384),match_threshold float,match_count integer)
        RETURNS TABLE(chunk_id uuid,document_id uuid,document_title text,content text,page_number integer,similarity_score double precision)
        LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $body$
        BEGIN
            PERFORM private.require_indexing_service();
            IF query_embedding IS NULL OR %1$I.vector_dims(query_embedding)<>384 THEN RAISE EXCEPTION 'INVALID_QUERY_VECTOR'; END IF;
            IF match_threshold IS NULL OR NOT match_threshold BETWEEN -1 AND 1 OR match_count IS NULL OR NOT match_count BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'INVALID_SEARCH'; END IF;
            IF NOT EXISTS (SELECT 1 FROM public.document_embedding_spaces s WHERE s.active AND s.id='multilingual-e5-small-761b726-q8-mean-l2-v1') THEN RAISE EXCEPTION 'MODEL_MISMATCH'; END IF;
            RETURN QUERY WITH published AS MATERIALIZED (
                SELECT dc.id,dc.document_id,d.title,dc.content,dc.page_number,dc.embedding
                FROM public.document_chunks dc JOIN public.documents d ON d.id=dc.document_id
                JOIN public.document_indexing_jobs j ON j.id=dc.index_generation_id AND j.state='completed'
                JOIN public.document_embedding_spaces s ON s.id=dc.embedding_space_id AND s.active
                JOIN storage.objects o ON o.id=j.storage_object_id AND o.bucket_id='documents'
                    AND o.name=j.file_path AND o.version=j.storage_object_version
                WHERE d.index_valid AND d.upload_state='uploaded' AND dc.index_generation_id=d.active_index_generation_id
                    AND dc.embedding_space_id=d.embedding_space_id AND j.embedding_space_id=s.id
                    AND j.storage_object_id=d.storage_object_id AND j.storage_object_version=d.storage_object_version
                    AND j.file_path=d.file_path AND j.file_size=d.file_size
                    AND s.id='multilingual-e5-small-761b726-q8-mean-l2-v1'
            ) SELECT p.id,p.document_id,p.title,p.content,p.page_number,
                (1-(p.embedding OPERATOR(%1$I.<=>) query_embedding))::double precision
            FROM published p WHERE 1-(p.embedding OPERATOR(%1$I.<=>) query_embedding)>=match_threshold
            ORDER BY p.embedding OPERATOR(%1$I.<=>) query_embedding,p.id LIMIT match_count;
        END;
        $body$;
    $fn$,vector_schema);
    EXECUTE format('REVOKE ALL ON FUNCTION public.match_documents(%I.vector,float,integer) FROM PUBLIC,anon,authenticated',vector_schema);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.match_documents(%I.vector,float,integer) TO service_role',vector_schema);
END;
$$;

REVOKE ALL ON FUNCTION private.require_indexing_service(), private.protect_embedding_space(), private.cancel_document_indexing() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.require_indexing_service(), private.protect_embedding_space(), private.cancel_document_indexing() TO service_role;
REVOKE ALL ON FUNCTION public.enqueue_document_indexing_job(uuid,uuid,text,boolean),public.claim_document_indexing_job(uuid),
    public.renew_document_indexing_lease(uuid,uuid),public.finish_document_indexing_job(uuid,uuid,jsonb,integer,integer),
    public.fail_document_indexing_job(uuid,uuid,text,integer,integer),public.get_document_indexing_status(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_document_indexing_job(uuid,uuid,text,boolean),public.claim_document_indexing_job(uuid),
    public.renew_document_indexing_lease(uuid,uuid),public.finish_document_indexing_job(uuid,uuid,jsonb,integer,integer),
    public.fail_document_indexing_job(uuid,uuid,text,integer,integer),public.get_document_indexing_status(uuid[]) TO service_role;

COMMIT;
