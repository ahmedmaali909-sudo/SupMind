-- SupMind : vérification uniquement, sans DDL/DML ni affichage de données personnelles.
-- Exécuter le fichier ENTIER dans Supabase SQL Editor avec le rôle postgres.
-- Les lectures dynamiques query_to_xml sont des SELECT fixes, agrégés uniquement.
-- Un objet absent est signalé sans tenter de créer quoi que ce soit.
-- OK : contrôle structurel réussi ; ECART : absent/incompatible ;
-- A_VERIFIER : expression/définition ou politique supplémentaire à relire ; INFO : inventaire.
BEGIN TRANSACTION READ ONLY;

WITH
settings AS (SELECT 20 * 1024 * 1024::bigint AS max_pdf_size_bytes),
required_tables(name) AS (VALUES
    ('profiles'), ('conversations'), ('messages'), ('documents'),
    ('document_chunks'), ('message_sources'), ('document_cleanup_jobs'),
    ('document_embedding_spaces'), ('document_indexing_jobs')
),
required_columns(table_name, column_name, expected_type, nullable) AS (VALUES
    ('profiles','id','uuid',false), ('profiles','full_name','text',true),
    ('profiles','avatar_url','text',true), ('profiles','role','text',false),
    ('profiles','created_at','timestamp with time zone',false),
    ('profiles','updated_at','timestamp with time zone',false),
    ('conversations','id','uuid',false), ('conversations','user_id','uuid',false),
    ('conversations','title','text',true),
    ('conversations','created_at','timestamp with time zone',false),
    ('conversations','updated_at','timestamp with time zone',false),
    ('messages','id','uuid',false), ('messages','conversation_id','uuid',false),
    ('messages','role','text',false), ('messages','content','text',false),
    ('messages','created_at','timestamp with time zone',false),
    ('documents','id','uuid',false), ('documents','title','text',false),
    ('documents','file_name','text',false), ('documents','file_path','text',false),
    ('documents','category','text',true), ('documents','uploaded_by','uuid',true),
    ('documents','status','text',false),
    ('documents','upload_state','text',false),
    ('documents','upload_expected_size','bigint',true),
    ('documents','file_size','bigint',true),
    ('documents','upload_expires_at','timestamp with time zone',true),
    ('documents','upload_error_code','text',true),
    ('documents','operation_started_at','timestamp with time zone',true),
    ('documents','storage_object_id','uuid',true),
    ('documents','storage_object_version','text',true),
    ('documents','created_at','timestamp with time zone',false),
    ('documents','updated_at','timestamp with time zone',false),
    ('document_cleanup_jobs','id','uuid',false),
    ('document_cleanup_jobs','document_id','uuid',false),
    ('document_cleanup_jobs','file_path','text',false),
    ('document_cleanup_jobs','not_before','timestamp with time zone',false),
    ('document_cleanup_jobs','attempts','integer',false),
    ('document_cleanup_jobs','created_at','timestamp with time zone',false),
    ('document_chunks','id','uuid',false), ('document_chunks','document_id','uuid',false),
    ('document_chunks','content','text',false), ('document_chunks','embedding','vector(384)',false),
    ('document_chunks','page_number','integer',true), ('document_chunks','chunk_index','integer',false),
    ('document_chunks','created_at','timestamp with time zone',false),
    ('message_sources','id','uuid',false), ('message_sources','message_id','uuid',false),
    ('message_sources','chunk_id','uuid',false), ('message_sources','similarity_score','double precision',false),
    ('message_sources','created_at','timestamp with time zone',false)
),
relations AS (
    SELECT r.name, c.oid, c.relrowsecurity, c.relkind
    FROM required_tables r
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = 'public'
    LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = r.name
),
actual_columns AS (
    SELECT r.name AS table_name, a.attname, a.attnotnull, a.atttypmod,
        pg_catalog.format_type(a.atttypid, a.atttypmod) AS type,
        t.typname, t.typnamespace,
        pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS default_value
    FROM relations r JOIN pg_catalog.pg_attribute a ON a.attrelid = r.oid
    JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
    LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attnum > 0 AND NOT a.attisdropped
),
required_keys(table_name, kind, columns, referenced_table, referenced_columns, delete_action) AS (
    SELECT name, 'p', 'id', NULL::text, NULL::text, NULL::text FROM required_tables
    UNION ALL VALUES
    ('profiles','f','id','auth.users','id','c'),
    ('conversations','f','user_id','public.profiles','id','c'),
    ('messages','f','conversation_id','public.conversations','id','c'),
    ('documents','f','uploaded_by','public.profiles','id','n'),
    ('document_chunks','f','document_id','public.documents','id','c'),
    ('message_sources','f','message_id','public.messages','id','c'),
    ('message_sources','f','chunk_id','public.document_chunks','id','c'),
    ('documents','f','indexing_job_id','public.document_indexing_jobs','id','r'),
    ('documents','f','active_index_generation_id','public.document_indexing_jobs','id','r'),
    ('documents','f','embedding_space_id','public.document_embedding_spaces','id','r'),
    ('document_indexing_jobs','f','requested_by','public.profiles','id','n'),
    ('document_indexing_jobs','f','embedding_space_id','public.document_embedding_spaces','id','r'),
    ('document_chunks','f','index_generation_id','public.document_indexing_jobs','id','r'),
    ('document_chunks','f','embedding_space_id','public.document_embedding_spaces','id','r'),
    ('message_sources','u','message_id,chunk_id',NULL,NULL,NULL)
    ,('document_cleanup_jobs','u','file_path',NULL,NULL,NULL)
),
required_checks(table_name, name, expected_rule) AS (VALUES
    ('profiles','profiles_role_check','role IN (student,admin)'),
    ('messages','messages_role_check','role IN (user,assistant)'),
    ('documents','documents_status_check','status IN (pending,processing,ready,failed)'),
    ('documents','documents_upload_state_check','états unverified/awaiting_upload/validating/uploaded/failed/deleting'),
    ('documents','documents_upload_size_check','taille annoncée et réelle entre 16 et 20971520 octets, ou NULL'),
    ('documents','documents_uploaded_object_check','uploaded implique taille, identifiant et version Storage vérifiés'),
    ('document_cleanup_jobs','document_cleanup_jobs_attempts_check','attempts >= 0'),
    ('document_chunks','document_chunks_page_number_check','page_number IS NULL OR page_number >= 1'),
    ('document_chunks','document_chunks_chunk_index_check','chunk_index >= 0'),
    ('message_sources','message_sources_similarity_check','similarity_score BETWEEN -1 AND 1')
),
actual_keys AS (
    SELECT r.name AS table_name, c.contype::text AS kind, c.confrelid, c.confdeltype::text AS delete_action,
        c.convalidated, c.conname, pg_catalog.pg_get_constraintdef(c.oid) AS definition,
        (SELECT string_agg(a.attname, ',' ORDER BY k.ord)
         FROM unnest(c.conkey) WITH ORDINALITY k(num,ord)
         JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.num) AS columns,
        (SELECT string_agg(a.attname, ',' ORDER BY k.ord)
         FROM unnest(c.confkey) WITH ORDINALITY k(num,ord)
         JOIN pg_catalog.pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.num) AS referenced_columns
    FROM relations r JOIN pg_catalog.pg_constraint c ON c.conrelid = r.oid
),
required_policies(schema_name, table_name, name, command, role_name, mode, expected_rule) AS (VALUES
    ('public','profiles','profiles_select_own','SELECT','authenticated','PERMISSIVE','id = auth.uid()'),
    ('public','profiles','profiles_update_own','UPDATE','authenticated','PERMISSIVE','USING et CHECK id = auth.uid()'),
    ('public','profiles','profiles_service_role','ALL','service_role','PERMISSIVE','USING et CHECK true'),
    ('public','conversations','conversations_select_own','SELECT','authenticated','PERMISSIVE','user_id = auth.uid()'),
    ('public','conversations','conversations_insert_own','INSERT','authenticated','PERMISSIVE','CHECK user_id = auth.uid()'),
    ('public','conversations','conversations_update_own','UPDATE','authenticated','PERMISSIVE','USING et CHECK user_id = auth.uid()'),
    ('public','conversations','conversations_delete_own','DELETE','authenticated','PERMISSIVE','user_id = auth.uid()'),
    ('public','conversations','conversations_service_role','ALL','service_role','PERMISSIVE','USING et CHECK true'),
    ('public','messages','messages_select_own','SELECT','authenticated','PERMISSIVE','conversation appartenant à auth.uid()'),
    ('public','messages','messages_insert_user','INSERT','authenticated','PERMISSIVE','role=user ET conversation appartenant à auth.uid()'),
    ('public','messages','messages_service_role','ALL','service_role','PERMISSIVE','USING et CHECK true'),
    ('public','documents','documents_admin_all','ALL','authenticated','PERMISSIVE','USING et CHECK private.is_admin()'),
    ('public','documents','documents_service_role','ALL','service_role','PERMISSIVE','USING et CHECK true'),
    ('public','document_chunks','document_chunks_admin_all','ALL','authenticated','PERMISSIVE','USING et CHECK private.is_admin()'),
    ('public','document_chunks','document_chunks_service_role','ALL','service_role','PERMISSIVE','USING et CHECK true'),
    ('public','message_sources','message_sources_select_own','SELECT','authenticated','PERMISSIVE','message/conversation appartenant à auth.uid()'),
    ('public','message_sources','message_sources_service_role','ALL','service_role','PERMISSIVE','USING et CHECK true'),
    ('storage','objects','documents_admin_select','SELECT','authenticated','PERMISSIVE','bucket_id=documents ET private.is_admin()'),
    ('storage','objects','documents_admin_insert','INSERT','authenticated','PERMISSIVE','CHECK bucket_id=documents ET private.is_admin()'),
    ('storage','objects','documents_admin_update','UPDATE','authenticated','PERMISSIVE','USING et CHECK bucket_id=documents ET private.is_admin()'),
    ('storage','objects','documents_admin_delete','DELETE','authenticated','PERMISSIVE','bucket_id=documents ET private.is_admin()'),
    ('storage','objects','documents_authenticated_guard','ALL','authenticated','RESTRICTIVE','autre bucket OU private.is_admin()'),
    ('storage','objects','documents_anon_guard','ALL','anon','RESTRICTIVE','bucket_id <> documents')
),
required_functions(schema_name, name, security_definer, result_type) AS (VALUES
    ('private','handle_new_user',true,'trigger'),
    ('private','update_updated_at',false,'trigger'),
    ('private','protect_profile_role',false,'trigger'),
    ('private','is_admin',true,'boolean'),
    ('public','match_documents',false,'TABLE(chunk_id uuid, document_id uuid, document_title text, content text, page_number integer, similarity_score double precision)')
),
actual_functions AS (
    SELECT n.nspname, p.*, pg_catalog.pg_get_function_identity_arguments(p.oid) AS signature,
        pg_catalog.pg_get_function_result(p.oid) AS result_type,
        EXISTS (SELECT 1 FROM unnest(p.proconfig) s WHERE s IN ('search_path=""', 'search_path=')) AS safe_search_path
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE (n.nspname = 'private' AND p.proname IN ('handle_new_user','update_updated_at','protect_profile_role','is_admin'))
       OR (n.nspname = 'public' AND p.proname = 'match_documents')
),
required_triggers(schema_name, table_name, name, function_name, trigger_type) AS (VALUES
    ('auth','users','on_auth_user_created','private.handle_new_user',5),
    ('public','profiles','set_profiles_updated_at','private.update_updated_at',19),
    ('public','conversations','set_conversations_updated_at','private.update_updated_at',19),
    ('public','documents','set_documents_updated_at','private.update_updated_at',19),
    ('public','profiles','protect_profile_role_trigger','private.protect_profile_role',19)
),
vector_extension AS (
    SELECT e.oid, e.extnamespace, e.extversion, n.nspname
    FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid=e.extnamespace
    WHERE e.extname='vector'
),
vector_indexes AS (
    SELECT i.indexrelid, i.indisvalid, i.indisready, i.indpred IS NULL AS complete_index, am.amname, op.opcname,
        pg_catalog.pg_get_indexdef(i.indexrelid) AS definition
    FROM pg_catalog.pg_index i
    JOIN pg_catalog.pg_class c ON c.oid=i.indexrelid
    JOIN pg_catalog.pg_am am ON am.oid=c.relam
    JOIN pg_catalog.pg_opclass op ON op.oid=i.indclass[0]
    JOIN pg_catalog.pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=i.indkey[0]
    WHERE i.indrelid=to_regclass('public.document_chunks') AND a.attname='embedding'
),
-- Ces requêtes n'exposent que des comptes, jamais des identifiants, e-mails ou métadonnées.
profile_counts AS (
    SELECT CASE WHEN EXISTS (SELECT 1 FROM actual_columns WHERE table_name='profiles' AND attname='role' AND type='text')
    THEN query_to_xml($q$SELECT count(*) FILTER (WHERE role='student') AS students,
        count(*) FILTER (WHERE role='admin') AS admins,
        count(*) FILTER (WHERE role IS NULL OR role NOT IN ('student','admin')) AS invalid_roles
        FROM public.profiles$q$, false, true, '') END AS data
),
missing_profiles AS (
    SELECT CASE WHEN to_regclass('auth.users') IS NOT NULL
        AND EXISTS (SELECT 1 FROM actual_columns WHERE table_name='profiles' AND attname='id' AND type='uuid')
    THEN query_to_xml($q$SELECT count(*) AS missing FROM auth.users u
        LEFT JOIN public.profiles p ON p.id=u.id WHERE p.id IS NULL$q$, false, true, '') END AS data
),
bucket_config AS (
    SELECT CASE WHEN (SELECT count(*) FROM information_schema.columns
        WHERE table_schema='storage' AND table_name='buckets'
        AND column_name IN ('id','name','public','file_size_limit','allowed_mime_types'))=5
    THEN query_to_xml($q$SELECT count(*) AS bucket_count,
        bool_and(name='documents') AS correct_name,
        bool_and(NOT public) AS private,
        min(file_size_limit) AS size_limit,
        string_agg(array_to_string(allowed_mime_types, ','), ';') AS mime_types,
        bool_and(allowed_mime_types=ARRAY['application/pdf']::text[]) AS pdf_only
        FROM storage.buckets WHERE id='documents'$q$, false, true, '') END AS data
),
report(section, object_name, status, expected, actual) AS (
    SELECT '00 Rôles PostgreSQL', e.name,
        CASE WHEN r.oid IS NOT NULL AND NOT r.rolsuper AND r.rolbypassrls=(e.name='service_role')
            THEN 'OK' ELSE 'ECART' END,
        'rôle présent, non superuser ; BYPASSRLS uniquement pour service_role',
        CASE WHEN r.oid IS NULL THEN 'ABSENT' ELSE json_build_object('superuser',r.rolsuper,
            'bypassrls',r.rolbypassrls)::text END
    FROM (VALUES ('anon'),('authenticated'),('service_role')) e(name)
    LEFT JOIN pg_catalog.pg_roles r ON r.rolname=e.name
    UNION ALL
    SELECT '01 Tables', 'public.'||name,
        CASE WHEN oid IS NOT NULL AND relkind='r' THEN 'OK' ELSE 'ECART' END,
        'table ordinaire', COALESCE('relkind='||relkind::text,'ABSENTE') FROM relations
    UNION ALL
    SELECT '02 Colonnes', 'public.'||e.table_name||'.'||e.column_name,
        CASE WHEN a.attname IS NOT NULL AND a.attnotnull=(NOT e.nullable)
            AND (a.type=e.expected_type OR (e.expected_type='vector(384)' AND a.typname='vector'
                AND a.atttypmod=384 AND a.typnamespace=(SELECT extnamespace FROM vector_extension)))
            THEN 'OK' ELSE 'ECART' END,
        e.expected_type||CASE WHEN e.nullable THEN ' NULL' ELSE ' NOT NULL' END,
        COALESCE(a.type||CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE ' NULL' END,'ABSENTE')
    FROM required_columns e LEFT JOIN actual_columns a ON a.table_name=e.table_name AND a.attname=e.column_name
    UNION ALL
    SELECT '03 Clés', 'public.'||e.table_name||'('||e.columns||') / '||e.kind,
        CASE WHEN a.conname IS NOT NULL AND a.convalidated AND (e.kind<>'f' OR
            (a.confrelid=to_regclass(e.referenced_table) AND a.referenced_columns=e.referenced_columns
             AND a.delete_action=e.delete_action)) THEN 'OK' ELSE 'ECART' END,
        CASE e.kind WHEN 'p' THEN 'PRIMARY KEY' WHEN 'u' THEN 'UNIQUE'
            ELSE 'FOREIGN KEY -> '||e.referenced_table||'('||e.referenced_columns||') ON DELETE '
                ||CASE e.delete_action WHEN 'c' THEN 'CASCADE' ELSE 'SET NULL' END END,
        COALESCE(a.conname||': '||a.definition||'; validated='||a.convalidated::text,'ABSENTE')
    FROM required_keys e LEFT JOIN actual_keys a ON a.table_name=e.table_name AND a.kind=e.kind AND a.columns=e.columns
    UNION ALL
    SELECT '04 Contraintes CHECK', 'public.'||e.table_name||'.'||e.name,
        CASE WHEN a.conname IS NULL OR NOT a.convalidated THEN 'ECART' ELSE 'A_VERIFIER' END,
        e.expected_rule||'; expression à relire', COALESCE(a.definition,'ABSENTE')
    FROM required_checks e LEFT JOIN actual_keys a ON a.table_name=e.table_name AND a.conname=e.name AND a.kind='c'
    UNION ALL
    SELECT '04 Valeurs par défaut', 'public.'||r.name||'.id',
        CASE WHEN a.default_value LIKE '%gen_random_uuid()%' THEN 'OK' ELSE 'ECART' END,
        'gen_random_uuid()', COALESCE(a.default_value,'ABSENTE')
    FROM required_tables r LEFT JOIN actual_columns a ON a.table_name=r.name AND a.attname='id'
    WHERE r.name<>'profiles'
    UNION ALL
    SELECT '05 RLS', 'public.'||name, CASE WHEN relrowsecurity THEN 'OK' ELSE 'ECART' END,
        'RLS activée', COALESCE(relrowsecurity::text,'table absente') FROM relations
    UNION ALL
    SELECT '05 RLS', 'storage.objects', CASE WHEN c.relrowsecurity THEN 'OK' ELSE 'ECART' END,
        'RLS activée', COALESCE(c.relrowsecurity::text,'table absente')
    FROM (SELECT to_regclass('storage.objects') AS oid) s LEFT JOIN pg_catalog.pg_class c ON c.oid=s.oid
    UNION ALL
    SELECT '06 Politiques attendues', e.schema_name||'.'||e.table_name||'.'||e.name,
        CASE WHEN p.policyname IS NULL OR p.cmd<>e.command OR p.permissive<>e.mode
            OR p.roles::text[]<>ARRAY[e.role_name] THEN 'ECART' ELSE 'A_VERIFIER' END,
        e.mode||' '||e.command||' TO '||e.role_name||'; '||e.expected_rule||'; relire les expressions',
        CASE WHEN p.policyname IS NULL THEN 'ABSENTE' ELSE json_build_object('command',p.cmd,'roles',p.roles,'mode',p.permissive,
            'using',p.qual,'check',p.with_check)::text END
    FROM required_policies e LEFT JOIN pg_catalog.pg_policies p
        ON p.schemaname=e.schema_name AND p.tablename=e.table_name AND p.policyname=e.name
    UNION ALL
    SELECT '07 Politiques supplémentaires', p.schemaname||'.'||p.tablename||'.'||p.policyname, 'A_VERIFIER',
        'vérifier toute ouverture supplémentaire (politiques permissives combinées par OR)',
        json_build_object('command',p.cmd,'roles',p.roles,'mode',p.permissive,'using',p.qual,'check',p.with_check)::text
    FROM pg_catalog.pg_policies p WHERE
        ((p.schemaname='public' AND p.tablename IN (SELECT name FROM required_tables))
            OR (p.schemaname='storage' AND p.tablename IN ('objects','buckets')))
        AND NOT EXISTS (SELECT 1 FROM required_policies e WHERE e.schema_name=p.schemaname
            AND e.table_name=p.tablename AND e.name=p.policyname)
    UNION ALL
    SELECT '08 Fonctions', e.schema_name||'.'||e.name||'('||COALESCE(a.signature,'?')||')',
        CASE WHEN a.oid IS NOT NULL AND a.prosecdef=e.security_definer AND a.safe_search_path
            AND a.result_type=e.result_type AND (e.name='match_documents' OR a.pronargs=0)
            THEN 'OK' ELSE 'ECART' END,
        'SECURITY '||CASE WHEN e.security_definer THEN 'DEFINER' ELSE 'INVOKER' END||'; search_path vide; RETURNS '||e.result_type,
        COALESCE(json_build_object('security_definer',a.prosecdef,'safe_search_path',a.safe_search_path,
            'returns',a.result_type)::text,'ABSENTE')
    FROM required_functions e LEFT JOIN actual_functions a ON a.nspname=e.schema_name AND a.proname=e.name
    UNION ALL
    SELECT '09 match_documents signature', 'public.match_documents('||COALESCE(a.signature,'?')||')',
        CASE WHEN a.pronargs=3 AND a.proargtypes[0]=(SELECT t.oid FROM pg_catalog.pg_type t
                WHERE t.typname='vector' AND t.typnamespace=(SELECT extnamespace FROM vector_extension))
            AND a.proargtypes[1]='double precision'::regtype AND a.proargtypes[2]='integer'::regtype
            AND a.proargnames[1:3]=ARRAY['query_embedding','match_threshold','match_count']
            THEN 'OK' ELSE 'ECART' END,
        '(query_embedding vector, match_threshold double precision, match_count integer) ; dimension contrôlée dans le corps',
        COALESCE(a.signature,'ABSENTE') FROM (SELECT 1) s LEFT JOIN actual_functions a
        ON a.nspname='public' AND a.proname='match_documents'
    UNION ALL
    SELECT '10 match_documents gardes', 'public.match_documents('||signature||')', 'A_VERIFIER',
        'relire migration 003 : require_indexing_service, vector_dims=384, seuil [-1,1], limite [1,100], génération publiée valide uniquement, STABLE',
        json_build_object('stable',provolatile='s','mentions_dimensions',prosrc LIKE '%vector_dims%384%',
            'mentions_service_guard',prosrc LIKE '%require_indexing_service%',
            'mentions_active_generation',prosrc LIKE '%active_index_generation_id%', 'mentions_valid',prosrc LIKE '%index_valid%')::text
    FROM actual_functions WHERE nspname='public' AND proname='match_documents'
    UNION ALL
    SELECT '11 Permissions fonctions', a.nspname||'.'||a.proname||'('||a.signature||') / '||r.name,
        CASE WHEN pg_catalog.has_function_privilege(to_regrole(r.name),a.oid,'EXECUTE')=
            (r.name='service_role' OR (a.proname='is_admin' AND r.name='authenticated')) THEN 'OK' ELSE 'ECART' END,
        CASE WHEN r.name='service_role' OR (a.proname='is_admin' AND r.name='authenticated')
            THEN 'EXECUTE autorisé' ELSE 'EXECUTE interdit, y compris via PUBLIC/héritage' END,
        COALESCE(pg_catalog.has_function_privilege(to_regrole(r.name),a.oid,'EXECUTE')::text,'rôle absent')
    FROM actual_functions a CROSS JOIN (VALUES ('anon'),('authenticated'),('service_role')) r(name)
    UNION ALL
    SELECT '11 Permissions fonctions', a.nspname||'.'||a.proname||'('||a.signature||') / PUBLIC',
        CASE WHEN EXISTS (SELECT 1 FROM aclexplode(COALESCE(a.proacl,acldefault('f',a.proowner))) acl
            WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE') THEN 'ECART' ELSE 'OK' END,
        'aucun EXECUTE pour PUBLIC', COALESCE(a.proacl::text,'ACL par défaut (PUBLIC EXECUTE)') FROM actual_functions a
    UNION ALL
    SELECT '12 Triggers', e.schema_name||'.'||e.table_name||'.'||e.name,
        CASE WHEN t.oid IS NOT NULL AND t.tgenabled IN ('O','A') AND t.tgtype=e.trigger_type AND t.tgnargs=0
            AND t.tgqual IS NULL AND (CASE WHEN e.name='protect_profile_role_trigger'
                THEN t.tgattr::text=(SELECT a.attnum::text FROM pg_catalog.pg_attribute a
                    WHERE a.attrelid=t.tgrelid AND a.attname='role' AND NOT a.attisdropped)
                ELSE t.tgattr::text='' END)
            AND t.tgfoid=to_regprocedure(e.function_name||'()') THEN 'OK' ELSE 'ECART' END,
        e.function_name||'(), ROW, '||CASE WHEN e.trigger_type=5 THEN 'AFTER INSERT'
            WHEN e.name='protect_profile_role_trigger' THEN 'BEFORE UPDATE OF role' ELSE 'BEFORE UPDATE (toutes colonnes)' END
            ||', activé, sans condition WHEN',
        CASE WHEN t.oid IS NULL THEN 'ABSENT' ELSE json_build_object(
            'function',t.tgfoid::regprocedure::text,'type',t.tgtype,'enabled',t.tgenabled,
            'argument_count',t.tgnargs,'update_columns',t.tgattr::text,'unconditional',t.tgqual IS NULL)::text END
    FROM required_triggers e LEFT JOIN pg_catalog.pg_trigger t ON
        t.tgrelid=to_regclass(e.schema_name||'.'||e.table_name) AND t.tgname=e.name AND NOT t.tgisinternal
    UNION ALL
    SELECT '13 pgvector', 'extension vector', CASE WHEN e.oid IS NOT NULL THEN 'OK' ELSE 'ECART' END,
        'installée, schéma réel conservé', COALESCE(e.nspname||'; version='||e.extversion,'ABSENTE')
    FROM (SELECT 1) s LEFT JOIN vector_extension e ON true
    UNION ALL
    SELECT '14 Index vectoriel', 'public.document_chunks.embedding',
        CASE WHEN EXISTS (SELECT 1 FROM vector_indexes WHERE indisvalid AND indisready AND complete_index
            AND amname='hnsw' AND opcname='vector_cosine_ops') THEN 'OK' ELSE 'ECART' END,
        'HNSW valide, prêt, sans filtre partiel, vector_cosine_ops (384 dimensions vérifiées en section 02)',
        COALESCE((SELECT string_agg(definition||'; valid='||indisvalid::text||'; ready='||indisready::text,' | ')
            FROM vector_indexes),'ABSENT')
    UNION ALL
    SELECT '15 Index applicatifs', p.schemaname||'.'||p.indexname, 'INFO',
        'inventaire ; comparer aux index de schema.sql', p.indexdef FROM pg_catalog.pg_indexes p
    WHERE p.schemaname='public' AND p.tablename IN (SELECT name FROM required_tables)
    UNION ALL
    SELECT '16 Droits tables', 'public.'||t.name||' / '||r.name||' / '||p.name,
        CASE WHEN t.oid IS NOT NULL AND to_regrole(r.name) IS NOT NULL
            AND pg_catalog.has_table_privilege(to_regrole(r.name),t.oid,p.name)=e.allowed
            THEN 'OK' ELSE 'ECART' END,
        CASE WHEN e.allowed THEN 'privilège table autorisé, puis RLS' ELSE 'privilège table interdit' END,
        COALESCE(pg_catalog.has_table_privilege(to_regrole(r.name),t.oid,p.name)::text,'table/rôle absent')
    FROM relations t CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE')) p(name)
    CROSS JOIN (VALUES ('anon'),('authenticated'),('service_role')) r(name)
    CROSS JOIN LATERAL (SELECT CASE
        WHEN r.name='anon' THEN false WHEN r.name='service_role' THEN true
        WHEN t.name IN ('document_cleanup_jobs','document_embedding_spaces','document_indexing_jobs') THEN false
        WHEN p.name='SELECT' THEN true
        WHEN t.name IN ('conversations','documents','document_chunks') THEN true
        WHEN t.name='messages' AND p.name='INSERT' THEN true ELSE false END AS allowed) e
    UNION ALL
    SELECT '16 Droits tables', 'public.profiles.role / authenticated / UPDATE',
        CASE WHEN to_regrole('authenticated') IS NULL OR NOT EXISTS
            (SELECT 1 FROM actual_columns WHERE table_name='profiles' AND attname='role') THEN 'ECART'
            WHEN pg_catalog.has_column_privilege(to_regrole('authenticated'),to_regclass('public.profiles'),'role','UPDATE')
            THEN 'ECART' ELSE 'OK' END,
        'UPDATE du rôle interdit aux utilisateurs',
        CASE WHEN EXISTS (SELECT 1 FROM actual_columns WHERE table_name='profiles' AND attname='role')
            THEN pg_catalog.has_column_privilege(to_regrole('authenticated'),to_regclass('public.profiles'),'role','UPDATE')::text
            ELSE 'table/colonne absente' END
    UNION ALL
    SELECT '17 Storage bucket', 'documents',
        CASE WHEN (xpath('/row/bucket_count/text()',data))[1]::text='1'
            AND (xpath('/row/correct_name/text()',data))[1]::text='true'
            AND (xpath('/row/private/text()',data))[1]::text='true'
            AND (xpath('/row/pdf_only/text()',data))[1]::text='true'
            AND (xpath('/row/size_limit/text()',data))[1]::text::bigint>0
            AND (xpath('/row/size_limit/text()',data))[1]::text::bigint=(SELECT max_pdf_size_bytes FROM settings)
            THEN 'OK' ELSE 'ECART' END,
        'id et nom documents ; privé ; application/pdf uniquement ; limite 20 Mio = 20971520 octets',
        CASE WHEN data IS NULL THEN 'storage.buckets ou colonnes absents'
            ELSE json_build_object('bucket_count',(xpath('/row/bucket_count/text()',data))[1]::text,
                'correct_name',(xpath('/row/correct_name/text()',data))[1]::text,
                'private',(xpath('/row/private/text()',data))[1]::text,
                'size_limit',(xpath('/row/size_limit/text()',data))[1]::text,
                'mime_types',(xpath('/row/mime_types/text()',data))[1]::text)::text END FROM bucket_config
    UNION ALL
    SELECT '18 Profils (agrégats)', 'public.profiles', CASE WHEN data IS NULL THEN 'ECART'
        WHEN (xpath('/row/invalid_roles/text()',data))[1]::text<>'0' THEN 'ECART' ELSE 'INFO' END,
        'comptes student/admin ; aucun rôle invalide ; au moins un admin à confirmer par l’équipe',
        CASE WHEN data IS NULL THEN 'table/colonne absente' ELSE json_build_object(
            'students',(xpath('/row/students/text()',data))[1]::text,
            'admins',(xpath('/row/admins/text()',data))[1]::text,
            'invalid_roles',(xpath('/row/invalid_roles/text()',data))[1]::text)::text END FROM profile_counts
    UNION ALL
    SELECT '19 Profils manquants (agrégat)', 'auth.users -> public.profiles',
        CASE WHEN (xpath('/row/missing/text()',data))[1]::text='0' THEN 'OK' ELSE 'ECART' END,
        '0 utilisateur Auth sans profil', COALESCE((xpath('/row/missing/text()',data))[1]::text,'table/colonne absente')
    FROM missing_profiles
    UNION ALL
    SELECT '20 Nettoyage durable', 'public.document_cleanup_jobs.document_id',
        CASE WHEN to_regclass('public.document_cleanup_jobs') IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM actual_keys WHERE table_name='document_cleanup_jobs' AND kind='f'
                AND confrelid=to_regclass('public.documents')) THEN 'OK' ELSE 'ECART' END,
        'aucune FK vers documents : les tâches doivent survivre à leur suppression',
        CASE WHEN to_regclass('public.document_cleanup_jobs') IS NULL THEN 'table absente'
            ELSE COALESCE((SELECT string_agg(definition,' | ') FROM actual_keys
                WHERE table_name='document_cleanup_jobs' AND kind='f'), 'aucune FK') END
)
SELECT section, object_name AS objet, status AS statut, expected AS attendu, actual AS constate
FROM report ORDER BY section, object_name;

