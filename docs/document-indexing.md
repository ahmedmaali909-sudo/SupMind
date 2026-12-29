# Phase 3 — indexation documentaire SupMind

> Mise à jour du 28 décembre 2026 : [diagnostic et reprise réelle du worker](indexing-worker-recovery.md). Les mentions ci-dessous de migration ou de PDF non testés concernent l'implémentation initiale ; la reprise récente a utilisé le schéma déjà déployé et un PDF existant de deux pages.

L'implémentation est locale et conserve les API, les uploads TUS, les designs officiels et l'authentification des phases précédentes. **La migration 003 n'a pas été exécutée sur Supabase. Le PDF SupNum de 11 pages n'a pas été téléchargé ni indexé à distance pendant ces tests.** Aucune génération de réponse IA (Phase 4) n'est ajoutée.

## Architecture

```text
Admin authentifié → POST /api/admin/documents/:id/process (JSON {})
  → contrôle session, rôle profiles, Origin exact APP_ORIGIN
  → RPC enqueue_document_indexing_job, file durable PostgreSQL
  → réponse 202 et état réel ; aucune promesse de traitement détachée

Worker Node explicite et persistant, hors fonction Vercel
  → claim atomique SKIP LOCKED, bail de 120 s, renouvellement toutes les 30 s
  → téléchargement privé borné et contrôles identité/version/taille Storage
  → processus enfant : PDF.js/unpdf → nettoyage → chunks → E5 ONNX CPU
  → nouveau contrôle Storage après inférence
  → RPC transactionnelle finish_document_indexing_job
  → insertion intégrale + publication génération + statut ready dans un seul commit
```

Le processus enfant est réutilisé pour garder un seul modèle initialisé par processus. Un document est traité à la fois par worker. Aucun port entrant, webhook, service payant ou clé de fournisseur d'inférence n'est nécessaire. Un worker local ou une machine Linux de l'université suffit pendant les essais ; il doit rester actif pour traiter la file.

Les API Next.js importent uniquement les contrats, la configuration légère et les RPC, jamais ONNX ou PDF.js. Le client privilégié HTTP existant `withAdminSupabase` reste responsable de l'autorisation. Le client CLI séparé exige un opt-in explicite et ne reçoit aucun identifiant utilisateur ou rôle fourni par un navigateur. La RPC contrôle aussi que le demandeur est réellement administrateur. Le sous-processus n'hérite pas des variables Supabase, secrets ou clés API du projet.

## Extraction et limites

- `unpdf@3.1.0`, PDF.js embarqué, extraction sans canvas natif ; Node **24+** requis par cette dépendance. Tests effectués sur Node **26.13.1**, Next **16.5.3**, Windows x64. L'image Linux Node 24 est préparée mais n'a pas été construite ici.
- Pages numérotées à partir de 1, sans mélange entre pages. Les lignes sont reconstituées par position, taille et direction d'écriture, sans inverser les caractères arabes. Espacement des colonnes conservé par tabulations ; ce n'est pas un parseur sémantique de tableaux complexes.
- Nettoyage NFC, caractères de contrôle et espaces excessifs ; accents, arabe, nombres et dates conservés. Les en-têtes/pieds répétés aux frontières des pages sont retirés prudemment après leur première occurrence. Les en-têtes numériques ou contenant des règles/missions sont conservés.
- PDF vide : `EMPTY_DOCUMENT`. Scan sans couche textuelle : `OCR_REQUIRED`. Mot de passe requis : `PDF_ENCRYPTED`. PDF invalide/non pris en charge : `PDF_EXTRACTION_FAILED`. Aucun OCR ni contournement de chiffrement.
- Bornes : PDF 20 Mio, 200 pages, 1 million de caractères, 50 000 éléments de texte/page, images déclarées 16 777 216 pixels, 256 chunks/document, 16 384 caractères/chunk. Un document trop volumineux échoue explicitement.
- Durée totale maximale du job : 10 minutes ; téléchargement borné à 60 s par tentative, requêtes Supabase à 30 s, délais configurables et reprises bornées documentés dans [la reprise du worker](indexing-worker-recovery.md). V8 du moteur : 768 Mio ; RSS surveillée chaque seconde, arrêt au-delà de 1,5 Gio. La surveillance RSS est échantillonnée : pour une limite native stricte, utiliser la limite mémoire du conteneur. Le parent peut terminer le moteur même si PDF.js reste bloqué. Aucun texte PDF ou erreur SDK brute dans les logs.

