-- Migration ciblée, à relire puis exécuter MANUELLEMENT dans Supabase SQL Editor.
-- Prérequis : storage installé, private.is_admin() et rôles Supabase existants.
-- Aucun objet stocké ni table applicative n'est supprimé ou recréé.
BEGIN;

DO $$
DECLARE
    -- Limite actuelle : 20 Mio. Ne pas réappliquer une ancienne limite de 10 Mio.
    max_pdf_size_bytes CONSTANT BIGINT := 20 * 1024 * 1024;
BEGIN
    IF max_pdf_size_bytes <= 0 THEN
        RAISE EXCEPTION 'La limite PDF doit être strictement positive';
    END IF;

    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('documents', 'documents', FALSE, max_pdf_size_bytes, ARRAY['application/pdf'])
    ON CONFLICT (id) DO UPDATE
    SET public = FALSE,
        -- Ne jamais augmenter une limite déjà plus stricte.
        file_size_limit = LEAST(COALESCE(storage.buckets.file_size_limit, max_pdf_size_bytes), max_pdf_size_bytes),
        allowed_mime_types = ARRAY['application/pdf'];
END;
$$;

-- Reprend exclusivement les quatre politiques nommées dans database/storage.sql.
DROP POLICY IF EXISTS documents_admin_select ON storage.objects;
CREATE POLICY documents_admin_select ON storage.objects
FOR SELECT TO authenticated
USING (bucket_id = 'documents' AND (SELECT private.is_admin()));

DROP POLICY IF EXISTS documents_admin_insert ON storage.objects;
CREATE POLICY documents_admin_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'documents' AND (SELECT private.is_admin()));

DROP POLICY IF EXISTS documents_admin_update ON storage.objects;
CREATE POLICY documents_admin_update ON storage.objects
FOR UPDATE TO authenticated
USING (bucket_id = 'documents' AND (SELECT private.is_admin()))
WITH CHECK (bucket_id = 'documents' AND (SELECT private.is_admin()));

DROP POLICY IF EXISTS documents_admin_delete ON storage.objects;
CREATE POLICY documents_admin_delete ON storage.objects
FOR DELETE TO authenticated
USING (bucket_id = 'documents' AND (SELECT private.is_admin()));

-- Une autre politique permissive ne doit pas ouvrir ce bucket aux étudiants.
-- Les autres buckets et leurs politiques sont conservés sans changement.
DROP POLICY IF EXISTS documents_authenticated_guard ON storage.objects;
CREATE POLICY documents_authenticated_guard ON storage.objects AS RESTRICTIVE
FOR ALL TO authenticated
USING (bucket_id <> 'documents' OR (SELECT private.is_admin()))
WITH CHECK (bucket_id <> 'documents' OR (SELECT private.is_admin()));

DROP POLICY IF EXISTS documents_anon_guard ON storage.objects;
CREATE POLICY documents_anon_guard ON storage.objects AS RESTRICTIVE
FOR ALL TO anon
USING (bucket_id <> 'documents')
WITH CHECK (bucket_id <> 'documents');

COMMIT;
