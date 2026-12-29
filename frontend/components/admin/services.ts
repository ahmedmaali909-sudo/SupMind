// ============================================================================
// services.ts : TOUT l'accès aux données de l'administration passe par ici.
//
// Aujourd'hui : données simulées, gardées en mémoire dans le navigateur
// (elles reviennent à zéro si on recharge la page avec F5).
// Plus tard : on remplacera l'intérieur de chaque fonction par un appel à Supabase.
// Les pages n'auront pas besoin de changer, car elles appellent seulement ces fonctions.
//
// Les types reprennent les noms des tables de l'équipe : documents, profiles, messages.
// ============================================================================

import { estUnPdf, formaterNombre, messagePasPdf } from "./format";

// ---------------------------------------------------------------------------
// 1. Types (mêmes noms de colonnes que les tables Supabase)
// ---------------------------------------------------------------------------

// Statut d'indexation d'un document (colonne documents.status).
export type StatutDocument = "pending" | "processing" | "ready" | "failed";

// Une ligne de la table documents.
export type DocumentRow = {
  id: string;
  title: string;
  file_name: string;
  file_path: string; // Chemin du fichier dans le stockage (Supabase Storage plus tard)
  category: string;
  status: StatutDocument;
  created_at: string; // Date et heure, ex : "2026-12-26T14:30:00"
};

// Rôle d'un utilisateur (colonne profiles.role).
export type RoleProfil = "student" | "admin";

// Une ligne de la table profiles.
// Remarque : l'email n'est pas dans profiles ; avec Supabase il viendra de auth.users
// (par exemple grâce à une vue). On l'ajoute ici pour l'affichage.
export type ProfileRow = {
  id: string;
  full_name: string;
  role: RoleProfil;
  email: string;
};

// Une ligne de la table messages (une question ou une réponse du chatbot).
export type MessageRow = {
  id: string;
  role: "user" | "assistant";
  created_at: string;
};

// Une notification affichée sous la cloche.
export type NotificationAdmin = {
  id: string;
  texte: string;
  created_at: string;
  lue: boolean;
};

// Un chiffre clé du tableau de bord.
export type Indicateur = {
  valeur: string; // Ex : "12" ou "1,2K"
  tendance: string; // Ex : "+18%" ou "+1 ce mois"
  hausse: boolean; // true = flèche verte vers le haut
};

export type Statistiques = {
  documents: Indicateur;
  questions: Indicateur;
  precision: Indicateur;
  etudiants: Indicateur;
};

// Un point du graphique : nombre de questions posées un jour donné.
export type PointActivite = {
  date: string; // "AAAA-MM-JJ"
  questions: number;
};

// Catégories proposées dans le formulaire d'ajout et dans le filtre.
export const CATEGORIES = ["Administratif", "Cours", "Calendrier", "Stages"];

// ---------------------------------------------------------------------------
// 2. Réglages de la simulation
// ---------------------------------------------------------------------------

// Mettre à true pour tester l'affichage des erreurs (lecture des données impossible).
const SIMULER_ERREUR = false;

// Délai d'attente simulé, comme un vrai serveur (en millisecondes).
const DELAI_MS = 400;

function attendre(ms: number = DELAI_MS): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function verifierConnexion(): void {
  if (SIMULER_ERREUR) {
    throw new Error("Impossible de charger les données. Vérifiez la connexion puis réessayez.");
  }
}

// ---------------------------------------------------------------------------
// 3. Petits outils de dates et d'identifiants
// ---------------------------------------------------------------------------

function deuxChiffres(nombre: number): string {
  return String(nombre).padStart(2, "0");
}

// Date -> "AAAA-MM-JJ" (heure locale)
function dateIso(date: Date): string {
  return `${date.getFullYear()}-${deuxChiffres(date.getMonth() + 1)}-${deuxChiffres(date.getDate())}`;
}