## Découpage et modèle

Les paragraphes et fins de phrases sont privilégiés. Cible 300 tokens, plage souhaitée 250–350, chevauchement proche de 50 tokens. Une fin de page ou un petit paragraphe peut produire un chunk plus court. Le compteur est le **vrai tokenizer du modèle**, préfixe et tokens spéciaux compris ; les mots ne sont pas tronqués silencieusement. Les indexes sont déterministes, de 0 à N−1, et les numéros de page originaux sont gardés.

| Paramètre | Valeur fixée |
|---|---|
| Modèle | `Xenova/multilingual-e5-small` |
| Révision | `761b726dd34fb83930e26aab4e9ac3899aa1fa78` |
| Runtime | `@huggingface/transformers@4.3.2` |
| Espace enregistré | `multilingual-e5-small-761b726-q8-mean-l2-v1` |
| CPU / quantification | `q8`, ONNX Runtime Node |
| Dimensions | 384 exactement |
| Pooling / normalisation | mean / L2 |
| Préfixes | `passage: ` pour les documents, `query: ` pour les questions |
| Limite du modèle | 512 tokens ; chunks plafonnés à 350 |
| Lot / concurrence | 4 textes, inférence sérialisée, 2 threads intra-op |

Exports réutilisables : `embedDocument`, `embedDocuments`, `embedQuery`, `countDocumentTokens`. Chaque sortie est contrôlée : tableau de 384 nombres finis, norme à ±0,001 de 1. Il n'existe aucun fallback aléatoire ni simulation d'embeddings en production. Les vecteurs de base des tests SQL sont uniquement des fixtures de contrat et ne sont jamais utilisés par le worker.

Le registre d'espace est immuable. Changer le modèle, la révision, le runtime, les préfixes ou la quantification exige une migration explicite et une réindexation ; ne pas remplacer ces paramètres en place. La dimension PostgreSQL reste `vector(384)`.

## Migration 003 — application manuelle uniquement

1. Dans Supabase SQL Editor, exécuter **tout** `database/verify.sql` avec le rôle postgres. Ce fichier est encadré par `BEGIN TRANSACTION READ ONLY` et `ROLLBACK` et n'affiche que structure, configuration et comptes agrégés.
2. Vérifier que le schéma initial et la migration **002** sont déjà présents. La phase 2 fonctionnelle ne nécessite pas de réinstaller ses tables ou ses politiques Storage.
3. Relire puis exécuter **tout** `database/migrations/003_document_indexing.sql` dans une transaction. Cette étape modifie volontairement le schéma distant ; elle n'a pas été effectuée par l'assistant.
4. Réexécuter `database/verify.sql`. Contrôler les sections 21–28 : colonnes, RPC, signatures, ACL service_role uniquement, index, triggers, espace actif, nombre de chunks legacy et catalogue Storage. La migration exige les colonnes `storage.objects(id,bucket_id,name,version)` et les droits serveur existants nécessaires à leur lecture/verrouillage ; elle ne les élargit pas. Les résultats `A_VERIFIER` demandent une relecture de la définition affichée ; ils ne constituent pas une preuve de fonctionnement.
5. Confirmer dans le tableau Documents que le PDF existant est toujours `upload_state=uploaded`. Ne pas le réenvoyer ni créer une deuxième fiche.

La migration crée deux tables : `document_embedding_spaces` et `document_indexing_jobs`, ainsi que les métadonnées de publication sur `documents` et de génération sur `document_chunks`. Les anciennes lignes restent intactes. La contrainte unique historique `(document_id,chunk_index)` est remplacée par une unicité par génération, et une unicité séparée pour les lignes legacy. Aucune table existante n'est recréée, aucun ancien chunk ni `message_sources` n'est supprimé. Les données legacy dont l'espace vectoriel est inconnu sont exclues de la recherche jusqu'à réindexation vérifiée.

