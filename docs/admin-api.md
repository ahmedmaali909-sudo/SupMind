# API administrateur permanente — SupMind

Les points d’entrée sont
dans `frontend/app/api/admin`, les services dans `frontend/src/backend/admin`,
et les adaptateurs Storage dans `frontend/lib/storage`. Les exemples ci-dessous sont des formats de contrat,
pas des résultats d'intégration Supabase.

## Préparation manuelle

1. Conserver les six tables, les rôles, les triggers et les politiques existants.
   Le bucket existant est `documents`, privé, PDF uniquement, **20 Mio**.
2. Relire puis appliquer manuellement
   [`database/migrations/002_admin_documents.sql`](../database/migrations/002_admin_documents.sql)
   dans SQL Editor avec le rôle `postgres`. Cette migration n'a pas été exécutée
   pendant le développement. Elle ajoute huit colonnes aux documents et une
   nouvelle table de récupération `document_cleanup_jobs`. Elle ne recrée aucune
   table ou politique existante, ne modifie pas pgvector et ne lance aucun RAG.
3. Les nouveaux champs sont nécessaires pour distinguer un transfert non vérifié
   d'un PDF accepté et mémoriser taille, identité et version réelles de l'objet.
   Les anciennes lignes restent `unverified`, sans prétendre que leurs fichiers
   ont été contrôlés. Le journal de nettoyage survit à la suppression des documents,
   afin de récupérer les objets produits tardivement par une reprise TUS.
4. Configurer côté serveur `APP_ORIGIN` et une seule des clés
   `SUPABASE_SECRET_KEY` ou `SUPABASE_SERVICE_ROLE_KEY`. Conserver les variables
   publiques Supabase et `AUTH_RECOVERY_SECRET` existantes. En local :
   `APP_ORIGIN=http://localhost:3000`. En production : origine HTTPS exacte,
   sans chemin, paramètres ou fragment. Ne jamais copier ces secrets dans le
   navigateur, le code, les journaux ou la documentation partagée.
5. Exécuter intégralement [`database/verify.sql`](../database/verify.sql) en lecture
   seule. Il contrôle désormais aussi les colonnes d'envoi, le journal privé et
   la limite **20971520 octets**. Lire les lignes `ECART` et `A_VERIFIER`.
   Le fichier de préparation Storage `001` utilise maintenant 20 Mio ; ne pas le
   réappliquer à un bucket déjà correctement configuré.

La migration 002 protège la table de nettoyage avec RLS
activée, aucun accès `PUBLIC`, `anon` ou `authenticated`, accès `service_role`.
Les opérations passent toujours par une vérification serveur administrateur.

## Authentification, sécurité et conventions

- Toutes les routes vérifient séparément la session avec les helpers existants,
  puis le rôle réel dans `public.profiles`. Les métadonnées de connexion ou un
  champ `role` envoyé par le client ne constituent jamais une autorisation.
- Session absente : JSON **401**. Profil absent/non administrateur : JSON **403**.
  Le client privilégié n'est créé qu'après autorisation serveur.
- Depuis un navigateur, utiliser les cookies de session et
  `credentials: "same-origin"`. L'API n'accepte pas une clé privilégiée fournie
  par le navigateur et ne prévoit pas d'authentification par clé dans ses requêtes.
- Toute mutation et toute génération d'aperçu exige l'en-tête `Origin` exactement
  égal à `APP_ORIGIN`. Le navigateur l'ajoute aux requêtes POST/PATCH/DELETE.
  Aucun fallback vers `Host`, `Referer` ou une origine client n'est utilisé.
- Les corps acceptés sont uniquement JSON, limités à **8 Kio**. Aucun endpoint
  n'accepte de corps PDF ou multipart. Les champs et paramètres inconnus sont refusés.
- Pour une mutation sans paramètres, envoyer explicitement `{}` avec
  `Content-Type: application/json`, notamment pour `complete`, `upload`, `preview`,
  `cleanup` et DELETE. Un POST sans corps peut malgré tout exposer un flux côté
  Next.js ; sans ce format JSON, la validation répond `415 JSON_REQUIRED`.
  L'adaptateur `adminFetch` applique ce format automatiquement aux mutations.
- Toutes les réponses portent `Cache-Control: private, no-store`. Aucun contenu
  de conversation, mot de passe, jeton Auth ou secret serveur n'est retourné.
- Les erreurs SDK et les URL signées ne sont jamais journalisées par ces modules.

