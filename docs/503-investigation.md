# SupMind — correction des erreurs 503 de Phase 4

> Mise à jour du 28 décembre 2026 : voir [les corrections et essais réels des fournisseurs](provider-stabilization.md). Ce rapport historique décrit l'intervention antérieure ; ses délais, plafonds et résultats de configuration ne décrivent plus l'état courant.

## Preuves et limites de l'enquête

Intervention sur `ahmed`, sans réinitialisation du travail existant. Aucun appel réel de génération, aucune opération SQL distante, aucune réindexation et aucune modification de `.env.local`. Les tests de fournisseurs utilisent des réponses simulées ; les tests PostgreSQL existants utilisent PGlite local.

Les captures montrent des succès puis des 503, mais pas leur cause interne. Le journal de développement disponible ne contenait pas d'événement exploitable `supmind_provider_unavailable`. La durée de deux à trois secondes ne permet pas de conclure à un quota épuisé. Il n'est donc pas établi que les six erreurs observées avaient toutes la même origine.

Défauts **reproduits dans le code précédent**, avec des données synthétiques :

1. La validation métier des réponses intervenait **après** la boucle de fournisseurs. Un JSON syntaxiquement valide mais avec des citations, champs ou affirmations invalides provoquait un 503 sans correction ni fallback. Le vérificateur pouvait également confondre sortie malformée et avis négatif valide.
2. Le budget dit de 1 800 tokens était traité comme **1 800 octets UTF-8**, métadonnées comprises. Dans la reproduction à six passages longs, seul le premier était sélectionné (1 797 octets sérialisés). Une liste répartie sur plusieurs pages devenait difficile à produire correctement.
3. Le validateur limitait les réponses à cinq affirmations. Une sixième affirmation de synthèse ou un élément supplémentaire, même sourcé, échouait. Les numéros de présentation `1.`, `2.`, etc. étaient aussi interprétés comme des nombres factuels devant figurer dans les citations : reproduction `UNSUPPORTED_NUMBER` sur une liste correctement sourcée.
4. L'absence de traces par étape empêchait de distinguer ces rejets des erreurs réseau, d'E5, de pgvector ou de configuration.

Ces défauts sont corrigés et couverts par les régressions. Leur présence ne prouve pas lequel a déclenché la capture réelle. Les autres hypothèses restent à confirmer par une reproduction explicitement autorisée : quota, clé expirée, permission du modèle, fournisseur indisponible, cooldown, réponse tronquée, timeout, configuration de limites ou erreur de recherche.

## Comportement corrigé

- Classification, génération et vérification font valider leur résultat **dans** le mécanisme de fallback Groq → Cloudflare → OpenRouter gratuit → Gemini facultatif.
- Une sortie JSON/métier invalide permet **une correction au plus par étape**, avec les mêmes preuves et un code d'erreur contrôlé. Aucune ancienne réponse brute ni nouvelle source n'est introduite. Ensuite, passage au fournisseur suivant dans le budget global.
- Une erreur de format propre à une question ne suspend plus le fournisseur pour les questions suivantes. Un avis négatif **valide** du vérificateur reste final : on ne cherche pas un juge plus favorable.
- Les erreurs de langue sont des sorties invalides récupérables, plutôt qu'un faux manque d'information institutionnelle.
- 429 : pas de répétition immédiate, respect de `Retry-After`, cooldown d'au moins 30 s puis fallback. 400/401/402/403/404/405/422 : pas de répétition inutile, cooldown de 300 s. Réseau/5xx : une reprise avec attente de 250 ms, puis cooldown de 10 s au moins. Un `Retry-After` plus long prévaut, avec une borne de 3 600 s. Réactivation automatique à l'expiration ; succès effaçant le cooldown.
- Annulation propagée ; tentative fournisseur limitée à 10 s, **huit appels au maximum pour toute la requête**, échéance globale de 55 s par défaut. Les cooldowns restent locaux au processus, pas distribués entre instances.
- Contexte réparti entre les passages, doublons retirés, 6 candidats pour une question ordinaire et jusqu'à 12 pour listes/résumés/comparaisons. Détection générique FR/AR/EN, sans règle sur un document précis.
- Budget estimé de 1 800 tokens ordinaires / 3 600 pour plusieurs passages, converti en borne dure de 5 400 / 10 800 octets JSON. **Trois octets par token est une estimation**, pas une mesure du tokenizer fournisseur. Le nombre exact de tokens et leur coût restent à mesurer chez le fournisseur.
- Jusqu'à 12 affirmations, chacune étayée par 1–3 citations exactes de 20–700 caractères, avec contrôle des nombres factuels inchangé. Une numérotation consécutive de présentation est retirée avant validation ; une date ou un nombre arbitraire reste contrôlé. La présentation finale et les numéros de sources sont produits par le serveur.
- Tous les passages sélectionnés sont envoyés au contrôle indépendant, y compris les contradictions non citées. Une preuve absente ne devient jamais une réponse inventée.
- Réponses d'identité naturelles FR/AR/EN ; confidentialité de la configuration uniquement sur demande technique explicite. Marque SupMind dans la barre latérale et le titre de `/chatbot`, sans changement du design.
- Retry et isolation des comptes conservés. Le bouton respecte maintenant `Retry-After` jusqu'à 3 600 s ; nouvelle tentative avec nouvel UUID, sans seconde bulle utilisateur.

