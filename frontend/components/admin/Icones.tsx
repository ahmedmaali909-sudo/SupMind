// Toutes les icônes de l'administration, dessinées en SVG (aucune bibliothèque).
// Chaque icône prend sa couleur du texte autour d'elle (currentColor)
// et sa taille de la classe donnée, par exemple className="h-5 w-5".

import type { ReactNode } from "react";

// couleurTrou : couleur des détails « évidés » (lignes du document), blanc par défaut.
type Props = { className?: string; couleurTrou?: string };

// Icône « au trait » (contour seulement).
function Trait({ className = "h-5 w-5", children }: Props & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

// Icône « pleine » (remplie de couleur).
function Pleine({ className = "h-5 w-5", children }: Props & { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      {children}
    </svg>
  );
}

// --- Logo et menu ---

export function IconeChapeau({ className }: Props) {
  return (
    <Pleine className={className}>
      <path d="M12 3 1 8.5 12 14l9-4.5V16h2V8.5z" />
      <path d="M5.5 11.8V16c0 1.9 2.9 3.5 6.5 3.5s6.5-1.6 6.5-3.5v-4.2L12 15.1z" />
    </Pleine>
  );
}

export function IconeAccueil({ className }: Props) {
  return (
    <Pleine className={className}>
      <path d="M12 3 2.5 11.2a1 1 0 0 0 .7 1.8H5v7a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-7h1.8a1 1 0 0 0 .7-1.8z" />
    </Pleine>
  );
}

export function IconeDocument({ className, couleurTrou = "white" }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className ?? "h-5 w-5"} aria-hidden="true">
      <path d="M14 2H6.5A2.5 2.5 0 0 0 4 4.5v15A2.5 2.5 0 0 0 6.5 22h11a2.5 2.5 0 0 0 2.5-2.5V8z" fill="currentColor" />
      <path d="M14 2v6h6M8 13h8M8 17h5" fill="none" stroke={couleurTrou} strokeWidth={1.8} strokeLinecap="round" />
    </svg>
  );
}

export function IconeUtilisateurs({ className }: Props) {
  return (
    <Pleine className={className}>
      <circle cx="9" cy="7.5" r="3.5" />
      <path d="M2 20c0-3.9 3.1-7 7-7s7 3.1 7 7z" />
      <circle cx="17.2" cy="8.5" r="2.8" />
      <path d="M15.6 13.3A5.8 5.8 0 0 1 22 19v1h-4.4c0-2.6-.7-4.8-2-6.7z" />
    </Pleine>
  );
}

export function IconeBouclier({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z" />
      <path d="M9 12l2 2 4-4" />
    </Trait>
  );
}

export function IconeBatiment({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="M3 21h18M5 21v-9M9.5 21v-9M14.5 21v-9M19 21v-9M2.5 9.5 12 4l9.5 5.5z" />
    </Trait>
  );
}

// --- Barre du haut ---

export function IconeCloche({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" />
    </Trait>
  );
}

export function IconeChevronBas({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="m6 9 6 6 6-6" />
    </Trait>
  );
}

export function IconeMenu({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="M4 6h16M4 12h16M4 18h16" />
    </Trait>
  );
}

export function IconeFermer({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="M18 6 6 18M6 6l12 12" />
    </Trait>
  );
}

// --- Cartes de statistiques ---

export function IconeBulle({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className ?? "h-5 w-5"} aria-hidden="true">
      <path d="M5 3.5h14A2.5 2.5 0 0 1 21.5 6v9a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-4A2.5 2.5 0 0 1 2.5 15V6A2.5 2.5 0 0 1 5 3.5z" fill="currentColor" />
      <circle cx="8" cy="10.5" r="1.3" fill="white" />
      <circle cx="12" cy="10.5" r="1.3" fill="white" />
      <circle cx="16" cy="10.5" r="1.3" fill="white" />
    </svg>
  );
}

