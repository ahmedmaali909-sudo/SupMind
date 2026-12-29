# Phase 1 : confidentialité, base et Storage

Mise à jour phase 2 : limite Storage alignée sur 20 Mio. `verify.sql` vérifie
également les colonnes d'envoi et le journal de nettoyage de la migration additive
`002_admin_documents.sql` ; voir [admin-api.md](admin-api.md) avant son utilisation.

Cette phase ne déploie aucune migration et ne change aucun réglage distant.
Elle prépare la persistance PostgreSQL et les futurs traitements RAG. Le chatbot
utilise encore ses réponses de démonstration ; Gemini et le traitement PDF sont
hors périmètre. Aucun changement de conception des interfaces n'est nécessaire.

## Historique local et sessions

- La page serveur protège `/chatbot` avec `requireServerUser` et transmet son
  identité vérifiée. Le cache attend aussi une identité navigateur identique.
- Chaque cache utilise `supnum-conversations:v1:<UUID utilisateur>` et une
  enveloppe contenant ce même UUID. Aucune donnée de la clé historique
  `supnum-conversations` n'est lue ou migrée : son propriétaire est inconnu.
  Les anciennes conversations peuvent donc sembler absentes après cette mise à
  jour. Ne pas les attribuer automatiquement au compte actuellement connecté.
- À la déconnexion, au changement de compte et au démontage, la mémoire et les
  autorisations de réponse en attente sont effacées. Les caches par compte restent
  disponibles après reconnexion de leur propriétaire. Le stockage local est un
  confort d'affichage, pas une autorisation ni un coffre chiffré pour un poste partagé.
- Les identifiants sont des UUID v4. Un verrou synchrone autorise une seule
  soumission à la fois. Une réponse ne peut être ajoutée que dans la conversation
  existante de la requête toujours valide. La suppression, y compris depuis un
  autre onglet, invalide cette requête.
- Si la déconnexion réseau échoue, les réponses en attente restent invalidées.
  Réessayer la déconnexion ; un rechargement refait les contrôles de session.
- En phase 2, remplacer cet adaptateur local par une persistance serveur/RLS :
  dériver `user_id` de la session vérifiée, contrôler la propriété de chaque
  conversation et réserver les messages assistant au serveur. Ne pas envoyer
  automatiquement les caches locaux vers PostgreSQL comme des données de confiance.

## Variables d'environnement

Le modèle est [frontend/.env.example](../frontend/.env.example). Fournir les
valeurs dans l'environnement approprié sans écraser `.env.local` ni les afficher.

| Nom | Usage |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL du projet Supabase, utilisée par les clients existants |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Clé publique soumise à RLS ; jamais une clé privilégiée |
| `APP_ORIGIN` | Serveur : `http://localhost:3000` en local ; origine HTTPS exacte en production, sans chemin |
| `AUTH_RECOVERY_SECRET` | Serveur : secret existant d'au moins 32 octets ; conserver sa valeur pour la récupération OTP |
| `SUPABASE_SECRET_KEY` | Serveur : clé privilégiée recommandée pour les futures opérations autorisées |
| `SUPABASE_SERVICE_ROLE_KEY` | Serveur : alternative historique à la précédente ; configurer une seule des deux |
| `NEXT_PUBLIC_API_URL` | Configuration existante de l'API ; valeur locale d'exemple `http://localhost:3000/api` |

Le nouveau helper `withAdminSupabase` est marqué `server-only`. Il vérifie le
profil administrateur via `requireServerAdmin` **avant** de lire la clé et de
créer un client indépendant des cookies. Il ne prend aucun rôle ou identifiant
utilisateur fourni par le navigateur. Ne jamais retourner ce client au client
HTTP. Les requêtes étudiant ordinaires gardent le client serveur soumis à RLS.
La phase 2 devra définir une opération de recherche autorisée pour les étudiants,
sans leur donner accès au client privilégié général.