-- Phase 3 : colonnes supplémentaires, sans lecture de données personnelles.
WITH expected(table_name,column_name,expected_type,not_null) AS (VALUES
    ('documents','indexing_job_id','uuid',false),('documents','active_index_generation_id','uuid',false),
    ('documents','embedding_space_id','text',false),('documents','embedding_model','text',false),
    ('documents','embedding_model_revision','text',false),('documents','embedding_dimensions','integer',false),
    ('documents','indexed_page_count','integer',false),('documents','indexed_chunk_count','integer',false),
    ('documents','index_duration_ms','integer',false),('documents','indexed_at','timestamp with time zone',false),
    ('documents','index_error_code','text',false),('documents','index_valid','boolean',true),
    ('document_chunks','index_generation_id','uuid',false),('document_chunks','embedding_space_id','text',false),
    ('document_embedding_spaces','id','text',true),('document_embedding_spaces','model_name','text',true),
    ('document_embedding_spaces','model_revision','text',true),('document_embedding_spaces','runtime_version','text',true),
    ('document_embedding_spaces','dimensions','integer',true),('document_embedding_spaces','dtype','text',true),
    ('document_embedding_spaces','pooling','text',true),('document_embedding_spaces','normalized','boolean',true),
    ('document_embedding_spaces','passage_prefix','text',true),('document_embedding_spaces','query_prefix','text',true),
    ('document_embedding_spaces','max_tokens','integer',true),('document_embedding_spaces','active','boolean',true),
    ('document_embedding_spaces','created_at','timestamp with time zone',true),
    ('document_indexing_jobs','id','uuid',true),('document_indexing_jobs','document_id','uuid',true),
    ('document_indexing_jobs','requested_by','uuid',false),('document_indexing_jobs','embedding_space_id','text',true),
    ('document_indexing_jobs','state','text',true),('document_indexing_jobs','file_path','text',true),
    ('document_indexing_jobs','file_size','bigint',true),('document_indexing_jobs','storage_object_id','uuid',true),
    ('document_indexing_jobs','storage_object_version','text',true),('document_indexing_jobs','worker_id','uuid',false),
    ('document_indexing_jobs','lease_token','uuid',false),('document_indexing_jobs','lease_expires_at','timestamp with time zone',false),
    ('document_indexing_jobs','attempt_count','integer',true),('document_indexing_jobs','page_count','integer',false),
    ('document_indexing_jobs','chunk_count','integer',false),('document_indexing_jobs','duration_ms','integer',false),
    ('document_indexing_jobs','error_code','text',false),('document_indexing_jobs','started_at','timestamp with time zone',false),
    ('document_indexing_jobs','completed_at','timestamp with time zone',false),('document_indexing_jobs','created_at','timestamp with time zone',true)
)
SELECT '21 Colonnes indexation' AS section,e.table_name||'.'||e.column_name AS objet,
    CASE WHEN a.attname IS NOT NULL AND format_type(a.atttypid,a.atttypmod)=e.expected_type AND a.attnotnull=e.not_null THEN 'OK' ELSE 'ECART' END AS statut,
    e.expected_type||CASE WHEN e.not_null THEN ' NOT NULL' ELSE ' NULL autorisé' END AS attendu,
    coalesce(format_type(a.atttypid,a.atttypmod)||CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE ' NULL autorisé' END,'ABSENTE') AS constate
