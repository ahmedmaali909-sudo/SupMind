# Authentification : configuration Supabase et Brevo

Le code utilise Supabase Auth pour les sessions, les mots de passe, Google OAuth,
la génération et la validation des codes. Supabase envoie les e-mails par le SMTP
personnalisé de Brevo. Aucun SDK Brevo ni secret SMTP n'est nécessaire dans Next.js.
Le nom historique de ce fichier est conservé pour les liens existants. L'équipe
indique que la livraison Brevo fonctionne déjà : conserver ces réglages. Cette
phase ne les modifie pas et ne reteste aucun envoi externe ; les tests locaux ne
prouvent pas la livraison.

## 1. Brevo

1. Dans les paramètres Brevo des expéditeurs et domaines, conserver le domaine
   authentifié et l'expéditeur transactionnel existants. Pour une installation
   distincte, ajouter son domaine, appliquer les enregistrements DNS demandés
   par Brevo et attendre sa validation. Ne pas remplacer les DNS existants.
2. Ouvrir **SMTP & API > SMTP** et relever le serveur et le **SMTP login** affichés.
   Selon le compte, ce login peut différer de l'adresse utilisée pour se connecter
   à Brevo : toujours copier celui de la page SMTP.
3. Le mot de passe SMTP est une **clé SMTP Brevo**, pas une clé API Brevo. Pour
   une installation distincte uniquement, en créer une si nécessaire et la copier
   directement dans le champ mot de passe SMTP de Supabase. Ne pas la placer dans
   le code, Git, les logs, une variable `NEXT_PUBLIC_*` ou un fichier partagé.
4. Utiliser l'adresse expéditrice vérifiée et son nom existants. Les modèles OTP
   sont configurés dans Supabase, puisque Supabase génère et valide les codes.

Référence : [configuration SMTP officielle Brevo](https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP).

## 2. Supabase : SMTP

Dans le projet Supabase, ouvrir **Authentication > Notifications > Email > SMTP
Settings** (lien direct : `https://supabase.com/dashboard/project/<PROJECT_REF>/auth/smtp`).
Activer **Enable custom SMTP** et enregistrer :

| Champ | Valeur |
| --- | --- |
| Sender email | L'adresse du domaine vérifié choisie ci-dessus |
| Sender name | `SupNum AI` |
| Host | `smtp-relay.brevo.com` |
| Port | Conserver le port Brevo déjà fonctionnel ; généralement `587` avec STARTTLS |
| Username | Le **SMTP login** affiché dans Brevo |
| Password | La **clé SMTP Brevo** existante, saisie uniquement dans Supabase |
| Minimum interval per user | `60` secondes |

