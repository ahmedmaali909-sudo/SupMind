# Reprise du worker — 28 décembre 2026

## Cause et preuves avant modification

Les trois jobs récents portent `STORAGE_UNAVAILABLE`, avec des durées de **30 417, 31 027 et 32 615 ms**. Les requêtes Supabase et le téléchargement étaient plafonnés à 30 secondes. Le worker masquait les exceptions réseau/HTTP derrière ce seul code et arrêtait la file dès la première erreur de claim, en suggérant systématiquement la migration 003.

Les contrôles distants en lecture seule ont confirmé : bucket **`documents` privé**, PDF autorisés, limite 20 Mio ; historique des jobs accessible ; `get_document_indexing_status` HTTP 200. Les identifiants et le projet chargés correspondent au fichier local, sans afficher leurs valeurs.

Avant toute correction, le PDF du dernier échec a été téléchargé via le même endpoint authentifié : **HTTP 200, 177 300 octets, 2,692 secondes**. Chemin sûr, sans préfixe de bucket ajouté ; identité, version et taille identiques au job ; signature PDF valide.

**Limite historique :** les anciens messages ne conservent ni exception ni statut HTTP. Les durées correspondent au plafond de 30 secondes, mais ne permettent pas d'établir s'il s'agissait de DNS, d'une connexion interrompue ou d'une indisponibilité temporaire Supabase. Aucun défaut permanent de bucket, chemin, clé ou migration n'a été reproduit. Le défaut certain corrigé est l'absence de reprise et le diagnostic trompeur de la file ; la cause réseau privée précise ne peut pas être inventée.

## Corrections

- Traces `supmind_indexing` par étape : métadonnées, téléchargement, file, heartbeat, PDF/E5, publication et enregistrement d'échec. Liste blanche de codes réseau/SQL, statuts HTTP, durées et compteurs. Aucun texte PDF, chemin privé, URL, token de bail, clé ou erreur brute.
- Lectures Storage : trois tentatives maximum sur erreur transitoire, avec attente bornée. Un flux interrompu repart de zéro ; taille exacte et identité/version restent vérifiées avant/après. Pas de reprise sur objet changé ou refus HTTP 401/403/404. La cause des erreurs de métadonnées reste côté serveur, non énumérable et absente des réponses API.
- Téléchargement : défaut **60 s**, `INDEXING_DOWNLOAD_TIMEOUT_MS` configurable entre 1 et 120 s. Requêtes Supabase : défaut **30 s**, `INDEXING_REQUEST_TIMEOUT_MS` entre 1 et 60 s. Maximum de dix minutes par job conservé.
- File : six tentatives maximum sur panne transitoire, délais de 1/2/4/8/16 s. Annulation propagée au claim. Codes distincts : `INDEXING_SCHEMA_REQUIRED`, `INDEXING_ACCESS_DENIED`, `INDEXING_QUEUE_RPC_FAILED`, `INDEXING_QUEUE_UNAVAILABLE`. La migration n'est suggérée que pour les erreurs de schéma correspondantes.
- Heartbeat : une reprise sur panne transitoire. Une réponse explicite `false` reste une perte de bail définitive. Les contrôles SQL du token, de l'expiration et de la version Storage restent inchangés. Aucun rejeu automatique du RPC de publication.
- Si la réponse d'un claim est perdue après sa validation serveur, son bail éventuel reste protégé et récupérable par la logique existante après expiration.

## Test réel réussi

Une nouvelle tâche a été créée pour **un seul document déjà en échec**, via les RPC existantes, sans upload ni `force_reindex` :

| Contrôle | Résultat réel |
|---|---|
| Téléchargement pendant le job | 177 300 octets en 398 ms |
| Extraction / découpage / E5 local | 2 pages, 5 fragments ; 3 685 ms |
| Publication PostgreSQL | RPC réussie, document `ready`, index actif valide |
| Vecteurs relus en base | 5 vecteurs normalisés de 384 dimensions |
| Pagination / ordre | Pages valides, index consécutifs |
| Durée complète opérateur | 10 670 ms, précontrôles et vérifications inclus |
| Préservation | Objet Storage inchangé, anciens fragments conservés, bucket privé |

Ce test utilise le vrai PDF, PDF.js, le modèle E5 réel et la base distante. Aucun fournisseur de génération IA n'a été appelé. Les anciennes entrées de jobs échoués sont conservées ; les autres documents n'ont pas été automatiquement réindexés.

Les RPC de planification, claim et publication ont été exercées sur le schéma déployé. Aucune migration, modification RLS ou commande SQL destructive n'a été exécutée. Les permissions d'un compte étudiant n'ont pas été testées avec une session réelle ; les protections de rôles/baux sont couvertes par les régressions locales.

## PowerShell

Arrêter l'ancien worker avec `Ctrl+C`, puis démarrer normalement :

```powershell
Set-Location C:\Users\MO\SupNum_Assistant_IA\frontend
npm.cmd run index:worker
```

Les délais ont des valeurs par défaut : `.env.local` n'a pas été modifié. Pour les autres échecs, utiliser **Réessayer l'indexation** sur la fiche existante de `/dev-admin/documents`, sans réenvoyer le PDF.

CLI opérateur facultatif, développement seulement, pour un document encore en échec :

```powershell
# Arrêter les autres workers ; la file active doit être vide.
$env:INDEXING_REAL_TEST_ENABLED = 'true'
npm.cmd run index:retry -- --document=UUID_DU_DOCUMENT_EN_ECHEC
Remove-Item Env:INDEXING_REAL_TEST_ENABLED
```

Ce CLI exige `INDEXING_WORKER_ENABLED=true`, un ancien demandeur encore administrateur et un upload vérifié. Il effectue ses précontrôles en lecture seule avant de planifier, refuse une file active et utilise les RPC existantes. Ne pas réindexer le document désormais `ready` uniquement pour répéter le test.

## Tests et fichiers

Typecheck, lint ciblé et **40 tests d'indexation** réussis. Les erreurs réseau/HTTP, interruptions de flux, baux et heartbeat sont simulés dans les régressions ; les fixtures PDF sont réelles et les tests SQL utilisent PostgreSQL/pgvector embarqué PGlite, sans écriture Supabase distante.

```powershell
npm.cmd run typecheck
node --test tests/indexing-network.test.mjs tests/indexing-worker.test.mjs tests/indexing-engine.test.mjs tests/indexing-pdf.test.mjs tests/indexing-embeddings.test.mjs tests/indexing-api.test.mjs tests/indexing-sql.test.mjs
```

Fichiers concernés :

- `frontend/src/backend/documents/{network,queue,download,worker,worker-client}.ts`.
- `frontend/lib/storage/documents.ts`.
- `frontend/scripts/{indexing-worker,indexing-retry}.ts`.
- `frontend/package.json`, `frontend/.env.example`.
- `frontend/tests/{indexing-network,indexing-worker}.test.mjs`.
- Ce rapport et `docs/document-indexing.md`.

Branche `ahmed`, changements précédents préservés, aucun commit/push ni changement UI. La disponibilité future du réseau/Supabase n'est pas garantie par ce succès ; les nouvelles traces permettent de diagnostiquer un éventuel nouvel incident.