RPC préparées : `enqueue_document_indexing_job`, `claim_document_indexing_job`, `renew_document_indexing_lease`, `finish_document_indexing_job`, `fail_document_indexing_job`, `get_document_indexing_status`. Exécution réservée au service_role, RLS activée sur les nouvelles tables, aucune politique existante affaiblie. `match_documents(query_embedding vector,match_threshold float,match_count integer)` conserve sa signature et ses colonnes de résultat.

L'index HNSW existant est conservé. La RPC calcule la distance exacte sur un ensemble matérialisé de générations publiées : les générations historiques ne peuvent pas évincer les résultats actifs par un filtre approximatif tardif. Ce classement n'utilise pas HNSW et privilégie la justesse pour le petit corpus MVP ; son coût doit être mesuré et optimisé si le corpus grandit.

### Transactions, reprises et conservation

- Une seule tâche active par document. Les demandes répétées réutilisent la tâche ; un index valide déjà prêt est réutilisé par défaut. Les retries après échec restent autorisés même si une ancienne génération valide existe.
- Bail expiré repris avec **nouveau token** ; un résultat d'un ancien worker est refusé. Après trois tentatives abandonnées, la tâche passe en échec ; l'administrateur peut relancer une nouvelle tâche.
- La publication vérifie encore l'état uploaded, le document, le token/bail, la taille, le chemin, l'identifiant/version Storage et l'espace de modèle. Elle relit aussi `storage.objects` et verrouille sa ligne en partage jusqu'au commit pour fermer la fenêtre entre HTTP et PostgreSQL. La recherche vérifie aussi l'identité/version réelle dans ce catalogue. Aucun fichier Storage n'est modifié par ces RPC. Indexes contigus, pages, contenu, dimensions et norme sont validés côté PostgreSQL. Une erreur au milieu des inserts annule toute la transaction.
- Une réindexation conserve les générations anciennes et leurs citations. Seule la génération active complète est recherchable. Si un nouvel essai échoue, l'ancien index valide reste disponible, avec un état d'échec visible pour le dernier essai.
- Suppression d'un document ou changement du fichier : annulation de la tâche, invalidation de l'index, refus d'une publication tardive. Aucune réponse de worker ne peut recréer un document supprimé. L'historique des tâches survit sans FK document_id ; les autres FK de génération préservent les références.
- Sans migration 003, la liste et les détails Phase 2 continuent de fonctionner (`indexing:null` pour une RPC absente). Le POST d'indexation renvoie un 503 `INDEXING_SCHEMA_REQUIRED` explicite.

## Configuration — noms uniquement

Configuration web existante : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `APP_ORIGIN`, `AUTH_RECOVERY_SECRET` ; clé serveur **une seule** parmi `SUPABASE_SECRET_KEY` et `SUPABASE_SERVICE_ROLE_KEY`. Aucun secret ne doit avoir le préfixe `NEXT_PUBLIC_`.

Worker : `NEXT_PUBLIC_SUPABASE_URL` et la clé serveur, `INDEXING_WORKER_ENABLED=true`. Recherche manuelle distante : mêmes paramètres serveur et `INDEXING_RETRIEVAL_ENABLED=true`. `INDEXING_MODEL_CACHE_DIR` est facultatif ; défaut : répertoire temporaire système `supmind-transformers`, hors dépôt. Prévoir un cache persistant accessible en écriture pour un déploiement worker. Aucun token Hugging Face n'est nécessaire pour ce modèle public.

Installation/CI CPU : définir `ONNXRUNTIME_NODE_INSTALL=skip` **dans l'environnement du shell ou du build Vercel avant `npm ci`** pour éviter les téléchargements CUDA facultatifs. Cette variable n'est pas un secret et ne change pas le modèle. Le Dockerfile la définit déjà. Le simple ajout à un fichier Next `.env` ne configure pas automatiquement une commande npm d'installation.

`APP_ORIGIN=http://localhost:3000` en développement, origine HTTPS exacte en production, sans chemin/query/fragment. Les callbacks OAuth et l'origine des mutations restent protégés par les helpers existants. SMTP Brevo et `.env.local` n'ont pas été modifiés. Les commandes CLI lisent éventuellement `.env.local` avec Node, sans l'écrire ni en afficher le contenu.

## Test manuel sur le PDF SupNum existant

Depuis `frontend/`, après application manuelle de 003 et configuration serveur :