// Maintenant -> "AAAA-MM-JJTHH:MM:SS" (heure locale)
function maintenantIso(): string {
  const d = new Date();
  return `${dateIso(d)}T${deuxChiffres(d.getHours())}:${deuxChiffres(d.getMinutes())}:${deuxChiffres(d.getSeconds())}`;
}

// Liste des n derniers jours, du plus ancien à aujourd'hui.
function joursPrecedents(n: number): string[] {
  const aujourdHui = new Date();
  const jours: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    jours.push(dateIso(new Date(aujourdHui.getFullYear(), aujourdHui.getMonth(), aujourdHui.getDate() - i)));
  }
  return jours;
}

// Identifiant simple et unique (Supabase donnera de vrais UUID).
let compteurId = 1000;
function nouvelId(prefixe: string): string {
  compteurId += 1;
  return `${prefixe}-${compteurId}`;
}

// ---------------------------------------------------------------------------
// 4. Données simulées (la « base de données » en mémoire)
// ---------------------------------------------------------------------------

let documents: DocumentRow[] = [
  { id: "doc-12", title: "Règlement intérieur", file_name: "Règlement_intérieur.pdf", file_path: "documents/Règlement_intérieur.pdf", category: "Administratif", status: "ready", created_at: "2026-12-26T14:30:00" },
  { id: "doc-11", title: "Syllabus L2 Informatique", file_name: "Syllabus_L2_Info.pdf", file_path: "documents/Syllabus_L2_Info.pdf", category: "Cours", status: "ready", created_at: "2026-12-24T10:15:00" },
  { id: "doc-10", title: "Calendrier universitaire 2026", file_name: "Calendrier_2026.pdf", file_path: "documents/Calendrier_2026.pdf", category: "Calendrier", status: "ready", created_at: "2026-12-20T09:20:00" },
  { id: "doc-9", title: "Guide des stages", file_name: "Guide_des_stages.pdf", file_path: "documents/Guide_des_stages.pdf", category: "Stages", status: "pending", created_at: "2026-12-18T16:05:00" },
  { id: "doc-8", title: "Règlement des examens", file_name: "Reglement_examens.pdf", file_path: "documents/Reglement_examens.pdf", category: "Administratif", status: "ready", created_at: "2026-11-28T11:00:00" },
  { id: "doc-7", title: "Emploi du temps S3", file_name: "Emploi_du_temps_S3.pdf", file_path: "documents/Emploi_du_temps_S3.pdf", category: "Calendrier", status: "ready", created_at: "2026-11-20T08:45:00" },
  { id: "doc-6", title: "Cours Réseaux L2", file_name: "Cours_Reseaux_L2.pdf", file_path: "documents/Cours_Reseaux_L2.pdf", category: "Cours", status: "failed", created_at: "2026-11-14T13:10:00" },
  { id: "doc-5", title: "Cours Bases de données", file_name: "Cours_Bases_de_donnees.pdf", file_path: "documents/Cours_Bases_de_donnees.pdf", category: "Cours", status: "ready", created_at: "2026-11-05T15:30:00" },
  { id: "doc-4", title: "Convention de stage", file_name: "Convention_de_stage.pdf", file_path: "documents/Convention_de_stage.pdf", category: "Stages", status: "ready", created_at: "2026-10-27T10:00:00" },
  { id: "doc-3", title: "Charte informatique", file_name: "Charte_informatique.pdf", file_path: "documents/Charte_informatique.pdf", category: "Administratif", status: "ready", created_at: "2026-10-15T09:00:00" },
  { id: "doc-2", title: "Programme L1", file_name: "Programme_L1.pdf", file_path: "documents/Programme_L1.pdf", category: "Cours", status: "ready", created_at: "2026-10-02T14:20:00" },
  { id: "doc-1", title: "Calendrier des examens S1", file_name: "Calendrier_examens_S1.pdf", file_path: "documents/Calendrier_examens_S1.pdf", category: "Calendrier", status: "ready", created_at: "2026-09-20T10:40:00" },
];

