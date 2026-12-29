# Vérification de l’administration SupMind

## Tests manuels autorisés

Utiliser de préférence un projet Supabase de test et des fichiers jetables
autorisés. L'interface manipule des données réelles : ses confirmations ne sont
pas des simulations. Aucun test automatisé ne modifie la production.

### Permissions

- Déconnecté : `/admin` redirige vers la connexion ; chaque API renvoie JSON 401.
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
   progression. Tester la limite configurée (20 Mio maximum) et le refus au-delà ; ne pas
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
   60 secondes ; Recharger l’aperçu renouvelle l’autorisation.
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

