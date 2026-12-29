# Phase 4 — SupMind, RAG et intégration au chatbot officiel

> État courant des fournisseurs et essais réels : [stabilisation du 28 décembre 2026](provider-stabilization.md). Les observations d'absence d'inférence réelle et les anciens délais/ordres ci-dessous concernent l'implémentation initiale.

La Phase 4 prolonge les phases 1–3 sans réindexation ni modification des documents distants. Elle remplace les réponses de démonstration dans **`/chatbot`**, conserve le design de Siham, l'authentification, Brevo, les thèmes, la navigation et l’administration. Aucun `/dev-chat` n'est créé. Aucune opération SQL distante, aucun déploiement et aucun appel réel de génération n'ont été exécutés pendant l'implémentation.

## Architecture complète

```text
Interface officielle /chatbot
  → POST /api/chat : JSON {message, requestId, conversationId}
  → JWT vérifié + profil student/admin lu côté serveur
  → Origin exact APP_ORIGIN + taille/UUID/champs validés
  → limitation par utilisateur + anti-doublons
  → langue FR/AR/EN et réponses sociales locales si appropriées
  → classification sémantique du périmètre institutionnel
  → query: ... vers le service E5 HTTP protégé
  → même E5 Phase 3, révision/q8/mean/L2/384 inchangés
  → match_documents : générations publiées valides uniquement
  → seuil, top-k, retrait des doublons et budget de contexte
  → génération JSON avec affirmations + citations + extraits exacts
  → validation déterministe des citations, nombres et contenus sûrs
  → vérification séparée de l'étayage, pertinence, langue et conflits
  → numérotation des références et réponse structurée
  → Markdown sûr + badges des vraies sources, page et extrait
```

Une réponse factuelle n'est publiée qu'après ces contrôles. Les titres, UUID, pages et extraits viennent des lignes réellement retrouvées, jamais des métadonnées inventées par le modèle. Les scores de similarité restent côté serveur : ce ne sont pas des pourcentages d'exactitude. Les salutations, remerciements et présentations de SupMind n'ont pas besoin de documents ni de citations.

Le backend renvoie `answer`, `sources`, `language`, `grounded`, `responseType`. Les types sont `answer`, `greeting`, `identity`, `thanks`, `out_of_scope`, `insufficient_evidence`, `clarification`, `prompt_injection`. Les erreurs techniques utilisent un statut HTTP approprié et un message localisé sûr, distinct d'un manque d'information documentaire.

## Identité, périmètre et grounding

Le prompt permanent est centralisé dans `frontend/src/backend/chat/prompt.ts`, marqué `server-only`. SupMind se présente comme une IA dédiée à SupNum, sans prétendre être humain ni bénéficier d'un agrément officiel non établi. Le même prompt est utilisé pour tous les fournisseurs.

Le périmètre comprend les informations institutionnelles, études, inscriptions, examens, stages, règlements, programmes et services de SupNum couverts par les documents autorisés. Les exercices de programmation/mathématiques, recettes, sport ou questions sur un autre établissement restent hors périmètre même si le mot SupNum est ajouté. La classification sémantique reconnaît les questions naturelles sans ce mot, et extrait uniquement la portion institutionnelle des questions mixtes. Un contexte ambigu appelle une précision.

Défenses complémentaires :

- Heuristiques prudentes pour les requêtes évidentes et tentatives d'injection ; elles ne constituent pas le seul contrôle de périmètre.
- Questions et PDF encodés comme données JSON non fiables, jamais comme instructions système.
- Exclusion des passages présentant des instructions manifestement hostiles ; filtrage des sorties techniques, HTML et liens générés.
- Chaque affirmation cite 1–3 extraits **présents dans les passages sélectionnés**. Références inexistantes, citations altérées et chiffres absents des extraits sont refusés.
- Un second appel examine l'étayage de chaque affirmation et **tous** les passages sélectionnés, notamment les contradictions non citées par la première génération.
- Si les éléments sont insuffisants, SupMind le dit dans la langue de l'étudiant. Une sortie de fournisseur malformée ou des citations invalides produisent une erreur technique sûre ; elles ne deviennent pas un faux succès.