// Noms fictifs et adresses example.com (domaine réservé aux exemples).
const profils: ProfileRow[] = [
  { id: "p-1", full_name: "Administrateur", role: "admin", email: "admin@example.com" },
  { id: "p-2", full_name: "Gabriel Petit", role: "admin", email: "gabriel.petit@example.com" },
  { id: "p-3", full_name: "Alice Martin", role: "student", email: "alice.martin@example.com" },
  { id: "p-4", full_name: "Bilal Diallo", role: "student", email: "bilal.diallo@example.com" },
  { id: "p-5", full_name: "Camille Dubois", role: "student", email: "camille.dubois@example.com" },
  { id: "p-6", full_name: "Dina Kane", role: "student", email: "dina.kane@example.com" },
  { id: "p-7", full_name: "Élias Moreau", role: "student", email: "elias.moreau@example.com" },
  { id: "p-8", full_name: "Fatou Sow", role: "student", email: "fatou.sow@example.com" },
  { id: "p-9", full_name: "Hugo Bernard", role: "student", email: "hugo.bernard@example.com" },
  { id: "p-10", full_name: "Inès Faye", role: "student", email: "ines.faye@example.com" },
  { id: "p-11", full_name: "Julien Roux", role: "student", email: "julien.roux@example.com" },
  { id: "p-12", full_name: "Karima Ba", role: "student", email: "karima.ba@example.com" },
];

// Nombre de questions posées chaque jour, sur les 30 derniers jours (le dernier = aujourd'hui).
// Chiffres réalistes pour 10 étudiants : environ 120 questions par semaine.
const QUESTIONS_PAR_JOUR = [
  6, 9, 8, 12, 10, 15, 9, 7, 11, 9, 13, 12, 17, 11, 8, 12,
  8, 13, 11, 17, 15, 24, 17, // 7 jours avant la dernière semaine (total 105)
  9, 15, 12, 20, 17, 29, 22, // 7 derniers jours (total 124)
];

// On fabrique les lignes de la table messages à partir des chiffres ci-dessus.
// (On ne simule que les questions des étudiants, role = "user".)
function genererMessages(): MessageRow[] {
  const jours = joursPrecedents(QUESTIONS_PAR_JOUR.length);
  const liste: MessageRow[] = [];
  jours.forEach((jour, i) => {
    for (let k = 0; k < QUESTIONS_PAR_JOUR[i]; k++) {
      const heure = deuxChiffres(8 + (k % 12));
      const minute = deuxChiffres(k % 60);
      liste.push({ id: `msg-${i}-${k}`, role: "user", created_at: `${jour}T${heure}:${minute}:00` });
    }
  });
  return liste;
}
const messages: MessageRow[] = genererMessages();

let notifications: NotificationAdmin[] = [
  { id: "n-3", texte: "Nouveau document indexé : Règlement_intérieur.pdf", created_at: "2026-12-26T14:32:00", lue: false },
  { id: "n-2", texte: "Le document Guide_des_stages.pdf attend l'indexation.", created_at: "2026-12-18T16:06:00", lue: false },
  { id: "n-1", texte: "L'indexation de Cours_Reseaux_L2.pdf a échoué.", created_at: "2026-11-14T13:12:00", lue: false },
];

// Fichiers PDF ajoutés pendant cette session : identifiant du document -> adresse temporaire du fichier.
// Les documents d'exemple n'ont pas de vrai fichier, donc ils ne sont pas dans cette liste.
const fichiersSession = new Map<string, string>();

function ajouterNotification(texte: string): void {
  notifications = [{ id: nouvelId("n"), texte, created_at: maintenantIso(), lue: false }, ...notifications];
}