Les types canoniques se trouvent dans
[`frontend/src/backend/admin/types.ts`](../frontend/src/backend/admin/types.ts).
Ils peuvent être importés avec `import type` par le frontend officiel :

```ts
interface Pagination { page: number; pageSize: number; total: number; totalPages: number }
interface PageResult<T> { data: T[]; pagination: Pagination }
interface ApiErrorBody { error: { code: string; message: string; retryable: boolean } }
type DocumentStatus = "pending" | "processing" | "ready" | "failed";
type UploadState = "unverified" | "awaiting_upload" | "validating" | "uploaded" | "failed" | "deleting";
```

## Routes

| Méthode et chemin | Corps | Réponse réussie |
| --- | --- | --- |
| `GET /api/admin/stats` | Aucun | `AdminStats`, 200 |
| `GET /api/admin/activity` | Aucun | Questions par jour UTC, étudiants distincts, variations et satisfaction |
| `GET /api/admin/notifications` | Aucun | 50 dernières notifications et total non lu |
| `POST /api/admin/notifications` | `{"id":42}` ou `{"id":"all"}` | État de lecture pour cet administrateur |
| `POST /api/admin/users` | `{"page":1,"search":""}` | Profils et e-mails, 20 par page |
| `GET /api/admin/users` | Aucun | `PageResult<AdminUser>`, 200 |
| `GET /api/admin/documents` | Aucun | `PageResult<AdminDocument>`, 200 |
| `POST /api/admin/documents` | Déclaration du PDF | `UploadResult`, 201 |
| `GET /api/admin/documents/[id]` | Aucun | `AdminDocument`, 200 |
| `PATCH /api/admin/documents/[id]` | Titre et/ou catégorie | `AdminDocument`, 200 |
| `DELETE /api/admin/documents/[id]` | JSON `{}` | `{ "deleted": true, "cleanupScheduled": true }`, 200 |
| `POST /api/admin/documents/[id]/upload` | JSON `{}` | Plan de reprise `UploadResult`, 200 |
| `POST /api/admin/documents/[id]/complete` | JSON `{}` | PDF vérifié `AdminDocument`, 200 |
| `POST /api/admin/documents/[id]/preview` | JSON `{}` | `PreviewResult`, 200 |
| `POST /api/admin/documents/cleanup` | JSON `{}` | `CleanupResult`, 200 |

`[id]` est un UUID PostgreSQL. Il n'existe aucune route de changement de rôle,
de suppression de compte ou d'indexation.

### Statistiques

```json
{
  "students": 120, "administrators": 3, "documents": 8,
  "pendingDocuments": 5, "processingDocuments": 0,
  "readyDocuments": 2, "failedDocuments": 1,
  "conversations": 35, "recentDocuments": []
}
```

Les valeurs ci-dessus sont illustratives. Le serveur exécute huit comptages
exacts `HEAD` en parallèle et une lecture limitée aux cinq documents récents.
Les compteurs de documents utilisent leur statut d'indexation réel ; un transfert
incomplet peut donc être compté comme `pending`. Les conversations comptées sont
celles de PostgreSQL, pas les caches locaux des navigateurs.

### Utilisateurs et pagination

Exemple : `GET /api/admin/users?page=1&pageSize=20&search=Ahmed&role=student`.

- `page` : entier positif, défaut 1 ; `pageSize` : 1 à 50, défaut 20.
- L'offset est limité à 50000 ; aucune valeur négative, répétée ou non entière.
- `search` : recherche par nom, maximum 100 caractères ; `role` : `student` ou `admin`.
- Tri stable : création décroissante, puis UUID décroissant.

```json
{
  "data": [{
    "id": "10000000-0000-4000-8000-000000000001",
    "fullName": "Nom illustratif", "avatarUrl": null,
    "role": "student", "createdAt": "2026-12-26T12:00:00Z"
  }],
  "pagination": { "page": 1, "pageSize": 20, "total": 1, "totalPages": 1 }
}
```

Les avatars renvoyés sont uniquement des URL HTTPS sans identifiants intégrés.
Les profils sont en lecture seule. GET reste réservé aux données de profil.
Pour l'annuaire officiel, POST interroge Supabase Auth Admin côté serveur et joint les
e-mails par identifiant. La recherche sur le nom et l'adresse précède la pagination.
Le texte recherché reste dans le JSON. Aucune métadonnée Auth supplémentaire ne sort du serveur.