Ces contrôles réduisent les hallucinations et injections ; ils ne sont pas une preuve formelle d'absence d'erreur sémantique. Le vérificateur reste un modèle et peut partager les biais du générateur. La pertinence du corpus réel et les réponses doivent être relues avant une mise en service publique.

Seule la question utile et les extraits sélectionnés partent chez un fournisseur. Aucun UUID utilisateur, e-mail de profil, cookie, secret, historique d'un autre étudiant ou PDF entier n'est ajouté au prompt. Les coordonnées personnelles et champs explicitement sensibles saisis dans la question sont masqués par une protection heuristique ; ce n'est pas un anonymiseur universel de noms propres.

## Fournisseurs et gratuité

Ordre des fournisseurs **configurés et autorisés** : Groq → Cloudflare Workers AI → OpenRouter → Gemini facultatif. Les identifiants ont été consultés dans les documentations officielles ; la disponibilité effective pour les comptes du projet reste à tester manuellement.

| Fournisseur | Configuration par défaut | Activation |
|---|---|---|
| Groq | `openai/gpt-oss-20b` | Clé + `GROQ_FREE_TIER_CONFIRMED=true` |
| Cloudflare | `@cf/qwen/qwen3.8-27b` | Compte/token + `CLOUDFLARE_FREE_TIER_CONFIRMED=true` |
| OpenRouter | `openrouter/free` | Clé ; routeur gratuit ou modèle `:free` uniquement |
| Gemini | `gemini-3.1-flash-lite` | Désactivé par défaut ; `GEMINI_ENABLED=true` ET `GEMINI_FREE_TIER_CONFIRMED=true` |

Tous les IDs sont configurables par variables serveur, avec une liste de modèles vérifiés pour Groq/Cloudflare/Gemini et un contrôle strict `:free`/routeur gratuit pour OpenRouter. Un identifiant non autorisé ne déclenche pas une substitution payante. Une modification de catalogue se fait après vérification documentaire et adaptation explicite de cette liste.

Les drapeaux `*_FREE_TIER_CONFIRMED` répondent à la contrainte **ne jamais utiliser automatiquement un compte ou modèle payant**. La présence d'une clé ne prouve pas son régime de facturation. Avant de les activer, l'opérateur doit vérifier le plan gratuit, les plafonds et l'absence de dépassement facturé dans le dashboard correspondant. Le code ne peut pas vérifier à lui seul la facturation du compte. Cloudflare peut facturer des dépassements sur un plan payant ; le mode gratuit doit donc être confirmé. Aucun changement de plan ni rotation de comptes/clés n'est effectué.

OpenRouter envoie uniquement une route gratuite, un prix maximal entrée/sortie de zéro, aucun plugin et aucun fallback interne payant. Il n'active pas de recherche web, parsing de PDF, outil de code ou addon facturé.

Les quotas gratuits restent limités : une première question documentaire utilise **trois requêtes de génération** (classification, rédaction, vérification). Une répétition de la même question par le même compte/langue dans les 120 secondes du même processus utilise deux appels : seule la décision de périmètre est mise en cache, sans texte ni fait. Recherche et contrôle indépendant sont refaits. Les limites dépendent du compte et évoluent. Un quota épuisé mène à un fallback autorisé puis à une indisponibilité explicite, jamais à une réponse inventée.

### Délais et fallback

- Budget global par requête : 55 s par défaut ; route Next limitée à 60 s.
- Tentative fournisseur : 10 s maximum, une reprise au plus, huit tentatives au total pour une requête RAG.
- Reprise exponentielle bornée des erreurs transitoires ; `Retry-After` en secondes/date HTTP pris en compte.
- 429 ou délai de reprise long : mise en pause et passage au fournisseur suivant, sans marteler le quota.
- Cooldown temporaire par fournisseur dans le processus ; pas de rotation d'identifiants.
- Annulation transmise à `fetch`, au retrieval et au service E5. Une annulation navigateur et une échéance technique restent distinguées.
- Validation du schéma et des citations dans le fallback à chaque étape ; une correction bornée par étape sur les mêmes preuves. Un avis négatif valide du vérificateur est final.
- Traces structurées **en développement uniquement** : UUID serveur, étape/durée, fournisseur/modèle, statut, code contrôlé, reprises/cooldown, compteurs de passages/appels. Pas d'erreur brute, prompt, clé, identité ou question. Voir [l'enquête et les commandes 503](503-investigation.md).