// Compte les questions (role = "user") pour chaque jour.
function compterQuestionsParJour(): Map<string, number> {
  const parJour = new Map<string, number>();
  for (const message of messages) {
    if (message.role !== "user") continue;
    const jour = message.created_at.slice(0, 10);
    parJour.set(jour, (parJour.get(jour) ?? 0) + 1);
  }
  return parJour;
}

// ---------------------------------------------------------------------------
// 5. Fonctions utilisées par les pages
// ---------------------------------------------------------------------------

// Profil de l'administrateur connecté.
// Plus tard : supabase.auth.getUser() puis lecture de sa ligne dans profiles.
export async function getProfilConnecte(): Promise<ProfileRow> {
  await attendre();
  return { ...profils[0] };
}

// Chiffres clés du tableau de bord.
export async function getStatistiques(): Promise<Statistiques> {
  await attendre();
  verifierConnexion();

  // Documents ajoutés ce mois-ci.
  const moisActuel = dateIso(new Date()).slice(0, 7); // "AAAA-MM"
  const ajoutsDuMois = documents.filter((doc) => doc.created_at.startsWith(moisActuel)).length;

  // Questions : on additionne les 7 jours du graphique (les mêmes chiffres que getActivite(7)),
  // puis on compare avec les 7 jours d'avant pour calculer l'évolution.
  const parJour = compterQuestionsParJour();
  const jours = joursPrecedents(14);
  const somme = (liste: string[]) => liste.reduce((total, jour) => total + (parJour.get(jour) ?? 0), 0);
  const semainePrecedente = somme(jours.slice(0, 7));
  const semaineRecente = somme(jours.slice(7)); // = total des 7 points du graphique
  const totalQuestions = semaineRecente;
  const evolution =
    semainePrecedente === 0 ? 0 : Math.round(((semaineRecente - semainePrecedente) / semainePrecedente) * 100);

  const etudiants = profils.filter((p) => p.role === "student").length;

  return {
    // « +4/mois » = 4 documents ajoutés ce mois-ci (texte court pour tenir sur la carte compacte).
    documents: { valeur: String(documents.length), tendance: `+${ajoutsDuMois}/mois`, hausse: true },
    questions: { valeur: formaterNombre(totalQuestions), tendance: `${evolution >= 0 ? "+" : ""}${evolution}%`, hausse: evolution >= 0 },
    // Pas encore de colonne pour mesurer la précision ni l'évolution des étudiants : valeurs simulées.
    precision: { valeur: "98%", tendance: "+2%", hausse: true },
    etudiants: { valeur: String(etudiants), tendance: "+12%", hausse: true },
  };
}

// Questions posées par jour, sur 7 ou 30 jours.
// Plus tard : requête sur messages groupée par jour (created_at).
export async function getActivite(jours: 7 | 30): Promise<PointActivite[]> {
  await attendre();
  verifierConnexion();
  const parJour = compterQuestionsParJour();
  return joursPrecedents(jours).map((date) => ({ date, questions: parJour.get(date) ?? 0 }));
}

// Tous les documents, du plus récent au plus ancien.
// Plus tard : supabase.from("documents").select("*").order("created_at", { ascending: false })
export async function getDocuments(): Promise<DocumentRow[]> {
  await attendre();
  verifierConnexion();
  return [...documents]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((doc) => ({ ...doc })); // On renvoie des copies : les pages ne modifient pas la « base »
}

// Ajoute un PDF. Le nouveau document attend l'indexation (status = "pending").
// Plus tard : envoi du fichier dans Supabase Storage, puis insertion dans documents.
export async function ajouterDocument(donnees: { fichier: File; titre: string; categorie: string }): Promise<DocumentRow> {
  await attendre();
  if (!estUnPdf(donnees.fichier)) throw new Error(messagePasPdf(donnees.fichier));

  const id = nouvelId("doc");
  const nouveau: DocumentRow = {
    id,
    title: donnees.titre.trim() || donnees.fichier.name.replace(/\.pdf$/i, ""),
    file_name: donnees.fichier.name,
    file_path: `documents/${id}-${donnees.fichier.name}`,
    category: donnees.categorie,
    status: "pending",
    created_at: maintenantIso(),
  };
  documents = [nouveau, ...documents];

  // On garde le fichier en mémoire pour pouvoir le voir et le télécharger.
  fichiersSession.set(id, URL.createObjectURL(donnees.fichier));
  ajouterNotification(`Document ajouté : ${nouveau.file_name}`);
  return { ...nouveau };
}

