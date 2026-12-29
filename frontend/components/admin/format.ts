// Petites fonctions d'affichage (dates, nombres, libellés).
// Elles ne lisent aucune donnée : elles transforment seulement ce qu'on leur donne.

import type { RoleProfil, StatutDocument } from "./services";

const JOURS = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];

// "2026-12-26T14:30:00" -> "26/12/2026 – 14:30"
// On découpe le texte au lieu d'utiliser Date, pour éviter les décalages de fuseau horaire.
export function formaterDateHeure(iso: string): string {
  const [date, heure = ""] = iso.split("T");
  const [annee, mois, jour] = date.split("-");
  return `${jour}/${mois}/${annee} – ${heure.slice(0, 5)}`;
}

// "2026-12-26" -> "26/12"
export function formaterJourMois(date: string): string {
  const [, mois, jour] = date.split("-");
  return `${jour}/${mois}`;
}

// "2026-12-28" -> "Lun"
export function jourCourt(date: string): string {
  const [annee, mois, jour] = date.split("-").map(Number);
  return JOURS[new Date(annee, mois - 1, jour).getDay()];
}

// 850 -> "850" ; 12400 -> "12,4K"
export function formaterNombre(nombre: number): string {
  if (nombre < 1000) return String(nombre);
  return `${(nombre / 1000).toFixed(1).replace(".", ",")}K`;
}

// "Alice Martin" -> "AM" ; "Administrateur" -> "AD"
export function initiales(nom: string): string {
  const mots = nom.trim().split(/\s+/);
  if (mots.length === 1) return mots[0].slice(0, 2).toUpperCase();
  return (mots[0][0] + mots[1][0]).toUpperCase();
}

// Textes français des statuts de la table documents.
export const libellesStatut: Record<StatutDocument, string> = {
  pending: "En attente",
  processing: "En cours",
  ready: "Indexé",
  failed: "Échec",
};

// Textes français des rôles de la table profiles.
export const libellesRole: Record<RoleProfil, string> = {
  student: "Étudiant",
  admin: "Administrateur",
};

// Vérifie qu'un fichier est bien un PDF (type du fichier ou extension .pdf).
export function estUnPdf(fichier: File): boolean {
  return fichier.type === "application/pdf" || fichier.name.toLowerCase().endsWith(".pdf");
}

// Message d'erreur quand le fichier choisi n'est pas un PDF.
export function messagePasPdf(fichier: File): string {
  return `Le fichier « ${fichier.name} » n'est pas un PDF. Veuillez choisir un fichier .pdf.`;
}
