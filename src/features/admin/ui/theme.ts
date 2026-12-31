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
  primaire: "#6541d8",
  primaireFonce: "#8e45d6",
  primaireClair: "#2a2050",
  barre: "#100c1f", // Menu de gauche (haut)
  barreBas: "#17112d", // Menu de gauche (bas du dégradé)
  menuActif: "#6541d8", // Élément actif du menu et survol
  accent: "#8b6cf6", // Icônes et graphique
  accentFonce: "#6541d8", // Texte violet lisible sur fond blanc
  logo: "#a890ff", // Chapeau du logo
  fond: "#0b0816",
  texte: "#f4f2fb",
  texteDoux: "#c9c3e0",
  bordure: "#32294f",
  enteteTableau: "#211a3d", // Fond de l'en-tête des tableaux
  banniereDebut: "#2a1b5e", // Dégradé de la bannière (gauche)
  banniereFin: "#6541d8", // Dégradé de la bannière (droite)
  danger: "#DC2626", // Rouge : suppression, badge de la cloche
  dangerClair: "#FDE8E8", // Fond rouge clair du bouton supprimer
  // Icônes des cartes de statistiques (couleur + fond clair)
  bleu: "#2563EB",
  bleuClair: "#DFEBFF",
  violet: "#7C5CE6",
  violetClair: "#ECE7FD",
  vert: "#087f5b",
  vertClair: "#DFF7ED",
  orange: "#F97316",
  orangeClair: "#FFEBDA",
  // Fonds pastel des tuiles « Actions rapides »
  actionVert: "#ECE7FD",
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
  Administratif: { fond: "#223e57", texte: "#b7d8ff" },
  Cours: { fond: "#2a2050", texte: "#d8cff8" },
  Calendrier: { fond: "#342650", texte: "#c9c3e0" },
  Stages: { fond: "#50402f", texte: "#ffd6a8" },
};
export const couleurCategorieParDefaut = { fond: "#211a3d", texte: "#c9c3e0" };

// Couleurs des statuts d'indexation (point + texte).
export const couleursStatut: Record<string, { point: string; texte: string }> = {
  ready: { point: "#a890ff", texte: "#d8cff8" },
  pending: { point: "#f59e0b", texte: "#ffd6a8" },
  processing: { point: "#8b6cf6", texte: "#d8cff8" },
  failed: { point: "#ff9db0", texte: "#ffc2ce" },
};

// Style commun des cartes blanches : bordure légère, ombre douce, 16px de marge intérieure.
export const classeCarte =
  "rounded-2xl border border-(--admin-bordure) bg-(--admin-carte) p-4 text-(--admin-texte) shadow-[0_12px_40px_rgba(30,20,80,.10)]";

// Style commun des boutons principaux (13px, demi-gras, vert foncé, texte blanc).
export const classeBoutonPrincipal =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-(--admin-primaire) px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-(--admin-primaire-fonce) disabled:opacity-60";

// Style commun des boutons secondaires (bordure grise).
export const classeBoutonSecondaire =
  "inline-flex items-center justify-center rounded-lg border border-(--admin-bordure) bg-transparent px-3.5 py-2 text-[13px] font-semibold text-(--admin-texte) hover:bg-white/5 disabled:opacity-60";

// Style commun des champs de saisie (14px).
export const classeChamp =
  "w-full rounded-lg border border-(--admin-bordure) bg-(--admin-carte) px-3 py-2 text-[14px] text-(--admin-texte) outline-none placeholder:text-(--admin-texte-doux) focus:border-(--admin-accent-fonce) focus:ring-2 focus:ring-(--admin-primaire-clair)";
