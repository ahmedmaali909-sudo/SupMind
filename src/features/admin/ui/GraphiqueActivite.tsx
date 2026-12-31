
import { useI18n } from "@/lib/i18n";
// Graphique « Activité récente » : courbe verte des questions posées par jour, dessinée en SVG.

import { formaterJourMois, jourCourt } from "./format";
import type { PointActivite } from "./services";
import { couleurs } from "./theme";

// Taille du dessin (le SVG s'adapte ensuite à la largeur de la carte).
const LARGEUR = 560;
const HAUTEUR = 200;
const MARGE = { gauche: 34, droite: 14, haut: 10, bas: 28 };

// Choisit un « pas » rond pour les graduations (1, 2, 5, 10, 20, 25, 50...),
// pour avoir 4 intervalles qui couvrent la plus grande valeur.
// Exemple : maximum 29 -> pas de 10 -> graduations 0, 10, 20, 30, 40.
function pasArrondi(maximum: number): number {
  const brut = Math.max(maximum, 1) / 4;
  const puissance = Math.pow(10, Math.floor(Math.log10(brut)));
  for (const multiple of [1, 2, 2.5, 5, 10]) {
    const pas = multiple * puissance;
    if (pas >= brut && Number.isInteger(pas)) return pas;
  }
  return 10 * puissance;
}

export default function GraphiqueActivite({ points, periode }: { points: PointActivite[]; periode: 7 | 30 }) {
  const { t } = useI18n();
  if (points.length === 0) return <p className="grid min-h-40 place-items-center text-sm text-(--admin-texte-doux)">{t("Indisponible")}</p>;

  const largeurUtile = LARGEUR - MARGE.gauche - MARGE.droite;
  const hauteurUtile = HAUTEUR - MARGE.haut - MARGE.bas;
  const bas = MARGE.haut + hauteurUtile; // Position de la ligne 0

  const pas = pasArrondi(Math.max(...points.map((p) => p.questions)));
  const maximum = pas * 4;
  const graduations = [0, 1, 2, 3, 4].map((i) => pas * i);

  // Position de chaque point dans le dessin.
  const x = (i: number) => MARGE.gauche + ((periode - points.length + i) * largeurUtile) / (periode - 1);
  const y = (valeur: number) => MARGE.haut + hauteurUtile * (1 - valeur / maximum);

  // Courbe arrondie : entre deux points, on trace une courbe de Bézier
  // dont les points de contrôle sont à mi-chemin horizontalement.
  let courbe = `M ${x(0)} ${y(points[0].questions)}`;
  for (let i = 1; i < points.length; i++) {
    const milieu = (x(i - 1) + x(i)) / 2;
    courbe += ` C ${milieu} ${y(points[i - 1].questions)}, ${milieu} ${y(points[i].questions)}, ${x(i)} ${y(points[i].questions)}`;
  }
  // Zone colorée sous la courbe : la courbe + retour sur la ligne du bas.
  const zone = `${courbe} L ${x(points.length - 1)} ${bas} L ${x(0)} ${bas} Z`;

  const surSeptJours = periode === 7;

  // Texte sous chaque point : « Lun » sur 7 jours, « 26/12 » une fois sur 5 sur 30 jours.
  function etiquette(i: number): string | null {
    if (surSeptJours) return jourCourt(points[i].date);
    if (i % 5 === 0 || i === points.length - 1) return formaterJourMois(points[i].date);
    return null;
  }

  return (
    // Sur téléphone, le graphique garde une largeur minimale et on peut le faire défiler.
    // Dès 1000px, il prend simplement toute la largeur de sa carte.
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${LARGEUR} ${HAUTEUR}`}
        className="h-auto w-full min-w-[440px] min-[1000px]:min-w-0"
        role="img"
        aria-label={`Questions posées par jour sur ${points.length} jours`}
      >
        <defs>
          <linearGradient id="degrade-activite" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={couleurs.accent} stopOpacity="0.25" />
            <stop offset="1" stopColor={couleurs.accent} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Lignes horizontales + valeurs à gauche */}
        {graduations.map((valeur) => (
          <g key={valeur}>
            <line x1={MARGE.gauche} x2={LARGEUR - MARGE.droite} y1={y(valeur)} y2={y(valeur)} stroke={couleurs.bordure} />
            <text x={MARGE.gauche - 8} y={y(valeur) + 4} textAnchor="end" fontSize="12" fill={couleurs.texteDoux}>
              {valeur}
            </text>
          </g>
        ))}

        {/* Lignes verticales + jours en bas */}
        {points.map((point, i) => {
          const texte = etiquette(i);
          return (
            <g key={point.date}>
              {texte && <line x1={x(i)} x2={x(i)} y1={MARGE.haut} y2={bas} stroke={couleurs.bordure} strokeOpacity="0.6" />}
              {texte && (
                <text x={x(i)} y={HAUTEUR - 8} textAnchor="middle" fontSize="12" fill={couleurs.texteDoux}>
                  {texte}
                </text>
              )}
            </g>
          );
        })}

        {/* Zone colorée puis courbe */}
        <path d={zone} fill="url(#degrade-activite)" />
        <path d={courbe} fill="none" stroke={couleurs.accent} strokeWidth="2.5" />

        {/* Points creux : centre blanc, bord vert (survoler un point affiche sa valeur) */}
        {points.map((point, i) => (
          <circle
            key={point.date}
            cx={x(i)}
            cy={y(point.questions)}
            r={surSeptJours ? 4.5 : 3}
            fill="var(--admin-carte)"
            stroke={couleurs.accentFonce}
            strokeWidth="2.2"
          >
            <title>{`${jourCourt(point.date)} ${formaterJourMois(point.date)} : ${point.questions} question(s)`}</title>
          </circle>
        ))}
      </svg>
    </div>
  );
}