export function IconeValide({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className ?? "h-5 w-5"} aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="currentColor" />
      <path d="m7.5 12.5 3 3 6-6.5" fill="none" stroke="white" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function IconeFlecheHaut({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="M12 19V5M6 11l6-6 6 6" />
    </Trait>
  );
}

export function IconeFlecheBas({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="M12 5v14M6 13l6 6 6-6" />
    </Trait>
  );
}

// --- Sections ---

export function IconeBarres({ className }: Props) {
  return (
    <Pleine className={className}>
      <rect x="3.5" y="12" width="4" height="9" rx="1" />
      <rect x="10" y="7" width="4" height="14" rx="1" />
      <rect x="16.5" y="3" width="4" height="18" rx="1" />
    </Pleine>
  );
}

export function IconeEclair({ className }: Props) {
  return (
    <Pleine className={className}>
      <path d="M13.5 2 4 14h7l-1 8 9.5-12h-7z" />
    </Pleine>
  );
}

export function IconeDossier({ className }: Props) {
  return (
    <Pleine className={className}>
      <path d="M3 6.5A2.5 2.5 0 0 1 5.5 4H9l2 2.5h7.5A2.5 2.5 0 0 1 21 9v9.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5z" />
    </Pleine>
  );
}

// --- Actions rapides ---

export function IconeNuageEnvoi({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className ?? "h-5 w-5"} aria-hidden="true">
      <path d="M7 19a5 5 0 0 1-.8-9.9 6.5 6.5 0 0 1 12.3-1.6A5.3 5.3 0 0 1 17.5 19z" fill="currentColor" />
      <path d="M12 16.5v-6M9.3 13 12 10.3l2.7 2.7" fill="none" stroke="white" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function IconeActualiser({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="M20.5 12a8.5 8.5 0 0 1-14.8 5.7M3.5 12A8.5 8.5 0 0 1 18.3 6.3" />
      <path d="M18.5 2.5v4h-4M5.5 21.5v-4h4" />
    </Trait>
  );
}

export function IconeLivre({ className }: Props) {
  return (
    <Pleine className={className}>
      <path d="M2 5.2C4.6 3.8 8 3.8 11 5.4V20.5c-3-1.6-6.4-1.6-9 0z" />
      <path d="M22 5.2c-2.6-1.4-6-1.4-9 .2V20.5c3-1.6 6.4-1.6 9 0z" />
    </Pleine>
  );
}

export function IconeEngrenage({ className }: Props) {
  // Cercle plein + 8 dents + trou blanc au centre.
  const dents = [0, 45, 90, 135, 180, 225, 270, 315];
  return (
    <svg viewBox="0 0 24 24" className={className ?? "h-5 w-5"} aria-hidden="true">
      {dents.map((angle) => (
        <rect key={angle} x="10.2" y="1.5" width="3.6" height="5" rx="1" fill="currentColor" transform={`rotate(${angle} 12 12)`} />
      ))}
      <circle cx="12" cy="12" r="7" fill="currentColor" />
      <circle cx="12" cy="12" r="2.8" fill="white" />
    </svg>
  );
}

// --- Tableau des documents ---

export function IconePlus({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="M12 5v14M5 12h14" />
    </Trait>
  );
}

export function IconeOeil({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </Trait>
  );
}

export function IconeTelecharger({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="M12 3v12M7 10l5 5 5-5M4 20h16" />
    </Trait>
  );
}

export function IconeRemplacer({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" />
    </Trait>
  );
}

export function IconePoubelle({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="M3.5 6h17M9 6V4h6v2M6 6l1 14h10l1-14M10 10.5v6M14 10.5v6" />
    </Trait>
  );
}

// Petit fichier PDF rouge, devant le nom du fichier.
export function IconePdf({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className ?? "h-5 w-5"} aria-hidden="true">
      <path d="M14 2H6.5A2.5 2.5 0 0 0 4 4.5v15A2.5 2.5 0 0 0 6.5 22h11a2.5 2.5 0 0 0 2.5-2.5V8z" fill="#EF4444" />
      <path d="M14 2v4.5A1.5 1.5 0 0 0 15.5 8H20z" fill="#FCA5A5" />
      <rect x="6.5" y="12" width="11" height="5.5" rx="1" fill="white" />
      <path d="M8.2 16.2v-2.9h1a.9.9 0 0 1 0 1.8h-1M11.3 13.3v2.9h.8a1.45 1.45 0 0 0 0-2.9zM15.9 13.3h-1.4v2.9M14.5 14.8h1.1" fill="none" stroke="#EF4444" strokeWidth={0.8} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function IconeRecherche({ className }: Props) {
  return (
    <Trait className={className}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </Trait>
  );
}

export function IconeInfo({ className }: Props) {
  return (
    <Trait className={className}>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 11v5.5M12 7.5h.01" />
    </Trait>
  );
}

export function IconeAlerte({ className }: Props) {
  return (
    <Trait className={className}>
      <path d="M10.3 3.9 1.9 18a2 2 0 0 0 1.7 3h16.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
      <path d="M12 9.5v4M12 17h.01" />
    </Trait>
  );
}