## Carte des erreurs et de tous les chemins 503

| Origine | HTTP / code API | Trace ou comportement |
|---|---|---|
| JWT absent/invalide ; profil absent ou rôle interdit | 401 `AUTH_REQUIRED` / 403 `ACCESS_DENIED` | Étape `authentication` ; aucun LLM |
| Origin incorrect, JSON/champs/UUID/taille invalides | 400/403/413/415 | Refus avant LLM |
| Double requête ou requête active | 409 `DUPLICATE_REQUEST` / `REQUEST_IN_PROGRESS` | Limitation indépendante du fournisseur |
| Plafond utilisateur atteint | 429 `RATE_LIMITED` | `Retry-After`, zéro LLM |
| Configuration numérique chat invalide | 503 `SERVICE_UNAVAILABLE` | `CHAT_CONFIGURATION_INVALID` |
| Configuration/mémoire/counter PostgreSQL des limites indisponibles | 503 `SERVICE_UNAVAILABLE` | `LIMIT_CONFIGURATION_INVALID`, `LIMIT_CAPACITY_EXCEEDED`, `LIMIT_STORE_UNAVAILABLE`, ou `STAGE_FAILED`/`UNEXPECTED_ERROR` pour exception inattendue |
| Aucun fournisseur autorisé | 503 `SERVICE_NOT_CONFIGURED` | `NO_ENABLED_PROVIDERS` |
| 429 des fournisseurs sans repli disponible | 503 `SERVICE_BUSY` | `PROVIDER_QUOTA_EXHAUSTED`, statuts réels et délai de reprise |
| Fournisseurs encore en cooldown | 503 `SERVICE_BUSY` | Événements `PROVIDER_COOLDOWN`, aucun appel aux fournisseurs suspendus |
| Clé/modèle refusé, réseau, 5xx, timeout fournisseur | 503 `SERVICE_UNAVAILABLE` après repli | Statut HTTP réel, `PROVIDER_HTTP_ERROR`, `PROVIDER_NETWORK_ERROR`, `PROVIDER_TIMEOUT` |
| JSON/enveloppe vide, trop gros ou invalide, sortie bloquée/tronquée | 503 `RESPONSE_INVALID` après correction/repli | `INVALID_AI_JSON`, `INVALID_AI_ENVELOPE`, `INVALID_AI_CONTENT`, `OUTPUT_BLOCKED`, `OUTPUT_TRUNCATED` ; HTTP amont 200 conservé |
| Mauvais schéma, citations, nombres, longueur ou langue | 503 `RESPONSE_INVALID` après correction/repli | `AI_SCHEMA_INVALID`, `CLAIM_*`, `CITATION_*`, `UNSUPPORTED_NUMBER`, `ANSWER_TOO_LONG`, `ANSWER_LANGUAGE_INVALID` |
| Vérification malformée/indisponible | 503 `RESPONSE_INVALID` ou indisponibilité fournisseur | Étape `verification`, `VERIFICATION_SCHEMA_INVALID` ou statut amont |
| E5 mal configuré, réseau, erreur HTTP, mauvais espace/vecteur | 503 `EMBEDDING_UNAVAILABLE` | Étape `embedding`, `EMBEDDING_CONFIGURATION`, `EMBEDDING_NETWORK_ERROR`, `EMBEDDING_HTTP_ERROR`, `EMBEDDING_INVALID_RESPONSE` |
| Clé serveur Supabase absente, recherche/registre incompatibles | 503 `RETRIEVAL_UNAVAILABLE` | `RETRIEVAL_CONFIGURATION`, `RETRIEVAL_FAILED`, `EMBEDDING_SPACE_MISMATCH` |
| Échéance globale dépassée | 503 `SERVICE_UNAVAILABLE` | `REQUEST_TIME_BUDGET` ; annulation navigateur distincte 499 |
| Exception non prévue (Auth/SDK/configuration/etc.) | 503 `SERVICE_UNAVAILABLE` | Étape échouée puis `UNEXPECTED_ERROR`, sans erreur brute |
| Hors périmètre, information insuffisante, avis négatif valide | 200, type approprié | Réponse sûre sans faux fait ni faux 503 |

