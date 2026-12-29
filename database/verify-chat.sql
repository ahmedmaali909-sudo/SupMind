-- Phase 4 : vérification seulement, métadonnées et permissions, aucune donnée personnelle.
-- Exécuter entièrement dans SQL Editor, après relecture/application manuelle de 004.
BEGIN TRANSACTION READ ONLY;
WITH expected(name) AS (VALUES ('chat_user_limits'),('chat_request_receipts'))
SELECT 'Tables privées' AS section,'private.'||e.name AS objet,
    CASE WHEN c.oid IS NOT NULL AND c.relrowsecurity THEN 'OK' ELSE 'ECART' END AS statut,
    'table privée, RLS activée, aucune permission directe pour les rôles API' AS attendu,
    coalesce(jsonb_build_object('rls',c.relrowsecurity)::text,'ABSENTE') AS constate
FROM expected e LEFT JOIN pg_class c ON c.oid=to_regclass('private.'||e.name);
WITH expected(name) AS (VALUES ('chat_user_limits'),('chat_request_receipts')),
roles(name) AS (VALUES ('anon'),('authenticated'),('service_role'))
SELECT 'Droits tables' AS section,'private.'||e.name||' / '||r.name AS objet,
    CASE WHEN to_regclass('private.'||e.name) IS NOT NULL AND NOT has_table_privilege(to_regrole(r.name),to_regclass('private.'||e.name),'SELECT,INSERT,UPDATE,DELETE') THEN 'OK' ELSE 'ECART' END AS statut,
    'aucun accès direct, même pour service_role' AS attendu,
    coalesce(has_table_privilege(to_regrole(r.name),to_regclass('private.'||e.name),'SELECT,INSERT,UPDATE,DELETE')::text,'objet/rôle absent') AS constate
FROM expected e CROSS JOIN roles r;
WITH expected(name,result) AS (VALUES ('reserve_chat_request','jsonb'),('release_chat_request','void'))
SELECT 'RPC chat' AS section,e.name AS objet,
    CASE WHEN p.oid IS NOT NULL AND pg_get_function_identity_arguments(p.oid)='request_id uuid'
      AND pg_get_function_result(p.oid)=e.result AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""']::text[]
      AND has_function_privilege(to_regrole('authenticated'),p.oid,'EXECUTE')
      AND NOT has_function_privilege(to_regrole('anon'),p.oid,'EXECUTE')
      AND NOT has_function_privilege(to_regrole('service_role'),p.oid,'EXECUTE')
      AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')
      THEN 'OK' ELSE 'ECART' END AS statut,
    'request_id uuid ; DEFINER, search_path vide ; authenticated uniquement ; identité auth.uid()' AS attendu,
    coalesce(jsonb_build_object('signature',pg_get_function_identity_arguments(p.oid),'acl',p.proacl,'configuration',p.proconfig)::text,'ABSENTE') AS constate
FROM expected e LEFT JOIN pg_proc p ON p.pronamespace=to_regnamespace('public') AND p.proname=e.name;
SELECT 'Corps de fonction' AS section,'reserve_chat_request' AS objet,'A_VERIFIER' AS statut,
    'auth.uid + rôle réel ; verrou par utilisateur ; 10/min ; bail 90 s ; reçus 15 min ; aucun texte de conversation' AS attendu,
    coalesce((SELECT prosrc FROM pg_proc WHERE pronamespace=to_regnamespace('public') AND proname='reserve_chat_request'),'ABSENT') AS constate;
ROLLBACK;
