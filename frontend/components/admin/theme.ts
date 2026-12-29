// Toutes les couleurs de l'administration, au même endroit.
// Pour changer une couleur : modifier la valeur ici, toutes les pages admin suivent.
//
// Comment ça marche : chaque couleur devient une variable CSS (ex : primaire -> --admin-primaire),
// posée sur le conteneur de app/admin/layout.tsx. Les classes Tailwind l'utilisent ainsi :
// bg-(--admin-primaire), text-(--admin-texte), border-(--admin-bordure)...
//
// Règle de lisibilité : jamais de texte blanc sur le vert clair « accent » (#10B981).
// Le texte blanc va sur « primaire » (#064E45) ou « menuActif » (#047857).
// Le texte vert sur fond blanc utilise « accentFonce » (#047857).

import type { CSSProperties } from "react";

export const couleurs = {
  primaire: "#064E45", // Vert foncé : menu de gauche et boutons principaux
  primaireFonce: "#047857", // Survol des boutons principaux
  primaireClair: "#E3F4EE", // Fond menthe des petits boutons d'action
  barre: "#064E45", // Menu de gauche (haut)
  barreBas: "#08594E", // Menu de gauche (bas du dégradé)
  menuActif: "#047857", // Élément actif du menu et survol
  accent: "#10B981", // Icônes et graphique (jamais de texte blanc dessus)
  accentFonce: "#047857", // Texte vert lisible sur fond blanc (tendances, liens)
  logo: "#34D399", // Chapeau du logo
  fond: "#F4F8F7", // Fond de la page
  texte: "#14302B", // Texte principal
  texteDoux: "#64748B", // Texte secondaire (dates, descriptions)
  bordure: "#E2ECE8", // Bordures légères des cartes
  enteteTableau: "#EAF5F0", // Fond de l'en-tête des tableaux
  banniereDebut: "#E9F8F2", // Dégradé de la bannière (gauche)
  banniereFin: "#CDEFE2", // Dégradé de la bannière (droite)
  danger: "#DC2626", // Rouge : suppression, badge de la cloche
  dangerClair: "#FDE8E8", // Fond rouge clair du bouton supprimer
  // Icônes des cartes de statistiques (couleur + fond clair)
  bleu: "#2563EB",
  bleuClair: "#DFEBFF",
  violet: "#7C5CE6",
  violetClair: "#ECE7FD",
  vert: "#10B981",
  vertClair: "#D9F5EA",
  orange: "#F97316",
  orangeClair: "#FFEBDA",
  // Fonds pastel des tuiles « Actions rapides »
  actionVert: "#D7F3E6",
  actionBleu: "#DCEAFB",
  actionViolet: "#E9E4FB",
  actionOrange: "#FDEAD6",
};

// Transforme l'objet ci-dessus en variables CSS : primaireFonce -> --admin-primaire-fonce.
export const variablesCss = Object.fromEntries(
  Object.entries(couleurs).map(([nom, valeur]) => [
    `--admin-${nom.replace(/[A-Z]/g, (lettre) => "-" + lettre.toLowerCase())}`,
    valeur,
  ])
) as CSSProperties;

// Couleurs des étiquettes de catégorie (fond + texte).
export const couleursCategorie: Record<string, { fond: string; texte: string }> = {
  Administratif: { fond: "#DFEBFF", texte: "#1D4ED8" },
  Cours: { fond: "#ECE7FD", texte: "#5B3FD6" },
  Calendrier: { fond: "#D9F5EA", texte: "#047857" },
  Stages: { fond: "#FFEBDA", texte: "#C2410C" },
};
export const couleurCategorieParDefaut = { fond: "#EEF2F1", texte: "#475569" };

// Couleurs des statuts d'indexation (point + texte).
export const couleursStatut: Record<string, { point: string; texte: string }> = {
  ready: { point: "#10B981", texte: "#047857" },
  pending: { point: "#F59E0B", texte: "#B45309" },
  processing: { point: "#3B82F6", texte: "#1D4ED8" },
  failed: { point: "#EF4444", texte: "#B91C1C" },
};

// Style commun des cartes blanches : bordure légère, ombre douce, 16px de marge intérieure.
export const classeCarte =
  "rounded-2xl border border-(--admin-bordure) bg-white p-4 shadow-[0_1px_2px_rgba(20,48,43,0.04),0_4px_14px_rgba(20,48,43,0.05)]";

// Style commun des boutons principaux (13px, demi-gras, vert foncé, texte blanc).
export const classeBoutonPrincipal =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-(--admin-primaire) px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-(--admin-primaire-fonce) disabled:opacity-60";

// Style commun des boutons secondaires (bordure grise).
export const classeBoutonSecondaire =
  "inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-[13px] font-semibold text-(--admin-texte) hover:bg-slate-50 disabled:opacity-60";

// Style commun des champs de saisie (14px).
export const classeChamp =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[14px] outline-none focus:border-(--admin-accent-fonce) focus:ring-2 focus:ring-(--admin-primaire-clair)";