Une erreur HTTP 400 du fournisseur peut notamment venir d'un paramètre ou d'une limite de contexte. Le corps brut n'est pas journalisé ; on ne prétend pas connaître ce motif précis à partir du seul statut. Consulter le dashboard privé du fournisseur si nécessaire, sans partager de données sensibles.

## Diagnostic sécurisé

En **développement seulement**, chaque requête a un UUID serveur, indépendant des UUID fournis par le navigateur. La réponse contient `X-SupMind-Request-ID` et le terminal Next affiche des objets JSON `event: supmind_pipeline` :

- `stage`, `outcome`, `durationMs` ;
- fournisseur/modèle, statut HTTP réel, code contrôlé, numéro de reprise/fallback et cooldown ;
- passages retrouvés/sélectionnés, appels LLM et résultat final.

Aucune question, réponse brute, contenu de document, identité d'étudiant, cookie, clé, URL ou prompt n'est journalisé. Les champs ne sont pas copiés depuis les erreurs : seules des listes blanches sont admises. Les modèles suspects sont masqués. La production n'active pas ces traces ni le header de corrélation de développement. Aucun endpoint public de diagnostic n'a été ajouté.

Pour lire un échec, retrouver le même UUID dans le header réseau et le terminal. Identifier le **dernier événement échoué**, les tentatives de fallback, puis l'événement final `request`. `llmCalls=0` avec `cooldown` diffère d'un échec de génération ; `embedding completed` puis `retrieval failed` situe la panne après E5 ; `invalid_output` montre un rejet de validation, pas un quota.

## Configuration observée, sans valeurs secrètes

`npm.cmd run ai:health` a réellement réussi en mode **CONFIGURATION_ONLY** pendant cette intervention, après relance autorisée hors sandbox Windows (`tsx` était bloqué dans `os.userInfo`).

| Fournisseur | Identifiant configuré | Credentials présents | Activé dans cette session | Inférence réelle |
|---|---|---|---|---|
| Groq | `openai/gpt-oss-20b` | Oui | Non : `GROQ_FREE_TIER_CONFIRMED` non confirmé | Non testée |
| Cloudflare | `@cf/qwen/qwen3.8-27b` | Oui | Non : `CLOUDFLARE_FREE_TIER_CONFIRMED` non confirmé | Non testée |
| OpenRouter | `openrouter/free` | Oui | Oui | Non testée |
| Gemini | `gemini-3.1-flash-lite` | Oui | Non : activation et gratuité non confirmées | Non testée |

Ce résultat porte sur l'environnement **du CLI**, pas celui d'un terminal `dev:rag` déjà lancé. Une autre session PowerShell peut fournir des drapeaux différents. Présence de clé ≠ validité, quota disponible ou modèle accessible. Ne pas activer les confirmations sans avoir vérifié le plan gratuit et l'absence de dépassement facturé.

Le CLI a retourné E5 `INCOMPLETE_OR_INVALID` / `NOT_TESTED`, car il ne reçoit pas le secret éphémère créé dans le processus `dev:rag`. Cela **ne prouve pas** que le service lancé par l'utilisateur est en panne. Si une URL et un secret E5 valides sont disponibles dans la même session, le CLI fait seulement un GET authentifié `/health`, sans inférence ni lecture de documents.

Noms nouveaux : `RAG_MULTI_PASSAGE_TOP_K`, `RAG_MULTI_CONTEXT_TOKEN_BUDGET`, `AI_HEALTH_REAL_INFERENCE`, `AI_REPRO_QUESTION`. Les noms existants de providers, de Supabase et d'E5 sont répertoriés dans `.env.example` et `rag-setup.md`. Tous les secrets restent exclusivement côté serveur ; aucun préfixe `NEXT_PUBLIC_` ajouté.

## Consommation avant/après

| Situation, hors erreurs | Avant | Après |
|---|---:|---:|
| Salutation, identité, remerciement local | 0 | 0 |
| Première question documentaire | 3 | 3 : classification + réponse + contrôle indépendant |
| Même question, même compte/langue, dans les 120 s du même processus | 3 | 2 : décision de périmètre réutilisée ; recherche, génération et contrôle refaits |
| Hors périmètre évident localement | 0 | 0 |
| Question sans passage pertinent, cache absent / présent | 1 | 1 / 0 |