FROM expected e LEFT JOIN pg_attribute a ON a.attrelid=to_regclass('public.'||e.table_name) AND a.attname=e.column_name AND NOT a.attisdropped
ORDER BY objet;

WITH expected(name,signature) AS (VALUES
    ('enqueue_document_indexing_job','document_id uuid, requested_by uuid, embedding_space_id text, force_reindex boolean'),
    ('claim_document_indexing_job','worker_id uuid'),('renew_document_indexing_lease','job_id uuid, job_token uuid'),
    ('finish_document_indexing_job','job_id uuid, job_token uuid, chunks jsonb, page_count integer, duration_ms integer'),
    ('fail_document_indexing_job','job_id uuid, job_token uuid, error_code text, page_count integer, duration_ms integer'),
    ('get_document_indexing_status','document_ids uuid[]')
)
SELECT '22 RPC indexation' AS section,e.name AS objet,
    CASE WHEN p.oid IS NOT NULL AND pg_get_function_identity_arguments(p.oid)=e.signature AND NOT p.prosecdef
        AND p.proconfig @> ARRAY['search_path=""']::text[]
        AND has_function_privilege('service_role',p.oid,'EXECUTE')
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')
        THEN 'OK' ELSE 'ECART' END AS statut,
    e.signature||' ; INVOKER ; search_path vide ; service_role uniquement' AS attendu,
    coalesce(pg_get_function_identity_arguments(p.oid)||' / '||p.proacl::text,'ABSENTE') AS constate
