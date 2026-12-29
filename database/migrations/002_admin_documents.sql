-- Phase 2 : migration additionnelle, à relire et appliquer MANUELLEMENT.
-- Aucun SQL distant n'est exécuté par l'application ou les tests.
-- Les statuts pending/processing/ready/failed restent réservés à l'indexation.
-- Les colonnes ci-dessous distinguent un transfert incomplet d'un PDF vérifié.
BEGIN;

ALTER TABLE public.documents
    ADD COLUMN IF NOT EXISTS upload_state text NOT NULL DEFAULT 'unverified',
    ADD COLUMN IF NOT EXISTS upload_expected_size bigint,
    ADD COLUMN IF NOT EXISTS file_size bigint,
    ADD COLUMN IF NOT EXISTS upload_expires_at timestamptz,
    ADD COLUMN IF NOT EXISTS upload_error_code text,
    ADD COLUMN IF NOT EXISTS operation_started_at timestamptz,
    ADD COLUMN IF NOT EXISTS storage_object_id uuid,
    ADD COLUMN IF NOT EXISTS storage_object_version text;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
        WHERE conrelid='public.documents'::regclass AND conname='documents_upload_state_check') THEN
        ALTER TABLE public.documents ADD CONSTRAINT documents_upload_state_check
            CHECK (upload_state IN ('unverified','awaiting_upload','validating','uploaded','failed','deleting'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
        WHERE conrelid='public.documents'::regclass AND conname='documents_upload_size_check') THEN
        ALTER TABLE public.documents ADD CONSTRAINT documents_upload_size_check
            CHECK ((upload_expected_size IS NULL OR upload_expected_size BETWEEN 16 AND 20971520)
                AND (file_size IS NULL OR file_size BETWEEN 16 AND 20971520));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
        WHERE conrelid='public.documents'::regclass AND conname='documents_uploaded_object_check') THEN
        ALTER TABLE public.documents ADD CONSTRAINT documents_uploaded_object_check
            CHECK (upload_state <> 'uploaded' OR (file_size IS NOT NULL
                AND storage_object_id IS NOT NULL AND storage_object_version IS NOT NULL));
    END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_documents_created_at_id ON public.documents(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_documents_upload_expiry ON public.documents(upload_state, upload_expires_at);
CREATE INDEX IF NOT EXISTS idx_profiles_role_created_at ON public.profiles(role, created_at DESC, id DESC);

-- Journal durable de nettoyage : conservé après suppression d'un document.
-- Une URL TUS peut vivre 24h ; une vérification différée nettoie les objets tardifs.
-- Cette NOUVELLE table ne recrée aucune des six tables du projet.
CREATE TABLE IF NOT EXISTS public.document_cleanup_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id uuid NOT NULL,
    file_path text NOT NULL UNIQUE,
    not_before timestamptz NOT NULL,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_document_cleanup_jobs_due ON public.document_cleanup_jobs(not_before, id);
ALTER TABLE public.document_cleanup_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.document_cleanup_jobs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.document_cleanup_jobs TO service_role;
-- Aucune politique permissive : accès par le serveur autorisé uniquement (BYPASSRLS).

COMMIT;