Le cache borné à 2 000 entrées contient un hash lié au compte/langue/question, une catégorie et des indices de sous-chaîne, **aucun texte, fait, vecteur ou réponse**. Il ne réutilise pas les preuves et ne traverse pas les comptes. L'identité vient toujours du JWT serveur.

Taille UTF-8 mesurée des prompts français, hors données : classification **2 842 → 1 566** octets ; réponse **2 833 → 1 765** ; vérification **2 908 → 1 645**. Total **8 583 → 4 976**, soit environ **42 % de moins**. Ce sont des octets, pas des tokens facturés. Les enveloppes JSON et preuves s'ajoutent. Le contexte des questions complexes est volontairement plus grand ; on ne promet pas une baisse du coût total de chacune de ces questions.

Sortie de classification plafonnée à 300 tokens ; vérification adaptée au nombre d'affirmations (600–1 600) ; réponse 1 600 par défaut configurable. Correction et fallback peuvent augmenter le nombre d'appels jusqu'à la borne globale de huit, sans suppression des contrôles de grounding.

## Commandes exactes PowerShell

### Redémarrage et contrôle sans génération

Arrêter l'ancien `dev:rag` avec **Ctrl+C dans son propre terminal**, puis utiliser la même session afin de conserver les confirmations gratuites déjà autorisées :

```powershell
Set-Location C:\Users\MO\SupNum_Assistant_IA\frontend
$env:APP_ORIGIN = "http://localhost:3000"
npm.cmd run ai:health
npm.cmd run dev:rag
```

Le health check n'envoie aucune génération par défaut. Le lanceur attend E5 avant Next. Aucun besoin de redémarrer le worker d'indexation pour les documents déjà prêts.

Pour que le CLI puisse aussi vérifier le GET E5, **avant** de lancer `dev:rag`, créer un secret éphémère partagé dans la session, sans l'afficher ni écrire de fichier :

```powershell
$env:EMBEDDING_SERVICE_SECRET = [Convert]::ToHexString([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:EMBEDDING_MODE = "local"
$env:EMBEDDING_SERVICE_URL = "http://127.0.0.1:8788"
```

Avec E5 démarré, lancer `npm.cmd run ai:health` dans un terminal qui possède **ce même environnement**. Sinon son état reste non vérifiable. Ne pas utiliser un secret différent de celui du serveur déjà démarré.

Si le poste exige les paramètres proxy/CA système, utiliser le lanceur documenté, sans désactiver TLS :

```powershell
node --use-env-proxy --use-system-ca --env-file-if-exists=.env.local scripts/dev-rag.mjs
```

### Inférence de santé réelle — action facultative consommant du quota

Seulement après validation des comptes gratuits, dans une session de développement :

```powershell
$env:AI_HEALTH_REAL_INFERENCE = "true"
try {
  npm.cmd run ai:health -- --real --provider=openrouter
} finally {
  Remove-Item Env:AI_HEALTH_REAL_INFERENCE -ErrorAction SilentlyContinue
}
```

Remplacer `openrouter` par `groq`, `cloudflare` ou `gemini` pour tester individuellement un fournisseur **déjà autorisé**. Sans `--provider=...`, tous les fournisseurs activés reçoivent chacun un appel court, sans retry ni fallback. `--real` **et** `AI_HEALTH_REAL_INFERENCE=true` sont tous deux nécessaires. Le résultat `INFERENCE_SUCCEEDED` prouve uniquement cet appel, pas les quotas futurs ni tout le pipeline documentaire. Aucun de ces modes réels n'a été exécuté ici.

### Reproduire la question avec une vraie session

Dans le navigateur, se connecter sur `/auth/login`, ouvrir `/chatbot`, poser la question et examiner le header `X-SupMind-Request-ID`. Vérifier les titres/pages et l'exhaustivité des éléments dans le PDF. Le bouton de reprise conserve un seul message utilisateur. Ne pas recharger/réindexer les 14 chunks existants.

Le script suivant est une alternative contrôlée utilisant **l'API authentifiée normale**, sans SQL ni accès direct au corpus. Copier localement le header Cookie d'une requête de cette session ; ne jamais le publier ou l'enregistrer dans le dépôt.

```powershell
Set-Location C:\Users\MO\SupNum_Assistant_IA\frontend
$env:APP_ORIGIN = "http://localhost:3000"
$env:RAG_REAL_SMOKE_ENABLED = "true"
$cookieSaisi = Read-Host "Cookie de session locale, ne pas partager" -AsSecureString
$env:RAG_SMOKE_COOKIE = [System.Net.NetworkCredential]::new("", $cookieSaisi).Password
try {
  npm.cmd run ai:reproduce -- --repeat=1
} finally {
  Remove-Item Env:RAG_SMOKE_COOKIE -ErrorAction SilentlyContinue
  Remove-Item Env:RAG_REAL_SMOKE_ENABLED -ErrorAction SilentlyContinue
  Remove-Variable cookieSaisi -ErrorAction SilentlyContinue
}
```