FROM expected e LEFT JOIN pg_proc p ON p.pronamespace=to_regnamespace('public') AND p.proname=e.name ORDER BY objet;

WITH expected(name,rule) AS (VALUES
    ('document_embedding_spaces_one_active','UNIQUE WHERE active'),
    ('document_indexing_jobs_one_active','UNIQUE document_id WHERE queued/processing'),
    ('document_indexing_jobs_queue','state,created_at'),
    ('document_chunks_generation_chunk_unique','UNIQUE document_id,index_generation_id,chunk_index WHERE non NULL'),
    ('document_chunks_legacy_chunk_unique','UNIQUE document_id,chunk_index WHERE génération NULL'),
    ('document_chunks_generation_index','index_generation_id')
)
SELECT '23 Index indexation' AS section,e.name AS objet,
    CASE WHEN i.indexrelid IS NOT NULL AND i.indisvalid AND i.indisready THEN 'A_VERIFIER' ELSE 'ECART' END AS statut,
    e.rule AS attendu,coalesce(pg_get_indexdef(i.indexrelid),'ABSENT') AS constate
FROM expected e LEFT JOIN pg_index i ON i.indexrelid=to_regclass('public.'||e.name) ORDER BY objet;

WITH expected(schema_name,name,definer) AS (VALUES
    ('private','require_indexing_service',false),('private','protect_embedding_space',true),('private','cancel_document_indexing',true)
)
SELECT '24 Fonctions privées indexation' AS section,e.name AS objet,
    CASE WHEN p.oid IS NOT NULL AND p.prosecdef=e.definer AND p.proconfig @> ARRAY['search_path=""']::text[]
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
        THEN 'A_VERIFIER' ELSE 'ECART' END AS statut,
    'relire corps 003 ; droits limités et search_path vide' AS attendu,
    coalesce(jsonb_build_object('definer',p.prosecdef,'config',p.proconfig,'acl',p.proacl)::text,'ABSENTE') AS constate