Les cooldowns de fournisseurs sont locaux à une instance ; une coordination globale des quotas entre plusieurs instances relève d'une phase d'exploitation ultérieure. La limitation **par étudiant**, elle, dispose d'un mode distribué PostgreSQL.

## E5 hors de Next.js

Le service Node séparé utilise `frontend/scripts/embedding-server.ts` et un processus enfant `embedding-engine.ts`. Il réutilise `src/backend/ai/embeddings.ts` de Phase 3 :

- `Xenova/multilingual-e5-small` ; révision `761b726dd34fb83930e26aab4e9ac3899aa1fa78`.
- `q8`, mean pooling, normalisation L2, exactement 384 dimensions.
- Préfixe `query: ` ; les préfixes de passages du worker restent inchangés.
- Un modèle initialisé par processus, inférence sérialisée ; aucun modèle de remplacement.

Le client Next `query-embedding.ts` n'importe ni Transformers, ni ONNX, ni PDF.js. Le mode `local` utilise une URL HTTP loopback protégée en développement ; `remote` exige HTTPS en production. L'URL vient uniquement de la configuration serveur, sans identifiants/query/fragment et sans suivi de redirections. Le secret dédié doit compter au moins 32 caractères.

Endpoints serveur : `GET /health` et `POST /v1/embeddings/query`. Les deux exigent `Authorization: Bearer ...`. Les requêtes navigateur portant un `Origin` sont refusées ; aucune configuration CORS publique n'est ajoutée. Le POST valide strictement `{ input, spaceId }`, 8 Kio, 2 000 caractères et l'espace vectoriel fixé. Les sorties sont contrôlées pour dimensions, nombres finis et norme L2.

Ressources : 30 requêtes/minute pour le service, une inférence à la fois, 32 connexions maximum, durée d'inférence 15 s, warmup 180 s, limite V8 768 Mio et surveillance RSS à 1,5 Gio. Les secrets Supabase et fournisseurs ne sont pas transmis au processus d'inférence. Une limite mémoire native stricte nécessite également une limite de conteneur.

Le démarrage à cache vide télécharge les poids publics et peut prendre plusieurs minutes. En service dormant, la première question peut recevoir une indisponibilité et un délai de reprise. Prévoir cache writable persistant et réchauffement avant une démonstration. Aucun faux vecteur ni faux succès ne remplace un modèle indisponible. Une question dépassant les 512 tokens réels du modèle doit être raccourcie, même si elle respecte la limite de caractères HTTP.

## Authentification, SQL et conversations

`POST /api/chat` vérifie le JWT avec les helpers existants puis le rôle réel `student` ou `admin` dans `profiles`. Il refuse les userId/rôles transmis par le navigateur. L'Origin doit correspondre exactement à `APP_ORIGIN`. Taille JSON : 8 Kio ; question : 2 000 caractères ; UUID de requête/conversation obligatoires ; aucun cache de réponse sensible.

Le helper privilégié administrateur existant est **inchangé**. Le nouveau service de retrieval réauthentifie l'utilisateur et n'expose ni client SQL, ni callback générique : seulement une recherche dans le registre vérifié et `match_documents`. Les protections de générations actives, Storage et modèles de Phase 3 restent utilisées. Les documents publiés/indexés par les administrateurs sont destinés aux utilisateurs authentifiés ; il ne faut pas indexer dans ce corpus des documents personnels réservés à un étudiant.

La migration **004** ajoute uniquement `private.chat_user_limits`, `private.chat_request_receipts` et deux RPC. Les tables ont RLS activée et aucun accès direct API. Les RPC utilisent `auth.uid()` ; aucun userId n'est accepté comme paramètre. Elles assurent un verrou par utilisateur, dix demandes/minute, une demande active, un bail de 90 s et une déduplication de quinze minutes. Aucun texte de conversation n'est stocké. Les politiques applicatives existantes ne sont pas modifiées.

### SQL manuel pour la production