Question par défaut : « Quels sont les cinq axes stratégiques de SupNum pour 2026-2030 ? ». `AI_REPRO_QUESTION` permet de choisir un autre texte, sans changement de code. Aucun axe ni réponse n'est codé en dur. `--repeat=6` borne explicitement une reproduction de plusieurs échecs ; le script s'arrête dès un succès, une erreur d'accès/concurrence/limitation ou un `Retry-After`. Il ne contourne pas les quotas. La sortie contient seulement statut, UUID de corrélation, type, grounding, nombre de sources et code contrôlé, sans réponse, question ni cookie.

Reprendre aussi mission/vision, FR/AR/EN, salutations, hors périmètre, injection, date absente, logout/changement de compte et suppression pendant une requête. Comparer les diagnostics de l'échec et de la reprise ; ne pas conclure au succès documentaire si l'API retourne seulement `insufficient_evidence`.

## Validation et fichiers

Commandes : `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run build`, `node --test tests/*.test.mjs`, `git diff --check`.

Résultats locaux : **211 tests réussis, 0 échec, 0 ignoré**, dont les 177 préexistants et 34 nouvelles régressions. Build réussi ; lint sans avertissement ; typecheck et contrôle des espaces réussis. Le diagnostic CLI de configuration a réussi sans aucune génération réelle. L'exécution réelle de la question sur les documents Supabase et le fallback réel entre comptes restent non testés pendant cette intervention. Les empreintes de `.env.local` et de l'index Git sont inchangées par rapport au début.

Les 177 tests existants restent inchangés. Les nouveaux tests `chat-resilience.test.mjs`, `chat-multipassage.test.mjs`, `chat-diagnostics.test.mjs` couvrent les séquences de six échecs/reprise, tous les replis, les citations et JSON invalides, le vérificateur, les budgets, plusieurs pages/langues, cache par compte, distinction E5/recherche, limites applicatives, confidentialité des diagnostics et opt-in. La question observée traverse le pipeline avec **corpus et juge synthétiques** ; cela ne valide pas les cinq axes du document réel.

Fichiers modifiés :

- Chat backend : `api.ts`, `config.ts`, `errors.ts`, `evidence.ts`, `limits.ts`, `prompt.ts`, `rag.ts`, `replies.ts`, `retrieval.ts`, `scope.ts` dans `frontend/src/backend/chat/`.
- Fournisseurs : `config.ts`, `generate.ts`, `transport.ts` dans `frontend/src/backend/ai/providers/` ; `frontend/src/backend/ai/query-embedding.ts`.
- Chatbot : `frontend/components/chatbot/chatApi.ts`, `Sidebar.tsx` ; `frontend/app/chatbot/page.tsx`.
- Configuration/documentation : `frontend/.env.example`, `frontend/package.json`, `README.md`, `docs/rag-setup.md`.

Fichiers créés : `frontend/src/backend/chat/diagnostics.ts`, `scope-cache.ts`, `frontend/src/backend/ai/providers/health.ts`, `frontend/scripts/ai-health.ts`, `reproduce-chat.mjs`, les trois tests ci-dessus et ce document.

Auth/OTP/Brevo, Google OAuth, admin officiel et temporaire, SQL/RLS/Storage, worker PDF, modèle/révision E5 et données distantes ne sont pas modifiés. Aucun nouveau package nécessaire. Le correctif ne demande **aucune migration SQL**.

## Documentation officielle consultée

Les IDs Groq retenus figurent dans le [catalogue Groq](https://console.groq.com/docs/models). Le mode JSON ne garantit pas à lui seul le schéma métier : voir [Structured Outputs Groq](https://console.groq.com/docs/structured-outputs), d'où la validation locale avant succès/fallback. Cloudflare documente [Qwen 3.8 27B et son endpoint compatible OpenAI](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/). OpenRouter documente le [routeur gratuit et le filtrage selon les fonctionnalités](https://openrouter.ai/docs/guides/routing/routers/free-router). L'identifiant facultatif [Gemini 3.1 Flash-Lite](https://aistudio.google.com/docs/models/gemini-3.1-flash-lite) figure aussi dans la documentation officielle. Ces références confirment des interfaces/catalogues publiés, pas l'accès effectif des comptes du projet.