FROM expected e LEFT JOIN pg_proc p ON p.pronamespace=to_regnamespace(e.schema_name) AND p.proname=e.name;

WITH expected(table_name,name) AS (VALUES ('documents','cancel_document_indexing'),('document_embedding_spaces','protect_embedding_space'))
SELECT '25 Triggers indexation' AS section,e.table_name||'.'||e.name AS objet,
    CASE WHEN t.oid IS NOT NULL AND t.tgenabled IN ('O','A') THEN 'A_VERIFIER' ELSE 'ECART' END AS statut,
    'BEFORE, pour chaque ligne ; relire événements et fonction dans 003' AS attendu,coalesce(pg_get_triggerdef(t.oid),'ABSENT') AS constate
FROM expected e LEFT JOIN pg_trigger t ON t.tgrelid=to_regclass('public.'||e.table_name) AND t.tgname=e.name;

-- Requêtes fixes exécutées seulement si le schéma nécessaire existe.
SELECT '26 Espace vectoriel' AS section,'document_embedding_spaces' AS objet,
    'A_VERIFIER' AS statut,
    '1 actif : multilingual-e5-small-761b726-q8-mean-l2-v1, révision 761b726dd34fb83930e26aab4e9ac3899aa1fa78, runtime 4.3.2, 384/q8/mean/L2, passage/query, 512' AS attendu,
    CASE WHEN (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='document_embedding_spaces'
        AND column_name IN ('id','model_name','model_revision','runtime_version','dimensions','dtype','pooling','normalized','passage_prefix','query_prefix','max_tokens','active'))=12 THEN
        query_to_xml($q$SELECT id,model_name,model_revision,runtime_version,dimensions,dtype,pooling,normalized,passage_prefix,query_prefix,max_tokens,active FROM public.document_embedding_spaces$q$,false,true,'')::text
        ELSE 'ABSENT' END AS constate;