```powershell
$env:INDEXING_WORKER_ENABLED = "true"
npm run index:worker
```

Dans un autre terminal, lancer `npm run dev`, puis se connecter avec un vrai profil admin et ouvrir `/dev-admin/documents`. Le dev-admin est volontairement indisponible en production. Retrouver **la fiche existante** `plan-orientation-strategique-supnum-2026-2030.pdf` et cliquer **Indexer le document**. Ne pas utiliser Upload pour la dupliquer. Le statut passe à En traitement, avec une mention de file tant que le worker n'a pas revendiqué la tâche. La page interroge le vrai état toutes les cinq secondes pendant le traitement.

Attendre `Prêt`, puis contrôler **11 pages**, nombre réel de fragments, modèle, 384 dimensions et durée réelle. Si un échec survient, relever le code sûr affiché ; corriger la cause et utiliser **Réessayer l'indexation** sur la même fiche. Une interruption brutale peut laisser la tâche En traitement jusqu'à expiration du bail de deux minutes ; redémarrer le worker pour la reprendre. Un PDF scanné doit échouer avec `OCR_REQUIRED`, jamais avec un faux succès.

Pour réindexer volontairement un document déjà prêt, utiliser l'API dans la console du navigateur **connecté en admin sur la même origine**, en remplaçant uniquement l'UUID :

```javascript
await fetch('/api/admin/documents/UUID/process', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ force: true })
}).then(response => response.json());
```

L'API attend un vrai objet JSON (`{}` suffit normalement) ; aucun chemin Storage, userId ou rôle ne doit être fourni. Elle renvoie 202 avec `outcome`, document, statut et résumé d'indexation ; 200 si le document possède déjà un index prêt valide. Les identifiants privés Storage, jetons de bail et embeddings ne sont pas renvoyés.

### Recherche sémantique distante, en lecture seule

Après indexation réussie :

```powershell
$env:INDEXING_RETRIEVAL_ENABLED = "true"
npm run index:retrieval
```

Le CLI utilise le **vrai** `embedQuery` puis la RPC `match_documents`. Il affiche les fragments réellement retrouvés, titre, page et score pour les questions FR/AR/EN du sujet. C'est un outil serveur opérateur : ne pas publier ses logs si les textes sont privés. Aucune réponse finale n'est générée. Une liste vide reste vide, elle n'est jamais remplacée par de faux résultats. Le seuil initial 0,75 est un point de départ à calibrer sur le corpus, pas une garantie de pertinence.

## Tests exécutables sans mutation distante

```powershell
npm run build
npm run typecheck
npm run lint
node --test tests/*.test.mjs
npm run index:smoke
npm run index:local
npm run index:retrieval-local
git diff --check
```

Les tests automatisés conservent les **106 tests existants** et ajoutent extraction réelle de fixtures locales FR/AR/EN, nettoyage/découpage, contrats du runtime, contrôles API, worker, moteur enfant, et **vraies transactions PostgreSQL/pgvector embarquées via PGlite**. Auth/Storage/SDK sont doublés dans les tests de contrat : ils ne prouvent ni l'accès à Supabase déployé ni la délivrance SMTP. Le test de PDF chiffré simule uniquement `PasswordException` du parseur ; aucun vrai PDF chiffré n'a été validé ici. PGlite utilise une connexion sérialisée : les demandes concurrentes sont testées, mais un stress multi-connexions PostgreSQL distant reste à effectuer sur un environnement autorisé.

Les trois commandes smoke utilisent l'inférence ONNX réelle, sans service externe d'inférence. `index:local` teste extraction + chunks + modèle dans le vrai sous-processus, sa réutilisation, puis les tokens de longs textes FR/AR. `index:retrieval-local` publie les **vrais** vecteurs du PDF synthétique dans PostgreSQL/pgvector local et les recherche par la même fonction de retrieval. Le corpus de test n'est pas le document officiel SupNum.

En environnement Windows Codex, la sandbox bloque `os.userInfo` utilisé par tsx ; les smoke réels ont nécessité une exécution autorisée hors sandbox. Un réseau d'entreprise peut demander les options Node `--use-env-proxy --use-system-ca`, par exemple `node --use-env-proxy --use-system-ca --conditions=react-server --import=tsx scripts/embedding-smoke.ts`. Ne jamais désactiver TLS. Ces options ne sont pas nécessaires sur tous les réseaux.

