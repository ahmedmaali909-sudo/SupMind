# SupMind AI

<div align="center">

**Assistant universitaire intelligent pour la recherche d’informations dans les ressources de SupNum**

[![Next.js](https://img.shields.io/badge/Next.js-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-38B2AC?style=for-the-badge&logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![Supabase](https://img.shields.io/badge/Supabase-3FCF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com/)
[![Node.js](https://img.shields.io/badge/Node.js_24-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)

</div>

## Présentation

SupMind AI est un projet universitaire réalisé dans le cadre du **Projet Intégrateur S3**. Il propose une interface conversationnelle permettant aux étudiants d’interroger les informations institutionnelles disponibles dans les documents SupNum.

Le projet combine une application Next.js, l’authentification et les données Supabase, ainsi qu’une chaîne RAG (Retrieval-Augmented Generation). Les réponses du chatbot sont construites à partir de passages de documents indexés et accompagnées de références au document et à la page source.

### Objectifs

- Rendre les informations universitaires accessibles depuis une conversation simple.
- Répondre en s’appuyant sur les documents publiés plutôt que sur une connaissance générale isolée.
- Prendre en charge les questions en français, anglais et arabe.
- Fournir une interface d’administration pour les documents, les utilisateurs, les statistiques et les paramètres.
- Séparer les traitements de conversation, d’indexation, d’embedding et d’administration.
- Conserver des validations explicites des réponses, des citations et du périmètre des questions.

## Fonctionnalités principales

- **Chatbot universitaire** : classification du sujet, recherche contextuelle, génération de réponses sourcées et suivi de conversation.
- **Support multilingue** : interface disponible en français, anglais et arabe ; détection de la langue des questions et contrôle de la langue des réponses.
- **Sources vérifiables** : association des affirmations aux fragments retrouvés, avec titre du document et numéro de page.
- **Historique de conversation** : conservation et navigation dans les échanges.
- **Authentification** : inscription, connexion, vérification, récupération et mise à jour du mot de passe.
- **Administration** : tableau de bord, gestion des utilisateurs, gestion des documents, activités, notifications et paramètres.
- **Indexation PDF** : ajout d’un document, extraction du texte, découpage en fragments, génération d’embeddings et publication de l’index.
- **Robot 3D interactif** : landing page enrichie avec un robot Spline.
- **Diagnostic et contrôle** : API de santé, diagnostics RAG, tests hors ligne et validations opt-in.

## Architecture technique

```mermaid
flowchart LR
    U[Utilisateur] --> UI[Next.js App Router]
    UI --> AUTH[Authentification Supabase]
    UI --> CHAT[/POST /api/chat/]
    UI --> ADMIN[/API administration/]

    CHAT --> SCOPE[Validation du périmètre]
    SCOPE --> EMBQ[Embedding de la question]
    EMBQ --> E5[Service E5 384 dimensions]
    E5 --> RPC[RPC match_documents]
    RPC --> SUPA[(Supabase PostgreSQL)]
    SUPA --> CONTEXT[Fragments et scores]
    CONTEXT --> VERIFY[Construction et vérification des citations]
    VERIFY --> LLM[Fournisseur IA configuré]
    LLM --> UI

    ADMIN --> DOC[Gestion des documents]
    DOC --> QUEUE[File d’indexation]
    QUEUE --> WORKER[Worker d’indexation]
    WORKER --> PDF[Extraction PDF]
    PDF --> CHUNK[Nettoyage et découpage]
    CHUNK --> EMB[Embeddings Xenova E5]
    EMB --> SUPA
```

### Organisation du dépôt

| Couche | Répertoire | Rôle |
| --- | --- | --- |
| Pages et API | `src/app` | App Router, layouts, pages, routes `/api/chat`, `/api/admin` et authentification |
| Fonctionnalités | `src/features` | UI authentification, accueil, chatbot et administration |
| Logique serveur | `src/server` | Chat RAG, IA, embeddings, documents, indexation et administration |
| Utilitaires partagés | `src/lib` | Supabase, authentification, i18n, stockage et helpers |
| Styles | `src/styles` | Styles globaux |
| Base de données | `database` | Schémas, migrations, fonctions, politiques et vérifications SQL |
| Documents | `documents` | Sources PDF et fichiers de référence |
| Scripts | `scripts` | Worker, embeddings, diagnostics, tests locaux et validations |
| Ressources | `public` | Actifs publics, notamment les ressources 3D |
| Tests | `tests` | Tests Node, contrôles HTTP, SQL et intégration locale |
| Documentation | `docs` | Configuration RAG, indexation, authentification et préparation |

## Pipeline RAG et indexation PDF

1. Un administrateur publie un PDF depuis l’interface documentaire.
2. Le worker récupère une tâche depuis la file Supabase.
3. `unpdf` extrait le texte, les lignes, les pages et les informations RTL/Bidi.
4. Les pages sont nettoyées, découpées en fragments et contrôlées selon les limites du moteur.
5. Le modèle `Xenova/multilingual-e5-small` produit des vecteurs de **384 dimensions**.
6. Les fragments vectorisés sont enregistrés dans Supabase avec leur document, leur page et leur index.
7. Pour une question, le texte est vectorisé avec le même espace d’embedding.
8. La RPC `match_documents` recherche les passages les plus proches sous le seuil configuré.
9. Le moteur filtre, ordonne et répartit le contexte avant la génération.
10. Les affirmations sont vérifiées séparément contre les sources retenues avant l’affichage.

Le modèle d’embedding utilise le runtime `@huggingface/transformers`, un pooling moyen et une normalisation L2. Le registre Supabase vérifie que le modèle, la révision, le runtime et les dimensions correspondent à l’espace d’indexation.

Les PDF numérisés sans texte ne sont pas simulés comme indexés : le moteur peut retourner `OCR_REQUIRED`. Les secrets, le texte des documents privés et les embeddings ne sont pas exposés dans les journaux.

## Technologies

| Domaine | Technologies |
| --- | --- |
| Application | Next.js App Router, React, TypeScript |
| Interface | Tailwind CSS 4, Lucide React, Spline |
| Internationalisation | Français, anglais et arabe |
| Backend | Route Handlers Next.js, Server Components et logique serveur TypeScript |
| Données | Supabase PostgreSQL, pgvector, stockage Supabase |
| Authentification | Supabase Auth, récupération sécurisée, rôles Supabase |
| RAG | Recherche vectorielle, embeddings E5, ranking et validation des preuves |
| PDF | `unpdf`, extraction structurée, découpage par tokens |
| Traitement IA | Hugging Face Transformers, worker enfant isolé |
| Tests | Node.js `node:test`, PostgreSQL PGlite, fixtures et smoke tests |

## Prérequis

- Node.js **24 ou supérieur**
- npm
- Projet Supabase configuré
- Environnement serveur avec les variables décrites dans `.env.example`
- Service d’embeddings local ou distant

Sous Windows PowerShell, `npm.cmd` peut être utilisé si l’exécution de `npm.ps1` est bloquée par la stratégie locale.

## Installation

```powershell
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Ne renseignez pas de valeurs réelles dans le dépôt ou dans les exemples de documentation. `.env.local` doit rester ignoré par Git. Toutes les clés privilégiées, secrets de service, cookies de test et clés de fournisseur IA restent exclusivement côté serveur.

## Configuration

Le fichier [`.env.example`](.env.example) liste les noms des variables disponibles.

Principaux groupes de configuration :

- **Supabase** : URL publique, clé publique soumise à RLS et une seule clé serveur privilégiée.
- **Authentification** : origine exacte de l’application et secret de récupération.
- **Indexation** : activation du worker, limites de requête/téléchargement et cache du modèle.
- **Embeddings** : mode local ou distant, URL, secret, hôte et port.
- **Chat/RAG** : magasin de limites, quotas, budget, top-k, seuil de similarité et taille du contexte.
- **Fournisseurs IA** : clés et modèles de génération configurés explicitement.
- **Diagnostics** : activation opt-in des tests réels, séparée de l’exécution normale.

Pour le développement RAG complet :

```powershell
npm run dev:rag
```

Cette commande locale démarre le service d’embeddings et Next.js dans une même session. Ajustez les variables de l’environnement et consultez [docs/rag-setup.md](docs/rag-setup.md).

## Commandes

### Application

```powershell
npm run dev
npm run build
npm run start
npm run typecheck
npm run lint
```

### Embeddings

```powershell
npm run rag:embeddings
npm run rag:embedding-smoke
npm run rag:smoke
npm run ai:health
```

Les scripts réels sont opt-in et nécessitent les variables correspondantes. Le diagnostic de santé n’effectue pas d’inférence réelle par défaut.

### Indexation

```powershell
npm run index:worker
npm run index:retry
npm run index:smoke
npm run index:local
npm run index:retrieval
npm run index:retrieval-local
```

Le worker traite une tâche à la fois et nécessite `INDEXING_WORKER_ENABLED=true` ainsi que les paramètres Supabase serveur. Les commandes de récupération sont réservées aux opérateurs et doivent être utilisées avec prudence.

## Tests

```powershell
npm test
npm run typecheck
npm run lint
npm run build
```

La suite utilise principalement des fixtures locales et PGlite. Les tests externes réels, les tests du fournisseur d’inférence et les smoke tests RAG sont séparés et opt-in.

Avant une préparation de livraison, vérifier notamment :

- l’application Next.js construit sans erreur ;
- les migrations SQL nécessaires sont appliquées ;
- les politiques Supabase couvrent les rôles administrateur et étudiant ;
- les paramètres du worker et du service d’embeddings sont cohérents ;
- les PDF privés ne sont pas inclus dans les ressources publiques ;
- aucune clé ou aucun cookie n’est présent dans les journaux.

## Préparation au déploiement

Le dépôt fournit les éléments techniques nécessaires à une préparation, mais ne constitue pas l’indication d’un environnement déjà déployé :

1. Déployer Next.js avec Node.js 24.
2. Fournir les variables publiques Supabase et les variables serveur dans l’environnement de l’application.
3. Définir une origine HTTPS exacte dans `APP_ORIGIN`.
4. Appliquer les migrations SQL nécessaires à la file d’indexation, aux documents et aux limites de chat.
5. Démarrer le service d’embeddings séparément avec son environnement dédié.
6. Démarrer le worker d’indexation avec une clé serveur privilégiée et un cache persistant.
7. Utiliser `CHAT_LIMIT_STORE=database` en environnement multi-instance lorsque la migration correspondante est disponible.
8. Exécuter les contrôles locaux et les smoke tests opt-in avant toute activation réelle.

Les fichiers `Dockerfile.indexing` et `Dockerfile.inference` préparent respectivement le worker d’indexation et le service d’embeddings. Ils utilisent Node 24, une exécution CPU et un utilisateur non-root. Les secrets ne doivent pas être copiés dans les images Docker.

## Répartition des responsabilités

Les responsabilités ci-dessous sont attribuées aux membres de l’équipe :

| Membre | Responsabilité assignée |
| --- | --- |
| **Ahmed** | Architecture du projet, intégration IA et pipeline RAG |
| **Siham** | Interface du chatbot et historique des conversations |
| **Mariem** | Tableau de bord d’administration et interface des documents |
| **Yehdihe** | Interfaces d’authentification |
| **Fatima** | Landing page et robot 3D interactif |
| **Mohamed** | Authentification backend et intégration Supabase |
| **Khabouze** | Traitement PDF et indexation des documents |
| **Mohameden** | APIs d’analytics, notifications et paramètres |

## Documentation technique

- [Configuration RAG](docs/rag-setup.md)
- [Indexation des documents](docs/document-indexing.md)
- [API d’administration](docs/admin-api.md)
- [Préparation de la phase 1](docs/phase-1-preparation.md)
- [Récupération du worker d’indexation](docs/indexing-worker-recovery.md)
- [Configuration de l’authentification](docs/auth-resend-setup.md)
- [Diagnostic des erreurs 503](docs/503-investigation.md)