Les clés privilégiées contournent RLS : voir les [clés Supabase](https://supabase.com/docs/guides/getting-started/api-keys).
Elles ne sont pas nécessaires pour utiliser le chatbot de démonstration ou les
parcours Auth actuels ; elles seront nécessaires aux opérations privilégiées.
Les identifiants SMTP restent uniquement dans Supabase. Aucun secret Brevo n'est
nécessaire dans Next.js. Voir la [configuration Auth Brevo](auth-resend-setup.md).
Le callback OAuth existant et sa validation des chemins internes sont conservés.

## Vérification de la base déployée, en lecture seule

1. Ouvrir le projet Supabase voulu, puis **SQL Editor > New query**, avec le rôle
   `postgres`. Ne pas utiliser la clé publique navigateur pour cet inventaire.
2. Copier **l'intégralité** de [database/verify.sql](../database/verify.sql) et
   exécuter uniquement ce fichier. Il ouvre une transaction `READ ONLY`, produit
   un rapport unique et termine par `ROLLBACK`. Il ne crée ni table, ni fonction,
   ni politique. Les lectures métier ne retournent que des nombres agrégés.
3. Lire les colonnes `objet`, `statut`, `attendu`, `constate` :
   `ECART` indique une absence ou une incompatibilité ; `A_VERIFIER` impose de
   comparer les expressions aux SQL du dépôt ; `INFO` est un inventaire ou un
   comptage. Un `OK` structurel ne prouve pas la sécurité de l'ensemble du système.
4. Comparer les politiques supplémentaires : les politiques permissives se
   combinent par OR. Ne pas conclure qu'un nom de politique correct suffit.
   Les corps des fonctions doivent aussi être relus : les mentions détectées
   dans `match_documents` ne prouvent pas que ses gardes sont effectives.
5. Conserver seulement ce rapport sans données personnelles. Confirmer les
   dimensions 384, l'index HNSW cosinus, la signature et les permissions EXECUTE
   de `match_documents`, les triggers, les comptes étudiant/admin et le nombre
   d'utilisateurs Auth sans profil. Aucun identifiant individuel n'est affiché.

Le script tolère l'absence des tables attendues et du bucket. Il nécessite les
catalogues PostgreSQL et les privilèges du SQL Editor. Il n'appelle ni l'API
Gemini, ni une fonction de recherche, ni les services de livraison SMTP.
Il ne remplace pas les tests d'accès avec de vraies sessions étudiant/admin.

## Migration Storage préparée, non exécutée

Le fichier historique [database/storage.sql](../database/storage.sql) vise
exactement **`documents`**, mais ne crée pas ce bucket et ne configure ni sa
confidentialité ni ses limites. La migration ciblée est
[001_prepare_documents_storage.sql](../database/migrations/001_prepare_documents_storage.sql).

Après revue humaine du rapport, lors d'une opération de déploiement distincte :

1. Confirmer que Storage, les rôles Supabase et `private.is_admin()` existent et
   correspondent à `schema.sql`, `functions.sql` et `policies.sql`. S'ils manquent,
   traiter ces écarts séparément ; ne pas relancer les scripts historiques en bloc.
2. Relire la constante `max_pdf_size_bytes` : **20 Mio** (alignement phase 2). Pour une limite
   différente, modifier aussi l'attendu de `verify.sql`. Une limite existante
   plus petite est conservée. Les plafonds globaux du projet restent applicables.
3. Exécuter uniquement la migration ciblée dans SQL Editor. Elle est
   transactionnelle et réexécutable : bucket privé, MIME `application/pdf`,
   quatre politiques admin existantes rétablies, plus deux gardes restrictives
   contre un accès étudiant/anonyme permis par d'autres politiques. Aucun autre
   bucket, fichier stocké, table ou politique d'équipe n'est supprimé.
4. Relancer `verify.sql`, puis tester avec des comptes de test autorisés :
   anonyme/étudiant refusés ; admin autorisé pour lire, ajouter, remplacer et
   supprimer un PDF ; autre MIME et fichier dépassant la limite refusés.
   Les anciennes URL publiques ne doivent plus donner accès au bucket privé.

La limite MIME est un filtre Storage, pas une preuve du contenu réel du fichier.
La phase de téléversement devra valider le PDF côté serveur avant traitement.
Un compte `service_role` contourne les politiques : tout traitement utilisant
le nouveau helper doit donc avoir une autorisation explicite côté serveur.
Ne pas réexécuter ensuite `database/storage.sql` tel quel : ses `CREATE POLICY`
historiques ne sont pas idempotents et leurs noms existent déjà.

Référence : [création et restrictions des buckets Supabase](https://supabase.com/docs/guides/storage/buckets/creating-buckets).

## Vérifications locales et état attendu avant la phase 2

Depuis `frontend` :

```sh
npm run build
npm run typecheck
npm run lint
node --test tests/*.test.mjs
```

Les tests de conversation couvrent l'isolation, le rechargement, le cache
historique ignoré, les UUID, les doubles envois, les suppressions et les réponses
tardives après changement de compte/déconnexion. Les tests Auth permanents
restent présents. Les tests du helper privilégié isolent le SDK et ne font aucun
appel réseau. Aucun artefact temporaire de journalisation OTP n'a été trouvé.

Avant la persistance PostgreSQL et le RAG, confirmer les résultats déployés du
script, appliquer uniquement les corrections approuvées, configurer la clé
serveur requise et choisir un modèle d'embeddings réellement compatible avec
**384 dimensions**. Cette phase ne vérifie aucune base distante, ne teste pas
la livraison Brevo et ne revendique pas une chaîne RAG opérationnelle.
