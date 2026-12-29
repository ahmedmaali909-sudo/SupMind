# Stabilisation des fournisseurs — essais du 28 décembre 2026

Intervention sur `ahmed`, sans commit, déploiement, écriture Supabase, SQL ou réindexation. Cette intervention a été explicitement autorisée à modifier les confirmations locales et à effectuer des tests réels gratuits bornés. Elle complète les rapports historiques `503-investigation.md` et `rag-setup.md`.

## Résultats réels

Les tests minimaux et JSON utilisent les mêmes endpoints, headers, modèles et transport que le RAG. Le test JSON est un corpus technique synthétique de cinq services : il ne prouve pas la pertinence du corpus SupNum.

| Fournisseur | Modèle existant conservé | Authentification | Inférence minimale | JSON représentatif | Rôle réellement testé dans le RAG | Résultat / latences observées |
|---|---|---|---|---|---|---|
| Groq | `openai/gpt-oss-20b` | Acceptée | HTTP 200, 913 ms | Réponse de cinq éléments avec JSON Schema strict : 200, 944 ms | Génération et vérification positives, dont les cinq axes | Fonctionnel dans ces essais ; 429 également observés, pas de garantie de quota |
| Cloudflare | `@cf/qwen/qwen3.8-27b` | Acceptée | 200, 1 726 ms | Réponse : 200, 4 158 ms ; vérification positive de cinq éléments : 200, 14 366 ms | Génération et refus documentaire ; vérification parfois tronquée ou en timeout | Le plafond de 10 s était insuffisant ; même 20 s ne garantit pas le succès sur le contexte réel |
| OpenRouter | `openrouter/free` | Acceptée ; compte déclaré Free par `/key` | 200, 4 708 ms | Réponse de cinq éléments : 200, 11 163 ms | Vérification positive Licence/Master, 10 984 ms | Fonctionnel dans ces essais ; un autre contrôle réel a expiré à 15 s |
| Gemini | `gemini-3.1-flash-lite` | Refusée dans cette session | 401 `UNAUTHENTICATED`, 760 ms | 401 `UNAUTHENTICATED`, 599 ms | Vérification refusée avant toute réponse exploitable | Blocage externe d'authentification non résolu |

La lecture Google du catalogue `/v1beta/models?pageSize=1` a également donné 401 `UNAUTHENTICATED`. Les quatre secrets sont présents, distincts, sans espaces ou caractères de contrôle parasites ; aucune variable de clé IA concurrente n'était définie dans le shell inspecté. Le header Google est bien `x-goog-api-key`. Le même échec survient sur le test minimal, le test structuré, le catalogue et le RAG : ce n'est pas un rejet du schéma de réponse du RAG. La cause privée précise (clé révoquée, restrictions, permissions du compte/projet, etc.) n'est pas exposée par ce code sûr et n'a pas été inventée.

Le 429 OpenRouter signalé auparavant n'a pas été reproduit dans ces sondes. Le catalogue consulté présentait 15 routes gratuites dont 11 compatibles JSON à cet instant ; cela ne garantit ni capacité ni quota. Un 429 Groq a bien été observé dans le RAG. Aucun solde, clé, cookie ou corps brut d'erreur n'a été publié.

Derniers résultats réels par question, après corrections pertinentes :

| Question | Résultat documentaire | Appels IA | Durée totale | Preuves |
|---|---|---:|---:|---|
| Cinq axes stratégiques | Réponse complète, cinq intitulés, français, vérification positive | 5 | 42,1 s | Plan stratégique, pages 3–4 ; génération et vérification Groq après 401 Gemini et timeouts OpenRouter/Cloudflare |
| Licence et Master | Réponse française, trois Licences et deux Masters, vérification positive | 3 | 29,1 s | Guide complet, page 17 ; génération Groq, vérification OpenRouter après 401 Gemini |
| `ما الذي تعرفه عن SupNum؟` | Synthèse arabe de quatre faits, citations et vérification positive | 4 | 37,7 s | Guide et plan, pages 1–2 ; génération et vérification Groq après timeout OpenRouter et vérification Cloudflare tronquée |
| Admission en anglais | `insufficient_evidence`, sans fait inventé | 1 | 8,5 s | Cloudflare ; inspection séparée sans génération : les douze passages retrouvés ne donnent pas une liste exploitable des critères d'admission |

La présence de mentions d'admission et d'un sommaire ne suffit pas à établir les règles. Ce constat ne signifie pas que ces règles sont absentes de tout le corpus. La couverture de recherche pour cette question anglaise reste à améliorer séparément. Les réponses réussies ont leurs citations réelles ; elles ne sont pas codées en dur.

Ces essais exercent le backend réel, E5 local et les lectures Supabase publiées via un CLI opérateur explicitement autorisé. Ils **ne constituent pas** un test HTTP authentifié du navigateur ou de `POST /api/chat`. Aucun contournement d'authentification n'a été ajouté à cette route.