### Activité et notifications

Après les migrations 001 à 004, ouvrir le SQL Editor Supabase avec le rôle postgres,
relire puis exécuter manuellement [005_admin_analytics_notifications.sql](../database/migrations/005_admin_analytics_notifications.sql).
Les tables privées ont RLS sans accès direct. Seuls les appels serveur autorisés
peuvent utiliser les trois fonctions publiques. Aucun nouveau secret à configurer.

Une question correspond à une soumission acceptée par le serveur après validation et
limitation, même si la réponse échoue. Après la réponse, Next.js enregistre l'identifiant
du profil et de la requête, le statut étudiant et l'heure UTC. Un échec de collecte
produit QUESTION_ANALYTICS_UNAVAILABLE sans interrompre le chat. Aucun historique local
n'est importé. La suppression du profil supprime ses événements.

Les périodes comprennent aujourd'hui et les 6 ou 29 jours précédents en UTC. Les
tendances comparent les périodes consécutives, sauf référence nulle ou incomplète.
Les variations des stocks de profils et documents incluent les suppressions.
Les étudiants actifs sont les étudiants distincts ayant envoyé au moins une question
sur sept jours. La satisfaction est la part de votes positifs parmi les événements
évalués (champ satisfied non nul). Le chatbot ne collecte pas encore de votes.

Les notifications commencent à l'installation. Elles proviennent des créations de profils
étudiants, validations de PDF, suppressions et transitions finales des tâches d'indexation.
La cloche se rafraîchit à l'ouverture et toutes les 30 secondes dans l'onglet visible.

### Documents, recherche et modifications

Exemple :
`GET /api/admin/documents?page=1&pageSize=20&search=Reglement&status=pending&category=Scolarite`.

Même pagination que les utilisateurs. Filtres supplémentaires : `status`,
`category` (égalité exacte, maximum 80 caractères), `uploadState`. La recherche
porte sur le titre. `GET /documents/[id]` renvoie le même objet individuel :

```json
{
  "id": "40000000-0000-4000-8000-000000000004",
  "title": "Règlement des études", "fileName": "reglement.pdf",
  "category": "Scolarité", "status": "pending", "uploadState": "uploaded",
  "fileSize": 20480, "expectedSize": 20480,
  "uploadExpiresAt": "2026-12-26T13:00:00Z", "uploadErrorCode": null,
  "uploadedBy": "10000000-0000-4000-8000-000000000001",
  "createdAt": "2026-12-26T12:00:00Z", "updatedAt": "2026-12-26T12:01:00Z"
}
```

Le chemin interne, l'identifiant et la version Storage ne sont pas exposés dans
ces objets de consultation. `fileSize` reste `null` tant que le PDF n'est pas
vérifié ; `expectedSize` est uniquement une déclaration d'envoi.

```http
PATCH /api/admin/documents/40000000-0000-4000-8000-000000000004
Content-Type: application/json

{ "title": "Nouveau titre", "category": null }
```

Titre : 1 à 200 caractères ; catégorie : maximum 80, `null` pour la retirer.
Aucun remplacement de fichier, changement de statut, rôle ou propriétaire n'est
accepté par PATCH. Pour remplacer un PDF, créer un nouveau document puis supprimer
l'ancien après vérification.

## Envoi PDF direct et reprenable

1. Vérifier localement le fichier, puis appeler `POST /api/admin/documents` :

   ```json
   { "title": "Règlement", "category": "Scolarité", "fileName": "reglement.pdf",
     "fileSize": 20480, "contentType": "application/pdf" }
   ```

2. La réponse `201` contient `{ "document": { ... }, "upload": { ... } }`.
   Le plan suit le contrat TypeScript :

   ```ts
   interface UploadPlan {
     documentId: string;
     bucket: "documents";
     path: string; // admin-uploads/<UUID document>/<UUID aléatoire>.pdf
     endpoint: string; // endpoint TUS Supabase configuré côté serveur
     expiresAt: string; // autorisation applicative d'une heure
     maxBytes: number; // 20971520
     expectedSize: number;
     fileName: string;
   }
   ```

   Le serveur crée d'abord la métadonnée `pending/awaiting_upload` et une tâche
   durable de récupération. Le chemin est généré par le serveur et ne dépend pas
   du nom de fichier envoyé par le navigateur.