### Mesures réellement observées (Windows local)

Validation automatisée finale : **137 tests réussis, 0 échec, 0 ignoré**, dont les 106 tests précédents conservés. `npm run build`, `npm run typecheck`, `npm run lint` (sans avertissement) et `git diff --check` réussissent. Les sorties détaillées et limites ci-dessous distinguent contrats simulés, PostgreSQL local et inférence réelle.

| Test | Résultat réel |
|---|---|
| E5, nouveau processus avec poids en cache | init + 3 passages : 3 302 ms ; requêtes et test complet : 3 362 ms |
| E5 réutilisé | un passage supplémentaire : 15 ms |
| Dimensions et normes | 384 pour chaque vecteur ; normes arrondies : 1,000000 |
| Cache modèle/tokenizer | 135 392 674 octets, environ 129,1 Mio |
| RSS / pic processus E5 | 511 021 056 / 511 717 376 octets, environ 487 / 488 Mio |
| Pipeline enfant PDF FR/AR/EN | 3 pages, 3 chunks ; premier passage 13 207 ms, second 68 ms |
| Longs textes, vrai tokenizer | 11 chunks, de 296 à 323 tokens, tous ≤350 |
| Retrieval local E5 + pgvector | bonnes pages en premier : FR 1 (0,84180), AR 2 (0,82786), EN 3 (0,86291) |

**Limite de qualité réellement observée :** le smoke séparé interlangue bibliothèque comporte une requête arabe dont le passage français pertinent arrive deuxième (0,76923), derrière un distracteur arabe (0,76971). Les questions française et anglaise retrouvent le passage attendu. Ce résultat est rapporté, pas masqué ni transformé en succès sémantique. Les tests de dimensions/inférence réussissent ; la qualité de recherche sur le corpus officiel et le seuil de refus doivent être évalués avant Phase 4. Une similarité élevée n'est pas une preuve factuelle.

Le chargement avec cache vide dépend du téléchargement réseau ; son temps complet n'a pas été mesuré de façon fiable. Ces mesures sur un petit PDF ne prédisent pas le temps ou la mémoire pour 11 ou 200 pages.

## Faisabilité Vercel et déploiement alternatif

Le modèle quantifié public représente environ **118 MB** de poids ONNX ; son cache complet mesuré est plus grand. Le runtime natif ajoute des binaires, le tokenizer et les allocations mémoire. Les limites publiées des fonctions Vercel indiquent **250 MB décompressés** normalement, **2 GB RAM et 300 s maximum sur Hobby** ; l'option large function est une bêta soumise à éligibilité. Le cache temporaire d'une fonction n'est pas une garantie de persistance entre instances. Un job pouvant durer 10 minutes et nécessiter un modèle persistant ne doit pas dépendre de la vie d'une requête serveur.

Choix implémenté : **Vercel héberge Next.js et l'API de file ; un worker Node persistant sur une machine existante exécute PDF/E5.** Même modèle, mêmes préfixes, même révision et mêmes vecteurs 384. Aucune offre payante n'est introduite. La disponibilité de la machine universitaire ou du poste qui exécute le worker reste une précondition opérationnelle.

Le build Next local a produit pour `/api/admin/documents/[id]/process` une trace NFT de **113 fichiers, 2 028 735 octets (~1,94 Mio), aucun fichier ONNX/HuggingFace/unpdf/PGlite**. C'est une preuve de séparation dans ce build, pas une preuve de déploiement ou de fonctionnement sur Vercel. Le paquet final Linux/Vercel et les limites du compte doivent être recontrôlés lors du déploiement. La future API de chat Phase 4 devra définir où calculer ses embeddings de requête ; importer le modèle dans une fonction Next annulerait cette séparation.

### Conteneur préparé pour machine locale/universitaire

`frontend/Dockerfile.indexing` utilise Node 24 Debian, un utilisateur non-root, le runtime CPU, et un cache writable hors code. `.dockerignore` exclut les fichiers `.env`, caches, données PDF et node_modules. Fournir un fichier d'environnement **serveur protégé hors dépôt**, avec URL Supabase, clé serveur et `INDEXING_WORKER_ENABLED=true`. Ne pas copier `.env.local` dans une image ni passer la clé dans la ligne de commande.