## Corrections appliquées

- Groq : schémas stricts compatibles sur les modèles GPT-OSS autorisés pour `classify`, `answer`, `verify`. Les contrôles locaux restent obligatoires, ainsi que la vérification indépendante.
- Une réparation utile n'est plus empêchée par le nombre d'alternatives restantes ; au moins un appel reste réservé au vérificateur. Les erreurs techniques de vérification peuvent utiliser les autres fournisseurs dans le plafond global de six appels. Un avis négatif valide reste final.
- Délais serveur configurables : Groq 12 s, Cloudflare 20 s, OpenRouter 15 s, Gemini 12 s. Le temps global restant prévaut toujours ; défaut global 55 s. Vérification Cloudflare : 1 800 tokens de sortie pour éviter la troncature observée avec le raisonnement.
- OpenRouter : même route `openrouter/free`, repli interne autorisé, paramètres requis, plugins désactivés, prix maximal entrée/sortie/requête égal à zéro. Raisonnement réduit, car il consomme aussi le budget de sortie. Aucun service payant activé.
- Routage séquentiel tenant compte de l'usage, de la latence, des succès/erreurs, des capacités et des cooldowns. Le dernier générateur est légèrement dépriorisé pour la vérification afin de répartir les quotas. Aucun lancement simultané des quatre fournisseurs.
- 429 : `Retry-After` respecté, cooldown individuel ; 401/404 permanents et timeouts ne sont pas immédiatement répétés. Un mélange d'erreurs n'est plus présenté comme un quota global épuisé. Les cooldowns et observations restent propres au processus.
- Questions institutionnelles clairement reconnues sur les diplômes/admissions : pas d'appel de classification superflu. Salutations/identité/remerciements restent locaux. Synthèses générales limitées à quatre faits ; citations littérales partagées dédupliquées dans le registre de vérification, sans retirer les preuves ou les affirmations.
- Une erreur de lecture du registre Supabase n'est plus confondue avec `EMBEDDING_SPACE_MISMATCH`. Annulation propagée aux deux lectures. Le contrôle de révision, runtime, activation et dimensions reste strictement conservé ; aucun changement d'E5 ou du schéma.
- Diagnostics sur liste blanche, sans prompts, réponses brutes, clés ou erreurs brutes. Les CLI de validation affichent uniquement leurs questions techniques, réponses documentaires et métadonnées expurgées.

Objectif habituel : zéro appel social, deux appels documentaires pour une intention claire, trois si classification nécessaire. Ce n'est pas une garantie en présence de pannes : les essais réels ci-dessus ont utilisé de un à cinq appels, toujours au maximum six.

## Configuration et démarrage PowerShell

Les cinq valeurs expressément autorisées sont enregistrées dans `frontend/.env.local` : `APP_ORIGIN=http://localhost:3000`, `GROQ_FREE_TIER_CONFIRMED=true`, `CLOUDFLARE_FREE_TIER_CONFIRMED=true`, `GEMINI_ENABLED=true`, `GEMINI_FREE_TIER_CONFIRMED=true`. Les clés et secrets Supabase/Auth existants sont préservés ; `.env.local` reste ignoré par Git.

Les CLI IA et `dev:rag` chargent les variables IA du fichier du projet par-dessus d'éventuelles valeurs PowerShell anciennes. Ils ne remplacent pas les réglages Supabase/Auth du shell. Un processus Next déjà lancé doit être arrêté par son propriétaire puis redémarré ; aucune commande de purge globale n'est nécessaire.

```powershell
Set-Location C:\Users\MO\SupNum_Assistant_IA\frontend
npm.cmd run dev:rag
```

Ouvrir `http://localhost:3000/chatbot`, se connecter normalement et poser les quatre questions du tableau. Le démarrage n'appelle aucun fournisseur de génération. Les variantes facultatives de délai sont documentées dans `.env.example` : `GROQ_TIMEOUT_MS`, `CLOUDFLARE_TIMEOUT_MS`, `OPENROUTER_TIMEOUT_MS`, `GEMINI_TIMEOUT_MS`.

Diagnostic de configuration sans appel de génération :

```powershell
npm.cmd run ai:health
```

Un test réel consomme du quota gratuit et exige une autorisation explicite à chaque session de diagnostic, distincte du démarrage normal :

```powershell
$env:AI_HEALTH_REAL_INFERENCE = 'true'
npm.cmd run ai:health -- --real --structured --provider=groq --task=answer
# Facultatif, lectures opérateur seules ; ne teste pas l'authentification HTTP :
$env:RAG_REAL_SMOKE_ENABLED = 'true'
$env:INDEXING_RETRIEVAL_ENABLED = 'true'
npm.cmd run rag:validate-providers -- --question=1
# Même recherche, zéro appel de génération :
npm.cmd run rag:validate-providers -- --question=4 --inspect-retrieval
Remove-Item Env:AI_HEALTH_REAL_INFERENCE, Env:RAG_REAL_SMOKE_ENABLED, Env:INDEXING_RETRIEVAL_ENABLED -ErrorAction SilentlyContinue
```