Supabase conserve les identifiants SMTP côté serveur. Ne pas ajouter de clé
Brevo ni de clé Supabase privilégiée au client Next.js. Dans **Authentication >
Rate Limits**, vérifier le quota horaire d'envoi et les limites de vérification
compatibles avec les quotas Brevo. Garder les protections actives : le délai de
60 secondes affiché par l'interface n'est pas une protection contre les abus.
Un HTTP 429 peut exiger une attente plus longue selon le quota atteint.
Voir [SMTP Supabase](https://supabase.com/docs/guides/auth/auth-smtp) et
[limites Auth](https://supabase.com/docs/guides/auth/rate-limits).

## 3. Supabase : inscription avec code

1. Dans **Authentication > Sign In / Providers > Email**, conserver le fournisseur
   Email actif et **Confirm email** activé. Activer les nouvelles inscriptions.
   Configurer le minimum du mot de passe à **8 caractères** ou plus selon la
   politique de l'équipe. Conserver Google actif avec ses paramètres existants.
2. Dans les réglages Email, définir **Email OTP expiration** à **600 secondes**.
   Utiliser une longueur OTP de **6 chiffres** si ce réglage est proposé. La
   longueur doit correspondre aux six chiffres acceptés par l'interface.
3. Dans **Authentication > Notifications > Email > Templates > Confirm sign up**,
   remplacer le lien de confirmation par un code. Sujet suggéré :
   `Votre code de vérification SupNum AI`. Corps HTML :

   ```html
   <h2>Vérification de votre adresse e-mail</h2>
   <p>Saisissez ce code dans SupNum AI :</p>
   <p style="font-size: 28px; letter-spacing: 6px"><strong>{{ .Token }}</strong></p>
   <p>Ce code expire dans 10 minutes. Ne le partagez pas.</p>
   <p>Si vous n'avez pas demandé cette inscription, ignorez ce message.</p>
   ```

   Ne pas inclure `{{ .ConfirmationURL }}` ou un lien construit à partir de
   `{{ .TokenHash }}` dans **Confirm sign up**. Le modèle **Reset password**
   utilise lui aussi un code, avec son propre parcours décrit ci-dessous.
4. Enregistrer chaque réglage. Le code appelle `signUp` avec un mot de passe,
   puis `verifyOtp({ email, token, type: "email" })`. Le renvoi utilise
   `resend({ type: "signup", email })`. Il ne remplace pas la connexion par mot
   de passe par `signInWithOtp`. Le modèle Magic link n'est pas utilisé ici.

Si Confirm email est désactivé, le client ferme la session renvoyée à
l'inscription et signale la mauvaise configuration. Une inscription déjà
existante peut recevoir une réponse neutre de Supabase sans nouvel envoi.
L'interface ne considère jamais cette réponse comme une validation de code.
Voir les [modèles Supabase](https://supabase.com/docs/guides/auth/auth-email-templates),
[`verifyOtp`](https://supabase.com/docs/reference/javascript/auth-verifyotp) et
[`resend`](https://supabase.com/docs/reference/javascript/auth-resend).

## 4. Récupération du mot de passe avec code

### Réglages manuels indispensables

1. Dans l'environnement serveur Next.js, définir `AUTH_RECOVERY_SECRET` avec
   une valeur aléatoire unique d'au moins **32 octets** (par exemple 64 caractères
   hexadécimaux générés par le gestionnaire de secrets de l'équipe). Utiliser
   la même valeur sur toutes les instances de l'application, puis redémarrer
   le déploiement. Cette clé signe les autorisations de récupération ; elle
   ne génère aucun OTP. Ne pas réutiliser une clé Supabase ou Brevo, ne pas
   ajouter de préfixe `NEXT_PUBLIC_` et ne pas afficher cette valeur dans des logs.
   Configurer aussi cette variable dans l'environnement local si nécessaire,
   sans remplacer les autres valeurs de `.env.local`. Le modèle `.env.example`
   contient uniquement une entrée vide. Sans cette configuration, l'application
   refuse la vérification avant de consommer le code.
2. Dans Supabase, conserver **Email OTP expiration = 600 secondes** et la
   longueur **6 chiffres**. Le réglage s'applique aussi à l'inscription.
3. Ouvrir **Authentication > Notifications > Email > Templates > Reset password**.
   Sujet suggéré : `Votre code de récupération SupNum AI`. Remplacer le corps
   par ce modèle, puis enregistrer :

   ```html
   <h2>Récupération de votre mot de passe</h2>
   <p>Saisissez ce code dans SupNum AI pour choisir un nouveau mot de passe :</p>
   <p style="font-size: 28px; letter-spacing: 6px"><strong>{{ .Token }}</strong></p>
   <p>Ce code expire dans 10 minutes. Ne le partagez pas.</p>
   <p>Si vous n'avez pas demandé cette récupération, ignorez ce message.</p>
   ```

   Retirer tous les liens `{{ .ConfirmationURL }}`, `{{ .RedirectTo }}` ou
   construits avec `{{ .TokenHash }}` de ce modèle. Ne pas modifier les modèles
   d'inscription ou les paramètres Google pendant cette opération. Supabase
   crée et vérifie les codes ; Next.js et Brevo ne les génèrent pas.

### Procédure complète

1. Ouvrir `/auth/forgot-password` et saisir l'adresse e-mail. Le client appelle
   `supabase.auth.resetPasswordForEmail(email)` sans URL de retour. L'interface
   affiche la même réponse neutre pour un compte présent, absent ou non
   récupérable : « Si un compte peut être récupéré avec cette adresse e-mail,
   vous recevrez un code à 6 chiffres. » Cette réponse ne prouve pas l'envoi.
2. Le formulaire de code s'affiche sur la même page. Saisir le code reçu. Le
   bouton **Renvoyer le code** se débloque après 60 secondes et rappelle
   `resetPasswordForEmail`, jamais `resend({ type: "signup" })`. Supabase
   applique aussi ses limites côté serveur, même après rechargement.
3. Une Server Action Next.js appelle
   `supabase.auth.verifyOtp({ email, token, type: "recovery" })`. Les codes
   incorrects ou expirés produisent un message commun ; les limites HTTP 429
   imposent une attente dans l'interface. Aucun état client ne suffit à
   autoriser le changement de mot de passe.
4. Après une vraie réponse de vérification et la validation des claims par
   Supabase, le serveur pose `supnum_recovery`, un reçu signé HMAC, HTTP-only,
   Secure en production, SameSite=Lax, limité à `/auth/update-password` et à
   **10 minutes**. Il lie l'autorisation à l'utilisateur, à son `session_id` et
   à la version `updated_at` de son compte. Il ne contient aucun OTP, mot de
   passe ou jeton Supabase. Le navigateur rejoint `/auth/update-password`.
5. La page vérifie le reçu et la session sur le serveur. La soumission refait
   ces contrôles, exige deux mots de passe identiques d'au moins 8 caractères,
   puis appelle `supabase.auth.updateUser({ password })`. La politique Supabase
   peut imposer des exigences supplémentaires. Un simple cookie `1`, un compte
   connecté sans récupération, un reçu expiré ou une autre session sont refusés.
6. Après confirmation du changement, le serveur efface le reçu et appelle
   `signOut()`. Le client termine aussi la déconnexion via le helper existant,
   puis recharge `/auth/login`. Si la déconnexion échoue, le formulaire affiche
   une action **Terminer la déconnexion**, sans soumettre de nouveau le mot de
   passe. Le changement de `updated_at` invalide aussi l'ancien reçu.

Les codes restent uniquement dans le champ de saisie le temps de la vérification.
Ils ne sont ni journalisés, ni stockés dans des cookies, localStorage ou
sessionStorage. Après rechargement pendant la saisie, reprendre depuis
`/auth/forgot-password`. Après vérification, un rechargement de la page du mot
de passe reste soumis au reçu et à la session valides. Les anciens liens de
récupération sont renvoyés vers la demande de code et ne créent plus de reçu.

Le formulaire garde son état de chargement et bloque les soumissions répétées
jusqu'à la navigation après une vérification réussie. Les signaux de redirection
Next.js sont propagés au framework, sans être affichés comme des erreurs.
`next.config.ts` désactive `logging.serverFunctions` : Next.js 16.5 journalise
sinon les arguments des Server Functions en développement, y compris les OTP
et mots de passe. Les journaux HTTP restent disponibles. Redémarrer le serveur
de développement après une modification de ce réglage. Ne pas journaliser les
arguments d'authentification dans des outils de diagnostic supplémentaires.

Références : [`resetPasswordForEmail`](https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail),
[`verifyOtp`](https://supabase.com/docs/reference/javascript/auth-verifyotp),
[`updateUser`](https://supabase.com/docs/reference/javascript/auth-updateuser).

## 5. Origines et Google OAuth

- Dans l'environnement de déploiement Next.js, définir `APP_ORIGIN` à l'origine
  HTTPS réelle, par exemple `https://assistant.example.com`, sans chemin,
  paramètres ou fragment. Cette variable reste côté serveur. La configuration
  locale existante n'est pas remplacée par cette modification.
- En développement local, utiliser `APP_ORIGIN=http://localhost:3000` (adapter
  le port si nécessaire). En production, fournir explicitement l'origine HTTPS
  du déploiement, par exemple `APP_ORIGIN=https://assistant.example.com`.
  Ne pas déduire cette origine des en-têtes de la requête ou d'une saisie client.
  Sans `APP_ORIGIN`, le callback refuse de fonctionner en production.
- Dans **Authentication > URL Configuration**, définir **Site URL** à cette
  origine. Ajouter le retour OAuth autorisé exact :
  `https://assistant.example.com/auth/callback?next=%2Fchatbot`.
  Pour le développement, ajouter son équivalent avec `http://localhost:3000`.
  Le retour `next=/auth/update-password` n'est plus utilisé : le retirer de la
  liste. Remplacer le domaine d'exemple avant d'enregistrer.
  Ne pas utiliser de wildcard en production ni de retour vers `/test-auth`.
- Conserver les identifiants Google uniquement dans Supabase. Dans Google Cloud,
  le retour OAuth reste `https://<PROJECT_REF>.supabase.co/auth/v1/callback`
  (ou le domaine Auth personnalisé déjà configuré), pas une route Next.js.
- Les variables publiques de l'application restent
  `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
  Ne jamais y placer une clé `service_role`, une clé secrète ou un mot de passe.

## 6. Parcours et validation après configuration

L'inscription affiche le formulaire de code en conservant uniquement l'e-mail
en mémoire ; les champs de mot de passe sont vidés. Après un rechargement, ouvrir
`/auth/verify-email` et ressaisir l'adresse et le code. Ce lien est aussi proposé
à la connexion si Supabase indique que l'e-mail n'est pas confirmé. Les codes
et mots de passe ne sont pas persistés dans le stockage navigateur. Un renvoi
impose un délai visuel de 60 secondes ; Supabase impose ses limites même après
rechargement. Une vérification réussie doit renvoyer une vraie session et un
utilisateur dont l'e-mail est confirmé avant de naviguer vers `/chatbot`.

Tests manuels à effectuer avec une adresse de test autorisée :

1. Inscrire un nouveau compte. Avant la vérification, `/chatbot` et toutes les
   pages `/admin` doivent rediriger vers la connexion. Vérifier la réception
   d'un code à six chiffres, sans lien de confirmation, et les journaux Brevo.
2. Tester un code incorrect, puis un code expiré après 600 secondes. Aucun ne
   doit connecter l'utilisateur. Demander un nouveau code après le délai,
   puis confirmer avec le dernier code reçu. Tester aussi un HTTP 429 réel
   dans un environnement de test sans supprimer les protections du projet.
3. Vérifier la connexion par mot de passe et Google. Un étudiant ne doit pas
   accéder à `/admin`, `/admin/users` ou `/admin/documents`. Le rôle doit venir
   de `public.profiles`, jamais des métadonnées modifiables du navigateur.
4. Tester la récupération complète : demande, réception d'un code et absence de
   lien dans l'e-mail, refus d'un code incorrect/expiré, renvoi après 60 secondes,
   vérification, changement du mot de passe, déconnexion et connexion avec le
   nouveau mot de passe. Répéter la demande avec une adresse absente : les
   messages doivent rester neutres. Vérifier aussi un HTTP 429 en environnement
   de test, sans supprimer les limites du projet.
5. Vérifier qu'un accès direct à `/auth/update-password` est refusé sans reçu,
   avec un cookie `supnum_recovery=1`, après les 10 minutes d'autorisation et
   après une nouvelle connexion avec une autre session. Une soumission depuis
   une page restée ouverte après expiration doit échouer côté serveur. Vérifier
   que les deux mots de passe doivent correspondre et respecter le minimum.
   Après le changement, l'ancien mot de passe et l'ancien reçu doivent être
   inutilisables ; si la déconnexion échoue, tester son bouton de reprise.
6. Tester le thème clair et sombre, y compris les réponses Markdown, puis
   recharger. Vérifier les largeurs mobile et bureau et la barre latérale.
7. Se déconnecter : retour immédiat vers `/auth/login`. Tester Retour, un
   rechargement, un autre onglet chatbot ouvert et un accès direct aux routes
   protégées. En production, `/test-auth` doit répondre 404.

Les JWT déjà copiés hors du navigateur peuvent rester valides jusqu'à leur
expiration selon le fonctionnement de Supabase ; la déconnexion supprime la
session locale et révoque les jetons de rafraîchissement via le helper existant.
Les protections serveur `getClaims`, les vérifications administrateur et les
politiques RLS restent en place. Aucune migration SQL n'est requise.

Depuis `frontend`, les contrôles locaux sont :

```sh
npm run build
npm run typecheck
npm run lint
node --test tests/*.test.mjs
```

Les tests automatisés des helpers isolent le SDK Supabase. Ils ne constituent
pas un test d'envoi SMTP, de réception OTP ou d'OAuth dans les services externes.