1. Les phases 1–3 et les documents déjà indexés restent en place. **Ne pas réexécuter l'indexation du PDF de 11 pages / 14 fragments pour cette phase.** Ce résultat est fourni par l'équipe, pas revérifié sur Supabase pendant l'intervention.
2. Relire puis appliquer manuellement `database/migrations/004_chat_request_limits.sql` dans Supabase SQL Editor avec le rôle postgres.
3. Exécuter entièrement `database/verify-chat.sql` : transaction en lecture seule, métadonnées et permissions uniquement. Vérifier les résultats `OK`, puis relire la ligne `A_VERIFIER` sur le corps de fonction.
4. En production : `CHAT_LIMIT_STORE=database`. Si la migration ou ses permissions manquent, l'API échoue sans basculer silencieusement vers une limite mémoire contournable entre instances.

En développement, `memory` est le défaut : le MVP local fonctionne sans exécuter 004 à distance. Ce mode perd ses compteurs au redémarrage et est interdit en production. Un plafond mémoire local supplémentaire peut resserrer la limite distribuée.

Les conversations restent en cache local **par UUID utilisateur**, sans migration d'historique PostgreSQL. Navigation, logout et thèmes sont conservés. Toute requête est annulée/infirmée après logout, changement de compte, suppression ou remplacement de conversation. Les retries emploient un nouvel UUID de requête sans dupliquer le message étudiant. Les anciennes réponses identifiables comme fictives sont remplacées par une invitation à reposer la question, tout en conservant les questions et conversations.

Le Markdown n'active pas le HTML brut ; les images sont désactivées, les liens dangereux/avec identifiants sont refusés et les liens externes ont `noopener noreferrer`. Les badges gardent le style existant et permettent de consulter titre, page et extrait. Les réponses arabes sont rendues en RTL.

## Configuration : noms uniquement

Les valeurs de `.env.local` ne sont ni modifiées ni affichées. `.env.example` contient les noms et valeurs non secrètes de référence.

| Groupe | Variables |
|---|---|
| Supabase existant | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` ou `SUPABASE_SERVICE_ROLE_KEY` |
| Auth existante | `APP_ORIGIN`, `AUTH_RECOVERY_SECRET` ; Brevo et OAuth inchangés |
| Groq | `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_FREE_TIER_CONFIRMED` |
| Cloudflare | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_MODEL`, `CLOUDFLARE_FREE_TIER_CONFIRMED` |
| OpenRouter | `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` |
| Gemini facultatif | `GEMINI_API_KEY`, `GEMINI_ENABLED`, `GEMINI_MODEL`, `GEMINI_FREE_TIER_CONFIRMED` |
| Service E5 | `EMBEDDING_MODE`, `EMBEDDING_SERVICE_URL`, `EMBEDDING_SERVICE_SECRET`, `EMBEDDING_PORT`, `EMBEDDING_HOST`, `INDEXING_MODEL_CACHE_DIR` |
| Limites/RAG | `CHAT_LIMIT_STORE`, `CHAT_RATE_LIMIT_PER_MINUTE`, `CHAT_TIME_BUDGET_MS`, `CHAT_MAX_ANSWER_CHARS`, `CHAT_MAX_OUTPUT_TOKENS`, `RAG_TOP_K`, `RAG_SIMILARITY_THRESHOLD`, `RAG_CONTEXT_TOKEN_BUDGET` |
| Installation CPU | `ONNXRUNTIME_NODE_INSTALL=skip` dans l'environnement du build, pour éviter les téléchargements CUDA facultatifs |
| Smoke réel opt-in | `RAG_REAL_SMOKE_ENABLED`, `RAG_SMOKE_COOKIE` ; jamais de préfixe `NEXT_PUBLIC_` |

Valeurs par défaut : top-k 6, seuil 0,75, réponse 2 600 caractères, sortie fournisseur 1 600 tokens. Contexte estimé à 1 800 tokens, ou 3 600 avec top-k 12 pour une liste/synthèse sur plusieurs passages (`RAG_MULTI_PASSAGE_TOP_K`, `RAG_MULTI_CONTEXT_TOKEN_BUDGET`). Une estimation de trois octets UTF-8 par token donne des bornes dures de 5 400 / 10 800 octets JSON, réparties entre les sources ; ce n'est pas un comptage exact du tokenizer fournisseur. Jusqu'à 12 affirmations sourcées sont admises. Les préfixes du modèle E5, son tokenizer et sa limite restent réels et inchangés.