3. Utiliser l'adaptateur permanent
   [`frontend/lib/storage/upload.ts`](../frontend/lib/storage/upload.ts), ou
   reproduire le même protocole dans le frontend officiel :

   ```ts
   import { startPdfUpload } from "@/lib/storage/upload";
   const transfer = startPdfUpload(file, result.upload, authenticatedAdmin.id, (sent, total) => {
     // Afficher uniquement la progression réellement transmise.
   });
   await transfer.completion;
   // transfer.cancel() arrête le transfert et tente de terminer la ressource TUS.
   ```

   TUS envoie directement les octets à Supabase, par blocs de **6 Mio**, avec le
   JWT réel de la session et la clé publique. `x-upsert=false` interdit l'écrasement.
   Le cache de reprise est cloisonné par utilisateur et document ; ses URL sont
   validées avant d'y envoyer des identifiants. Aucun secret serveur n'est transmis.

4. Après succès du transfert, appeler `POST /documents/[id]/complete`. Un verrou
   conditionnel en base empêche deux validations simultanées. La vérification
   contrôle les métadonnées réelles Storage, la taille exacte annoncée, le type
   PDF, le début `%PDF-` et la fin `%%EOF`. Seules deux plages d'au plus 1024 octets
   chacune transitent par le serveur. Un objet modifié pendant la vérification
   est refusé. Cette étape n'extrait aucun texte et ne réalise pas une analyse antivirus.
5. Le PDF accepté passe à `uploadState=uploaded`. Le statut d'indexation des
   nouveaux documents reste **`pending`**. Une seconde confirmation est idempotente.
   Les anciens documents `unverified` peuvent être contrôlés par ce même endpoint,
   sans modifier artificiellement leur statut d'indexation existant.
6. Après interruption, demander `POST /documents/[id]/upload`, puis sélectionner
   le fichier annoncé pour reprendre avec TUS. Cette opération est réservée à
   l'administrateur initiateur et refuse une autorisation expirée. Après expiration,
   supprimer le transfert puis en créer un nouveau. L'annulation ne prétend pas
   qu'un objet déjà finalisé a été effacé : la liste permet sa vérification ou sa suppression.

Un fichier invalide est retiré et marqué `uploadState=failed`. Une panne temporaire
ou un objet encore absent reste récupérable ; un lease abandonné peut être repris
après deux minutes. Une API réussie n'est jamais simulée lorsque Storage ou la base échoue.