Depuis `frontend/` :

```powershell
docker build -f Dockerfile.indexing -t supmind-indexing .
docker volume create supmind-e5-cache
docker run --name supmind-indexer --init --restart unless-stopped --memory=2g --cpus=2 --read-only --tmpfs /tmp:rw,nosuid,size=128m --env-file C:\secure\supmind-worker.env --mount source=supmind-e5-cache,target=/var/cache/supmind supmind-indexing
```

Adapter le chemin du fichier protégé sur Linux. Prévoir une machine disposant idéalement de **4 Go de RAM**, 2 CPU et au moins **1 Go libre** pour cache/runtime et marge ; 2 Go de limite conteneur est une borne de sécurité, pas une mesure du besoin maximal. La mémoire totale inclut parent + moteur. Le conteneur doit pouvoir joindre Supabase et, au premier chargement, Hugging Face. Après un arrêt forcé/OOM, le bail expiré permet la reprise, puis l'échec explicite après trois abandons. **Cette image n'a pas été construite ou déployée pendant l'intervention.** Tester la compatibilité Node 24/ONNX sur la machine cible ; les preuves locales actuelles portent sur Node 26 x64.

## Fichiers et dépendances de cette phase

- SQL : `database/migrations/003_document_indexing.sql`, `database/verify.sql`.
- Pipeline : `frontend/src/backend/documents/{types,limits,errors,extract,clean,chunk,process,download,worker-client,worker,engine}.ts`.
- Modèle/recherche : `frontend/src/backend/ai/{config,embeddings,retrieve}.ts`.
- API : `frontend/src/backend/admin/{api,indexing,repository,types}.ts`, `frontend/app/api/admin/documents/[id]/process/route.ts`.
- Dev-admin seulement : `frontend/components/dev-admin/{Documents.tsx,api.ts}`.
- CLI : `frontend/scripts/{indexing-worker,indexing-engine,embedding-smoke,indexing-local-smoke,retrieval-smoke}.ts`, `retrieval-local-smoke.mjs`, `create-indexing-fixtures.mjs`.
- Tests : `frontend/tests/indexing-{api,embeddings,engine,pdf,sql,worker}.test.mjs`, `frontend/tests/admin-json.test.mjs`, helpers `fixtures/{indexing-db,indexing-load}.mjs`, PDFs et licence dans `fixtures/indexing/` ; extension minimale du SDK de test `fixtures/admin.mjs`.
- Configuration : `.gitignore`, `frontend/{package.json,package-lock.json,.env.example,.dockerignore,Dockerfile.indexing}` ; documentation du présent fichier et liens dans `docs/admin-api.md`, `docs/dev-admin.md`.
- Runtime installé : `@huggingface/transformers@4.3.2`, `unpdf@3.1.0`, `tsx@4.23.16`, `server-only@0.0.1`. Dev/test : `@electric-sql/pglite@0.6.4`, `@electric-sql/pglite-pgvector@0.2.0`, `pdf-lib@1.17.1`, `@pdf-lib/fontkit@1.1.1`. Autres dépendances existantes conservées.

## Reste avant Phase 4

Appliquer et vérifier 003 manuellement ; déployer/démarrer un worker ; indexer la fiche PDF existante ; contrôler les 11 pages et la fidélité du texte ; exécuter la recherche distante FR/AR/EN et ajuster le seuil sur des questions pertinentes/hors corpus. Vérifier les reprises multi-workers et la suppression pendant traitement dans un environnement de test autorisé, puis surveiller l'espace occupé par les générations historiques (conservées pour les citations, sans purge automatique). Aucun paramètre SMTP, RLS existante ou logique Gemini/RAG de Phase 4 n'a été modifié.

Références consultées : [modèle ONNX](https://huggingface.co/Xenova/multilingual-e5-small/tree/main/onnx), [révision fixée](https://huggingface.co/Xenova/multilingual-e5-small/commit/761b726dd34fb83930e26aab4e9ac3899aa1fa78), [unpdf et limites d'extraction](https://github.com/unjs/unpdf), [limites Vercel](https://vercel.com/docs/functions/limitations), [extension pgvector de PGlite](https://pglite.dev/extensions/).
