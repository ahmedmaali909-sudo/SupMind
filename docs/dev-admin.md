# Interface administrateur temporaire — développement uniquement

Cette interface permet de tester les API permanentes en attendant le frontend
officiel de l'équipe. Elle n'ajoute aucun lien dans la navigation officielle et
ne remplace aucune page `/admin`. Son badge visible est :
**DEV ADMIN — Interface temporaire**.

## Accès

1. Lire les prérequis et la migration additive de [admin-api.md](admin-api.md).
   Aucun SQL n'est exécuté automatiquement. Conserver le bucket `documents` privé,
   PDF uniquement, avec sa limite existante de **20 Mio** et ses politiques admin.
2. Configurer l'environnement local approprié sans écraser `.env.local` : URL et
   clé publique Supabase existantes, `APP_ORIGIN=http://localhost:3000`, et une clé
   privilégiée serveur (`SUPABASE_SECRET_KEY` ou l'alternative `SUPABASE_SERVICE_ROLE_KEY`).
   Conserver `AUTH_RECOVERY_SECRET`, Brevo et OAuth sans changement.
3. Depuis `frontend`, lancer `npm run dev`. Se connecter par les pages Auth
   existantes avec un vrai compte dont le profil possède déjà le rôle `admin`.
   Aucun compte n'est promu, codé en dur ou simulé par cette interface.
4. Ouvrir `http://localhost:3000/dev-admin`, puis `/dev-admin/documents` ou
   `/dev-admin/users`. Adapter `APP_ORIGIN` si le port local diffère.

Toutes les pages et leur layout vérifient côté serveur l'environnement et le
rôle réel. En production et pendant `NODE_ENV=test`, elles renvoient 404 avant
leur contrôle de page administrateur. Le proxy de session existant reste intact.

Les couleurs clair/sombre sont confinées à la racine de cette application.
Sa préférence utilise `supmind-dev-admin-theme` et ne modifie pas le thème du chatbot.

## Tests manuels autorisés

Utiliser de préférence un projet Supabase de test et des fichiers jetables
autorisés. L'interface manipule des données réelles : ses confirmations ne sont
pas des simulations. Aucun test automatisé ne modifie la production.

### Permissions

- Déconnecté : `/dev-admin` redirige vers la connexion ; chaque API renvoie JSON 401.
- Étudiant connecté : la page refuse l'accès via le helper existant ; les API
  renvoient JSON 403, même si un corps ou des métadonnées affirment `role=admin`.
- Administrateur réel : données visibles, rôle lu depuis `public.profiles`.
- Une mutation avec une origine étrangère doit être refusée. Ne pas désactiver
  les contrôles pour faire fonctionner un outil de test.
- Après déconnexion ou changement de compte, les écrans sont masqués, les
  transferts en cours sont arrêtés et le navigateur rejoint `/auth/login`.

### Tableau de bord et utilisateurs

1. Comparer les compteurs et les cinq documents récents aux données réelles.
2. Utiliser Actualiser et vérifier les messages de configuration si le schéma
   ou la clé serveur manque. Une erreur ne doit pas être présentée comme un succès.
3. Rechercher un nom, filtrer par rôle et parcourir les pages d'utilisateurs.
   Vérifier nom, avatar quand disponible et date de création. Aucun bouton de
   changement de rôle ou suppression de compte n'est prévu.
4. Vérifier l'affichage mobile/bureau et le thème clair/sombre après rechargement.

### Envoi PDF, reprise et validation

1. Glisser un PDF réel dans la zone d'envoi ou utiliser le sélecteur. Renseigner
   le titre et éventuellement une catégorie. Le nom et la taille sont affichés.
2. Envoyer le fichier. Dans l'onglet Réseau, constater que les octets PDF vont
   directement au domaine Storage Supabase avec TUS, et non aux Functions Next.js.
   Les appels `/api/admin` contiennent seulement de petits objets JSON.
3. La progression doit suivre les octets transmis. Après transfert, attendre la
   réponse réelle de vérification : le document doit être `PDF vérifié`, avec une
   taille réelle, tout en restant `En attente` pour son indexation.
4. Tester un PDF de plus de 6 Mio pour vérifier les blocs reprenables et la
   progression. Tester la limite exacte de 20 Mio et le refus au-delà ; ne pas
   augmenter les politiques ou plafonds distants pour contourner un refus.
5. Tester une fausse extension, une mauvaise signature, un mauvais MIME et une
   différence entre taille annoncée et taille stockée. Le fichier ne doit jamais
   obtenir un aperçu accepté ni être annoncé comme indexé.
6. Couper brièvement le réseau pour tester les reprises TUS ; annuler un envoi.
   Le transfert incomplet reste identifiable. Depuis sa ligne, utiliser Reprendre
   et sélectionner le fichier annoncé avant l'expiration d'une heure. Après un
   rechargement, les UUID/fingerprints scindent les reprises entre comptes.
7. Si Storage a reçu le fichier mais que la réponse de confirmation a été perdue,
   utiliser Vérifier sur sa ligne. Les confirmations déjà réussies sont idempotentes.
   Si l'envoi a atteint 100 % puis échoué avec `JSON_REQUIRED`, recharger
   l'interface corrigée et utiliser ce bouton sur le document existant : l'appel
   `complete` envoie maintenant `{}` en JSON, conserve son UUID et réutilise
   l'objet déjà stocké. Ne pas cliquer sur Envoyer le PDF pour cette reprise.
   Les règles d'expiration, de propriété et de validation du fichier restent actives.
8. Tester deux clics rapides, une session changée et une autorisation expirée :
   aucun succès fictif, aucune session d'un autre compte utilisée pour poursuivre l'envoi.

L'annulation tente aussi la terminaison TUS lorsqu'elle est prise en charge.
Une déconnexion ou une panne peut empêcher cette terminaison distante : le journal
permanent de nettoyage gère les objets tardifs après le délai de sécurité.

### Métadonnées, aperçu et suppression

1. Filtrer les documents par titre, catégorie exacte et statut, puis paginer.
2. Modifier titre/catégorie dans la fenêtre dédiée ; recharger pour vérifier la
   persistance PostgreSQL. Le fichier et le statut d'indexation ne changent pas.
3. Ouvrir un aperçu uniquement après validation. Le lien privé expire après
   60 secondes ; Recharger l'aperçu demande une nouvelle autorisation. Ne jamais
   copier le lien dans des logs ou une capture partagée. Selon les réglages du
   lecteur PDF du navigateur, utiliser aussi Ouvrir dans un onglet. L'iframe ne
   porte pas de sandbox supplémentaire, qui bloquerait le lecteur PDF de Chromium ;
   le lecteur natif fournit sa propre isolation. Voir la [documentation MDN](https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Structuring_content/General_embedding_technologies).
4. Confirmer la suppression d'un document jetable autorisé. Vérifier ensuite
   l'absence du fichier et de sa métadonnée. Les suppressions échouées restent
   réessayables ; ne pas annoncer la réussite tant que l'API renvoie une erreur.
5. Utiliser Nettoyer les envois expirés pour les tâches arrivées à échéance.
   Le délai de sécurité est de 25h après l'expiration applicative, puisque les
   ressources TUS peuvent survivre 24h. Ne pas antidater les données de production
   pour tester ce mécanisme ; les tests automatiques couvrent ce scénario en mémoire.
   Aucune tâche cron n'est configurée dans cette phase.

Le nettoyage ne parcourt pas et ne supprime pas les fichiers historiques inconnus
de son journal. Les chemins partagés avec d'autres documents sont protégés et
signalés pour revue manuelle.

## Validation locale sans données distantes

Depuis `frontend` :

```sh
npm run build
npm run typecheck
npm run lint
node --test tests/*.test.mjs
node tests/admin-http-smoke.mjs
git diff --check
```

Les tests automatisés conservent les 65 régressions existantes. Les nouvelles
fixtures simulent seulement les réponses SDK pour tester le code réel du backend,
les refus d'accès, les tailles/signatures, les échecs et la sécurité des URL.
Ce ne sont pas des données de démonstration de l'application.

Le smoke test démarre son propre serveur de production sur un port local libre,
sans cookies, bloque ses fetches externes, vérifie les trois 404 et les onze
refus JSON 401, puis arrête uniquement ce serveur. Il ne teste aucune session
administrateur réelle, livraison SMTP ou écriture Supabase.

## Retrait complet de l'interface temporaire

Les deux seuls répertoires applicatifs à supprimer sont :

```text
frontend/app/dev-admin/
frontend/components/dev-admin/
```

Relancer ensuite le build et les tests pour le prochain déploiement. Aucune
navigation officielle, import backend, politique SQL ou variable d'environnement
ne doit être modifié pour ce retrait. Les tests spécifiques de pages sont ignorés
si les deux répertoires ont été retirés ; les tests backend continuent de fonctionner.

Ne jamais supprimer avec cette interface :

- `frontend/app/api/admin/` et `frontend/src/backend/admin/` : API et services permanents ;
- `frontend/lib/storage/` : limites, contrôle PDF et adaptateur TUS réutilisable ;
- les helpers existants `frontend/lib/auth/` et `frontend/lib/supabase/` ;
- les tests permanents, la migration SQL, le journal de nettoyage et `docs/admin-api.md` ;
- la dépendance `tus-js-client`, utile au futur frontend officiel d'envoi.

L'équipe frontend officielle pourra utiliser les API, les contrats TypeScript
et l'adaptateur d'envoi permanents sans reprendre aucun composant temporaire.
La Phase 3 ajoute maintenant le traitement documentaire dans le backend permanent,
avec uniquement des contrôles temporaires dans le dev-admin ; aucune génération
Gemini/Groq ni réponse RAG de Phase 4 n'est ajoutée.

## Contrôles d'indexation Phase 3

Après application manuelle de la migration 003 et démarrage du worker Node,
**Indexer le document** utilise la fiche vérifiée existante sans nouvel upload.
Le statut réel est actualisé toutes les cinq secondes pendant le traitement.
La file affiche « En attente du worker » ; aucun pourcentage n'est simulé.
Les métriques réelles (pages, fragments, modèle, dimensions, durée) et erreurs sûres
s'affichent lorsqu'elles existent. **Réessayer l'indexation** relance un échec sur la
même fiche ; une ancienne génération valide reste disponible si elle a été conservée.
L'envoi, la reprise TUS, la vérification, l'aperçu, l'édition et la suppression restent présents.

Instructions complètes et résultats des tests : [document-indexing.md](document-indexing.md).