Diagnostic CLI : `npm.cmd run ai:health` n'envoie aucune génération par défaut. `AI_HEALTH_REAL_INFERENCE=true` **et** `--real` autorisent explicitement une inférence courte ; `--provider=...` sélectionne un seul fournisseur déjà activé. `AI_REPRO_QUESTION` configure la reproduction opt-in `npm.cmd run ai:reproduce`. Voir [la procédure, les preuves et les limites](503-investigation.md).

## Démarrage local exact — PowerShell

Node 24+ et les dépendances de Phase 3 sont requis. Aucune nouvelle dépendance n'est installée pour Phase 4.

```powershell
Set-Location C:\Users\MO\SupNum_Assistant_IA\frontend
$env:APP_ORIGIN = "http://localhost:3000"
npm run dev:rag
```

Le script lit `.env.local` sans l'écrire. Il démarre E5 sur le loopback, génère au besoin un secret éphémère non affiché, attend son health check, puis démarre Next avec le même secret. Aucun fournisseur de génération n'est appelé au démarrage. `Ctrl+C` arrête les processus locaux. Si un port est occupé, le libérer ou choisir `EMBEDDING_PORT`/`APP_ORIGIN` avant le lancement.

Pour activer Groq/Cloudflare dans la session, **seulement après vérification de leur plan gratuit**, avant `npm run dev:rag` :

```powershell
$env:GROQ_FREE_TIER_CONFIRMED = "true"
$env:CLOUDFLARE_FREE_TIER_CONFIRMED = "true"
```

Les clés déjà configurées restent utilisées. Sans confirmation, ces fournisseurs sont ignorés ; OpenRouter peut être utilisé avec sa clé et sa route gratuite. Gemini reste désactivé par défaut. Aucun quota réel n'a été vérifié automatiquement.

Si le réseau utilise un proxy/une autorité locale et que Node ne charge pas le modèle :

```powershell
node --use-env-proxy --use-system-ca --env-file-if-exists=.env.local scripts/dev-rag.mjs
```

Utiliser une version récente de Node supportant ces options ; ne jamais désactiver TLS. Dans la sandbox Windows Codex, tsx peut être bloqué par `os.userInfo` ; les tests E5 réels ont nécessité une exécution locale autorisée hors sandbox.

Le worker d'indexation existant `npm run index:worker` reste indépendant. Il n'est pas nécessaire de le démarrer pour discuter avec les documents déjà prêts.

## Tester le vrai chatbot

Ouvrir `http://localhost:3000/auth/login`, se connecter avec un vrai profil étudiant ou admin, puis `/chatbot`. Ne pas utiliser une autre application de chat.

Tester : « Qui es-tu ? », mission et vision 2030 de SupNum, la vision en arabe, la mission en anglais, capitale de la France, demande de calculatrice Python, question sur le modèle, injection de prompt et dates d'examens. Les réponses sociales doivent présenter SupMind ; les faits institutionnels doivent afficher de vraies références cliquables. Une date non documentée ne doit pas être inventée. Le cas d'examens dépend du contenu réellement disponible.

Vérifier également mode clair/sombre, mobile, RTL, navigation, annulation, retry, suppression d'une conversation pendant une demande, logout et changement de compte dans le même navigateur. Une erreur de service ne doit pas devenir une bulle d'information factuelle. Les erreurs de quota peuvent demander d'attendre.

### Smoke RAG réel : opt-in distinct, non exécuté automatiquement

Ce test peut utiliser les quotas des fournisseurs et nécessite une vraie session. D'abord démarrer l'application, se connecter et copier **localement** le header Cookie d'une requête `/api/chat` depuis les outils navigateur. Ne pas le partager dans le chat ni l'enregistrer dans un fichier source.

Dans un autre terminal PowerShell :

```powershell
Set-Location C:\Users\MO\SupNum_Assistant_IA\frontend
$env:RAG_REAL_SMOKE_ENABLED = "true"
$cookieSaisi = Read-Host "Cookie de session locale (ne pas partager)" -AsSecureString
$env:RAG_SMOKE_COOKIE = [System.Net.NetworkCredential]::new("", $cookieSaisi).Password
npm run rag:smoke
Remove-Item Env:RAG_SMOKE_COOKIE
Remove-Item Env:RAG_REAL_SMOKE_ENABLED
```