SELECT '27 Générations' AS section,'document_chunks' AS objet,'A_VERIFIER' AS statut,
    'Les fragments legacy sans modèle ne sont pas recherchables ; les générations historiques citées sont conservées.' AS attendu,
    CASE WHEN EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='document_chunks' AND column_name='index_generation_id') THEN
        query_to_xml($q$SELECT count(*) AS total,count(*) FILTER(WHERE index_generation_id IS NULL) AS legacy FROM public.document_chunks$q$,false,true,'')::text
        ELSE 'migration 003 absente' END AS constate;

WITH expected(name,expected_type) AS (VALUES ('id','uuid'),('bucket_id','text'),('name','text'),('version','text'))
SELECT '28 Catalogue Storage pour publication' AS section,'storage.objects.'||e.name AS objet,
    CASE WHEN format_type(a.atttypid,a.atttypmod)=e.expected_type THEN 'OK' ELSE 'ECART' END AS statut,
    e.expected_type AS attendu,coalesce(format_type(a.atttypid,a.atttypmod),'ABSENTE') AS constate
FROM expected e LEFT JOIN pg_attribute a ON a.attrelid=to_regclass('storage.objects') AND a.attname=e.name AND NOT a.attisdropped;
SELECT '28 Droits catalogue Storage' AS section,'service_role / storage.objects' AS objet,
    CASE WHEN to_regclass('storage.objects') IS NOT NULL
        AND has_schema_privilege('service_role','storage','USAGE')
        AND has_table_privilege('service_role',to_regclass('storage.objects'),'SELECT')
        AND has_table_privilege('service_role',to_regclass('storage.objects'),'UPDATE') THEN 'OK' ELSE 'ECART' END AS statut,
    'USAGE du schéma, SELECT + UPDATE existants (FOR SHARE), aucune nouvelle politique Storage' AS attendu,
    CASE WHEN to_regclass('storage.objects') IS NULL THEN 'table absente' ELSE
        jsonb_build_object('select',has_table_privilege('service_role',to_regclass('storage.objects'),'SELECT'),
            'update',has_table_privilege('service_role',to_regclass('storage.objects'),'UPDATE'))::text END AS constate;

ROLLBACK;
