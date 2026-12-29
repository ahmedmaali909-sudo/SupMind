# SupMind

SupMind est l’assistant universitaire destiné aux étudiants de SupNum. Le projet
utilise Next.js App Router, TypeScript, Tailwind CSS, Supabase et une architecture
RAG pour les réponses appuyées sur les documents disponibles.

## Structure

| Chemin | Responsabilité |
| --- | --- |
| `src/app` | Pages, layouts et Route Handlers App Router |
| `src/features/{auth,home,chatbot,admin}` | Interface, hooks, services et types propres aux fonctionnalités |
| `src/server/{admin,ai,chat,documents,inference}` | Logique backend et traitements serveur |
| `src/lib` | Utilitaires partagés, authentification, Supabase et stockage |
| `src/styles` | Styles globaux |
| `src/proxy.ts` | Proxy Next.js et mise à jour de session |
| `database` | Schémas, fonctions, politiques et migrations SQL |
| `documents` | Documents sources privés |
| `public` | Ressources publiques |
| `scripts` | Workers, diagnostics et outils de validation |
| `tests` | Tests hors ligne et fixtures |
| `docs` | Documentation technique |

## Développement

Prérequis : Node.js 24 ou supérieur et npm. Toutes les commandes s’exécutent à
la racine du dépôt. Sous PowerShell, utilisez `npm.cmd` si l’exécution de
`npm.ps1` est bloquée par la stratégie locale.

```powershell
npm ci
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm run dev
```

L’application est disponible à http://localhost:3000. Le fichier `.env.local`
est local et ignoré par Git ; conservez-y vos valeurs existantes.

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

Les tests utilisent des fixtures locales et n’appellent aucun fournisseur d’IA
externe. Les contrôles qui nécessitent de vrais fournisseurs sont opt-in.

## Guides

- Configuration RAG : [docs/rag-setup.md](docs/rag-setup.md)
- Indexation des documents : [docs/document-indexing.md](docs/document-indexing.md)
- API d’administration : [docs/admin-api.md](docs/admin-api.md)
- Investigation des erreurs 503 : [docs/503-investigation.md](docs/503-investigation.md)