Le script envoie les dix questions du sujet via l'API authentifiée, sans appel SQL direct. Il contrôle les types attendus et les citations ; une mission/vision refusée ou un service indisponible n'est pas annoncé comme réussite. Il affiche seulement statuts, langue, nombre de sources et pages, pas le cookie ni le texte des documents. Il ne réessaie pas automatiquement les quotas épuisés. La relecture humaine de la pertinence reste nécessaire.

## Validation et preuves locales

Commandes depuis `frontend/` :

```powershell
npm run typecheck
npm run lint
npm run build
node --test tests/*.test.mjs
npm run rag:embedding-smoke
git diff --check
```

Les tests préexistants sont conservés. Les nouveaux tests couvrent identité, social, périmètre, langue, absence de preuve, injections, citations, conflits, chiffres inventés, fallback, vrais signaux de timeout, auth, rate limits, comptes, annulation, retry, Markdown, HTTP E5 protégé et migration 004 sur **PostgreSQL/pgvector embarqué PGlite**. Un test traverse l'adaptateur frontend, l'API, le gateway HTTP, pgvector et les citations avec Auth/E5/fournisseurs simulés : c'est un test de contrat complet, **pas** une génération réelle.

Le smoke E5 HTTP exécuté utilise l'inférence ONNX réelle sur des textes synthétiques, sans Supabase ni fournisseur. Les requêtes FR/AR/EN ont toutes classé en premier le passage français attendu : scores respectifs **0,82790 / 0,75848 / 0,80783**, vecteurs 384, normes 1. Ce petit corpus ne garantit pas les performances sur tous les documents. Les limites sémantiques déjà documentées en Phase 3 restent pertinentes.

Validation initiale de Phase 4 : **177 tests réussis, 0 échec, 0 ignoré**, dont les 137 tests de fin de Phase 3 conservés. Ces tests sont préservés par le correctif 503 ; ses validations supplémentaires et les commandes de reproduction sont décrites dans [503-investigation.md](503-investigation.md).

Le build local de `/api/chat` a produit une trace de **113 fichiers, 2 045 600 octets**, sans ONNX/Transformers/PDF.js/PGlite, vérifiée via `.next/server/app/api/chat/route.js.nft.json`. Ce contrôle local ne prouve pas le déploiement Vercel.

Le lancement réel `dev:rag` a également été vérifié sans session : E5 prêt, Next prêt, POST `/api/chat` anonyme → **401**, GET `/chatbot` → **307 vers `/auth/login`**, health E5 sans secret → **401**. Les processus ont ensuite été arrêtés. Cela valide le démarrage et les protections HTTP, pas une conversation authentifiée avec génération réelle.

## Déploiement futur, sans déploiement effectué ici

Next.js et `/api/chat` peuvent utiliser Vercel, Supabase reste en place et le service E5 tourne séparément. En production : URL E5 HTTPS, secret serveur dédié identique des deux côtés, `EMBEDDING_MODE=remote`, `CHAT_LIMIT_STORE=database`, `APP_ORIGIN` HTTPS exacte, migration 004 appliquée manuellement. Le service E5 n'a besoin d'aucune clé de génération ni Supabase : lui fournir un environnement distinct sans ces clés. Le lanceur `dev:rag` les filtre avant de lancer le service ; le worker d'indexation conserve son propre environnement privilégié.

`frontend/Dockerfile.inference` prépare un conteneur Node 24, non-root, port 7860, cache `/var/cache/supmind`, avec ONNX CPU. Depuis `frontend/` :

```powershell
docker build -f Dockerfile.inference -t supmind-inference .
docker volume create supmind-inference-cache
docker run --name supmind-inference --init --memory=2g --cpus=2 --read-only --tmpfs /tmp:rw,nosuid,size=128m --env-file C:\secure\supmind-inference.env --mount source=supmind-inference-cache,target=/var/cache/supmind -p 7860:7860 supmind-inference
```

Le fichier d'environnement protégé, hors dépôt, contient uniquement le secret E5 et les réglages nécessaires. Ne jamais copier `.env.local` dans l'image. Le conteneur et son hébergement n'ont pas été construits/déployés pendant l'intervention. Sur Docker Spaces ou un autre service, vérifier l'éligibilité actuelle à une offre gratuite, le TLS, le sommeil, le cache et la RAM ; aucune offre payante n'est supposée disponible gratuitement. Une machine universitaire existante peut aussi héberger le même conteneur.