Ce protocole suit les [envois reprenables Supabase](https://supabase.com/docs/guides/storage/uploads/resumable-uploads)
et évite les corps PDF dans les [Functions Vercel](https://vercel.com/docs/functions/limitations).

## Aperçu privé

`POST /documents/[id]/preview` exige un administrateur et un PDF vérifié dont
l'identifiant, la version et la taille Storage correspondent encore au contrôle :

```json
{ "url": "<URL signée privée : ne pas journaliser>", "expiresIn": 60,
  "expiresAt": "2026-12-26T12:01:00Z" }
```

Garder l'URL uniquement en mémoire, dans un aperçu privé avec une politique
`no-referrer`. Ne pas la copier dans les logs, l'historique applicatif ou un cache
persistant. Un nouveau lien exige une nouvelle autorisation serveur. L'expiration
empêche les nouveaux accès ; elle ne retire pas les octets déjà téléchargés par
un utilisateur autorisé.

## Suppression et récupération des objets orphelins

DELETE enregistre d'abord une tâche durable, marque le document `deleting` et
son indexation `failed`, retire le fichier, puis supprime la métadonnée. Les FK
existantes assurent la cascade sur les fragments et références de sources. Un
chemin partagé par plusieurs documents est refusé pour préserver les autres lignes.

Si Storage échoue, la ligne reste `deleting` et DELETE peut être réessayé. Si la
base échoue après retrait du fichier, DELETE termine la suppression au prochain
appel. Une ligne déjà supprimée donne également 200. Aucune transaction PostgreSQL
ne peut inclure atomiquement une opération Storage : ce journal est la compensation.

Les URL TUS peuvent rester valides jusqu'à 24h. Le journal attend donc **25h après
la fin de l'autorisation d'envoi** avant de supprimer un objet tardif. Appeler
`POST /documents/cleanup` avec une vraie session administrateur traite jusqu'à
20 tâches échues et renvoie par exemple :

```json
{ "inspected": 3, "removed": 1, "retained": 2, "failed": 0 }
```

Un fichier vérifié toujours référencé est conservé. Les transferts non acceptés
expirés sont supprimés ; les échecs gardent leur tâche, réessayable après 15 minutes.
Aucune tâche cron distante n'a été créée : il faut effectuer cette maintenance
depuis une interface administrateur ou prévoir ultérieurement un worker autorisé.
Les objets historiques sans métadonnée ni tâche ne sont pas supprimés automatiquement.

## Erreurs

Format commun :

```json
{ "error": { "code": "UPLOAD_NOT_FOUND", "message": "L'objet n'est pas encore disponible. Terminez l'envoi puis réessayez.", "retryable": true } }
```

| HTTP | Codes principaux | Action frontend |
| --- | --- | --- |
| 400 | `INVALID_INPUT`, `INVALID_JSON` | Corriger champs, paramètres ou UUID |
| 401 | `AUTH_REQUIRED`, `SESSION_CHANGED` | Refaire la connexion |
| 403 | `ADMIN_REQUIRED`, `ORIGIN_FORBIDDEN`, `UPLOAD_OWNER_REQUIRED` | Refuser l'action ; vérifier rôle/origine/initiatrice |
| 404 | `DOCUMENT_NOT_FOUND` | Actualiser la liste |
| 409 | `DOCUMENT_BUSY`, `DOCUMENT_DELETING`, `UPLOAD_NOT_FOUND` | Attendre ou reprendre la suppression/vérification |
| 409 | `UPLOAD_NOT_RESUMABLE`, `UPLOAD_NOT_COMPLETABLE`, `UPLOAD_NOT_VERIFIED` | Suivre l'état d'envoi indiqué |
| 409 | `OBJECT_CHANGED`, `UNSAFE_STORAGE_PATH`, `SHARED_STORAGE_PATH` | Revue du fichier ou de ses références |
| 410 | `UPLOAD_EXPIRED` | Supprimer le transfert puis recommencer |
| 413 | `FILE_TOO_LARGE`, `BODY_TOO_LARGE` | Respecter 20 Mio pour le PDF, 8 Kio pour le JSON |
| 415 | `INVALID_PDF`, `JSON_REQUIRED` | Fournir un PDF réel et envoyer seulement du JSON à l'API |
| 422 | `SIZE_MISMATCH` | Recommencer avec le fichier annoncé |
| 503 | `SCHEMA_NOT_READY`, `SERVER_NOT_CONFIGURED`, `ORIGIN_NOT_CONFIGURED` | Terminer la configuration manuelle |
| 503 | `DATABASE_UNAVAILABLE`, `STORAGE_UNAVAILABLE`, `STORAGE_RANGE_UNAVAILABLE`, `SERVICE_UNAVAILABLE`, `DELETE_RETRY_REQUIRED` | Conserver le contexte et réessayer, sans annoncer un succès |

Le SDK d'envoi navigateur traite aussi les conflits TUS 409, les limites 429 et
les pannes réseau. Il n'expose jamais les détails bruts d'erreur du fournisseur.

## Validation et limites constatables

Les tests isolent Supabase avec des fixtures et contrôlent le vrai code des routes,
services, helpers d'autorisation et adaptateurs. Ils ne prouvent pas la disponibilité
du schéma distant, les politiques effectivement déployées, les lectures HTTP Range,
la livraison Brevo ou un envoi TUS réel. Ces points nécessitent les tests manuels
autorisés de [admin-verification.md](admin-verification.md). Aucun compte ou fichier de production
n'a été créé, modifié ou supprimé pendant les tests automatisés.

## Extension Phase 3

`POST /api/admin/documents/:id/process` attend un objet JSON (`{}` ou `{ "force": true }`).
La session, le rôle admin en base et l'Origin sont vérifiés par les mêmes helpers.
202 : tâche durable planifiée ou déjà active ; 200 : index valide déjà prêt.
La réponse contient le document et `indexing` (pages, chunks, modèle, dimensions,
durée et code d'erreur sûr). Un worker persistant effectue le traitement ; aucune
promesse de traitement n'est détachée de la requête. Liste et détail suivent l'état réel.
Aucun token de bail, chemin privé ou vecteur n'est exposé.

Voir [document-indexing.md](document-indexing.md) pour la migration **003** à appliquer
manuellement, le worker, les reprises et les tests réels E5/pgvector locaux.
Sans cette migration, le POST explique `INDEXING_SCHEMA_REQUIRED` ; les API Phase 2
de liste et de détail restent disponibles.