Le CLI RAG est réservé au développement, lit les seuls documents publiés, plafonne les appels et arrête son propre moteur enfant. Dans l'environnement de diagnostic derrière proxy, les essais ont utilisé `node --use-env-proxy --use-system-ca --env-file-if-exists=.env.local --conditions=react-server --import=tsx scripts/rag-provider-validation.ts --question=1`. Ces options réseau ne sont pas nécessaires sur une connexion directe et ne changent pas le démarrage normal demandé.

## Intervention Google nécessaire

1. Dans Google AI Studio, sélectionner le projet gratuit propriétaire de la clé actuelle, vérifier son état et ses restrictions. Vérifier que l'API Generative Language et les autorisations du compte de service éventuellement associé sont utilisables. Ne pas activer de facturation.
2. Vérifier que la restriction d'API autorise Generative Language et que les restrictions d'application autorisent un appel serveur depuis cette machine ; une restriction de référent navigateur ne correspond pas à ce backend. Conserver les restrictions applicables au déploiement.
3. Si la clé est bloquée/révoquée ou inutilisable, créer une clé valide dans ce même projet gratuit selon la procédure AI Studio. Remplacer seulement `GEMINI_API_KEY` localement, sans la copier dans un chat, Git ou une commande affichée. La clé actuelle n'a pas été remplacée pendant cette intervention.
4. Attendre son activation si nécessaire, redémarrer `dev:rag`, puis exécuter une fois le test minimal Gemini et une fois `--structured --provider=gemini --task=verify`, avec l'opt-in explicite ci-dessus. Un HTTP 200 ancien ne valide pas les permissions actuelles.

Sans accès au dashboard privé Google, le projet ne peut ni réparer ni confirmer la cause exacte de ce 401. Gemini reste activé conformément à la demande, mais soumis à son cooldown après refus.

## Fichiers de cette intervention

- Configuration : `frontend/.env.local` (ignoré), `frontend/.env.example`, `frontend/package.json`.
- CLI : `frontend/scripts/{dev-rag.mjs,ai-health.ts,local-ai-env.mjs,ai-account-diagnostics.ts,rag-provider-validation.ts}`.
- Fournisseurs : `frontend/src/backend/ai/providers/{config.ts,generate.ts,transport.ts,health.ts,schemas.ts,routing.ts}`.
- Recherche : `frontend/src/backend/ai/retrieval-core.ts`, `frontend/src/backend/chat/retrieval.ts`.
- RAG : `frontend/src/backend/chat/{rag.ts,prompt.ts,scope.ts,diagnostics.ts}`.
- Régressions : `frontend/tests/{provider-runtime,chat-retrieval,chat-answer-language,chat-evidence-validation,chat-providers,chat-resilience,chat-rag-reliability}.test.mjs`.
- Documentation : ce fichier, liens d'actualisation dans `503-investigation.md` et `rag-setup.md`. Les autres modifications de l'arbre de travail appartiennent aux interventions précédentes et sont préservées.

Validation finale : `npm.cmd run typecheck` réussi, **112 tests ciblés réussis, zéro échec/ignoré**, `git diff --check` réussi. Fournisseurs simulés pour ces régressions ; vérification des secrets sur les 29 fichiers concernés sans copie détectée. Aucun build complet ni suite complète demandé/exécuté pour cette intervention. Les tests réels sont exclusivement ceux distingués plus haut. Aucune sécurité documentaire n'a été désactivée.

Commande exacte des régressions ciblées, depuis `frontend` :

```powershell
node --test tests/provider-runtime.test.mjs tests/chat-providers.test.mjs tests/chat-resilience.test.mjs tests/chat-rag-reliability.test.mjs tests/chat-answer-language.test.mjs tests/chat-evidence-validation.test.mjs tests/chat-rag-context-fallback.test.mjs tests/chat-diagnostics.test.mjs tests/chat-rag.test.mjs tests/chat-multipassage.test.mjs tests/chat-retrieval.test.mjs
```

## Références officielles consultées

- [Groq : Structured Outputs et modèles compatibles](https://console.groq.com/docs/structured-outputs).
- [Cloudflare : Qwen3.8-27B](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/).
- [OpenRouter : routage et limites de prix](https://openrouter.ai/docs/guides/routing/provider-selection), [tokens de raisonnement](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens), [limites de compte](https://openrouter.ai/docs/api/reference/limits).
- [Google AI Studio : clés API](https://aistudio.google.com/docs/api-key), [erreurs API](https://aistudio.google.com/docs/api-errors).