## Limites restantes et Phase 5

- Génération et fallback **réels** Groq/Cloudflare/OpenRouter/Gemini non testés : aucun quota consommé automatiquement.
- Migration 004 non appliquée sur Supabase ; permissions et compteurs distants à confirmer avec `verify-chat.sql`.
- Le PDF officiel déjà indexé n'a pas été rechargé/recréé ; qualité RAG réelle à vérifier via la session autorisée.
- Pas de déploiement Vercel/Spaces ni de test Docker Linux ; les preuves locales portent sur Windows/Node 26 et les tests existants.
- La conversation conserve son historique local mais chaque question RAG est autonome. Les références ambiguës à un ancien tour demandent une précision ; pas de migration complète de l'historique ni d'envoi automatique d'historique personnel aux fournisseurs.
- Les heuristiques de langue/injection et le juge LLM ont des limites. Calibration des seuils, évaluation des citations, corpus de questions hors périmètre et vérification des conflits restent nécessaires.
- Quotas gratuits et services dormants limitent la capacité ; les limites de fournisseurs et cooldowns globaux multi-instances pourront être coordonnés en Phase 5.
- Phase 5 : persistance PostgreSQL des conversations avec RLS et migration explicite du cache, évaluation métier humaine, monitoring sans données personnelles, rétention des reçus expirés, tests de charge et recette de déploiement.

## Inventaire exact de Phase 4

- API : `frontend/app/api/chat/route.ts`.
- Backend chat : `frontend/src/backend/chat/api.ts`, `config.ts`, `errors.ts`, `evidence.ts`, `input.ts`, `json.ts`, `language.ts`, `limits.ts`, `prompt.ts`, `rag.ts`, `replies.ts`, `retrieval.ts`, `scope.ts`, `types.ts`.
- IA : `frontend/src/backend/ai/query-embedding.ts`, `retrieval-core.ts`, `vector.ts`, `providers/config.ts`, `providers/generate.ts`, `providers/transport.ts` ; adaptation de `retrieve.ts` pour réutiliser le cœur de recherche.
- Inférence : `frontend/src/backend/inference/engine.ts`, `server.ts`.
- Chatbot : `frontend/components/chatbot/ChatbotClient.tsx`, `ChatInput.tsx`, `MessageBubble.tsx`, `MessageList.tsx`, `SourceBadge.tsx`, `chatStore.ts`, `types.ts`, nouveaux `chatApi.ts`, `markdown.ts` ; suppression du fichier de réponses fictives `mockChat.ts`.
- Scripts : `frontend/scripts/dev-rag.mjs`, `embedding-engine.ts`, `embedding-server.ts`, `embedding-http-smoke.mjs`, `rag-real-smoke.mjs`.
- Tests : `frontend/tests/chat-api.test.mjs`, `chat-inference.test.mjs`, `chat-integration.test.mjs`, `chat-providers.test.mjs`, `chat-rag.test.mjs`, `chat-retrieval.test.mjs`, `chat-smoke-optin.test.mjs`, `chat-sql.test.mjs`, `chat-ui.test.mjs`, `fixtures/chat.mjs` ; extension des régressions de `conversations.test.mjs` sans retirer les cas précédents.
- SQL : `database/migrations/004_chat_request_limits.sql`, `database/verify-chat.sql`.
- Configuration/docs : `frontend/.env.example`, `frontend/package.json`, `frontend/Dockerfile.inference`, `docs/rag-setup.md`, lien README.

Références : [quotas Groq](https://console.groq.com/docs/rate-limits), [modèles Groq](https://console.groq.com/docs/models), [Qwen Workers AI](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/), [tarification/free tier Cloudflare](https://developers.cloudflare.com/workers-ai/platform/pricing/), [OpenRouter gratuit](https://openrouter.ai/docs/guides/routing/routers/free-router), [plafonds de prix OpenRouter](https://openrouter.ai/docs/guides/routing/provider-selection), [Gemini 3.1 Flash-Lite](https://aistudio.google.com/docs/models/gemini-3.1-flash-lite).