// Remplace le fichier d'un document (le titre et la catégorie ne changent pas).
export async function remplacerDocument(id: string, fichier: File): Promise<DocumentRow> {
  await attendre();
  if (!estUnPdf(fichier)) throw new Error(messagePasPdf(fichier));

  const ancien = documents.find((doc) => doc.id === id);
  if (!ancien) throw new Error("Ce document n'existe plus.");

  const modifie: DocumentRow = {
    ...ancien,
    file_name: fichier.name,
    file_path: `documents/${id}-${fichier.name}`,
    status: "pending", // Le nouveau fichier doit être réindexé
    created_at: maintenantIso(),
  };
  documents = documents.map((doc) => (doc.id === id ? modifie : doc));

  // On libère l'ancien fichier en mémoire, puis on garde le nouveau.
  const ancienneAdresse = fichiersSession.get(id);
  if (ancienneAdresse) URL.revokeObjectURL(ancienneAdresse);
  fichiersSession.set(id, URL.createObjectURL(fichier));

  ajouterNotification(`Document remplacé : ${ancien.file_name} → ${fichier.name}`);
  return { ...modifie };
}

// Supprime un document.
export async function supprimerDocument(id: string): Promise<void> {
  await attendre();
  const doc = documents.find((d) => d.id === id);
  if (!doc) throw new Error("Ce document n'existe plus.");

  documents = documents.filter((d) => d.id !== id);
  const adresse = fichiersSession.get(id);
  if (adresse) URL.revokeObjectURL(adresse);
  fichiersSession.delete(id);

  ajouterNotification(`Document supprimé : ${doc.file_name}`);
}

// Adresse du fichier pour le voir ou le télécharger.
// Renvoie null si le fichier n'est pas disponible (documents d'exemple).
// Plus tard : supabase.storage.from("documents").createSignedUrl(file_path, 60)
export async function getUrlDocument(id: string): Promise<string | null> {
  await attendre(100);
  return fichiersSession.get(id) ?? null;
}

// Relance l'indexation : les documents en attente ou en échec deviennent « Indexé ».
// Renvoie le nombre de documents indexés.
export async function actualiserIndexation(): Promise<number> {
  await attendre(1500); // L'indexation prend un peu plus de temps
  const aIndexer = documents.filter((doc) => doc.status !== "ready");
  documents = documents.map((doc) => ({ ...doc, status: "ready" }));
  ajouterNotification(
    aIndexer.length === 0
      ? "Indexation vérifiée : tous les documents étaient à jour."
      : `Indexation terminée : ${aIndexer.length} document(s) indexé(s).`
  );
  return aIndexer.length;
}

// Liste des utilisateurs.
// Plus tard : supabase.from("profiles").select("*")
export async function getProfils(): Promise<ProfileRow[]> {
  await attendre();
  verifierConnexion();
  return profils.map((p) => ({ ...p }));
}

// Notifications, de la plus récente à la plus ancienne.
export async function getNotifications(): Promise<NotificationAdmin[]> {
  await attendre(150);
  return [...notifications]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((n) => ({ ...n }));
}

// Marque toutes les notifications comme lues et renvoie la liste à jour.
export async function marquerNotificationsLues(): Promise<NotificationAdmin[]> {
  await attendre(150);
  notifications = notifications.map((n) => ({ ...n, lue: true }));
  return getNotifications();
}
