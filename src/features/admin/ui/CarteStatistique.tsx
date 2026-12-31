
import { useI18n } from "@/lib/i18n";
// Carte compacte d'un chiffre clé (environ 90px de haut) :
// icône ronde colorée, grand nombre + tendance sur la même ligne, libellé dessous,
// et une petite vague décorative dans le coin, comme sur la maquette.

import type { ComponentType } from "react";
import { IconeFlecheBas, IconeFlecheHaut } from "./Icones";
import type { Indicateur } from "./services";

type Props = {
  libelle: string; // Ex : "Documents disponibles"
  indicateur: Indicateur | null; // null pendant le chargement
  Icone: ComponentType<{ className?: string }>;
  couleur: string; // Couleur de l'icône (ex : couleurs.bleu)
  couleurClaire: string; // Fond de l'icône et de la vague (ex : couleurs.bleuClair)
};

export default function CarteStatistique({ libelle, indicateur, Icone, couleur, couleurClaire }: Props) {
  const { t } = useI18n();
  return (
    <div className="relative flex min-h-[88px] items-center gap-2 overflow-hidden rounded-2xl border border-(--admin-bordure) bg-(--admin-carte) px-3 py-3 text-(--admin-texte) shadow-[0_4px_14px_rgba(30,20,80,0.08)] min-[1100px]:gap-2.5">
      {/* Vague décorative en bas à droite */}
      <svg viewBox="0 0 120 40" className="absolute right-0 bottom-0 h-8 w-28" aria-hidden="true">
        <path d="M0 40C30 40 40 14 72 16S108 6 120 0V40z" fill={couleurClaire} opacity="0.7" />
      </svg>

      {/* Icône dans un cercle de 44px (40px sous 1100px de large, pour que le nombre et la tendance tiennent sur une ligne) */}
      <div
        className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full min-[1100px]:h-11 min-[1100px]:w-11"
        style={{ backgroundColor: couleurClaire, color: couleur }}
      >
        <Icone className="h-[22px] w-[22px]" />
      </div>

      {indicateur ? (
        <div className="relative min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-1.5">
            <p className={`leading-[30px] font-bold text-(--admin-texte) ${indicateur.valeur.length > 8 ? "text-[14px]" : "text-[26px]"}`}>{indicateur.valeur}</p>
            {indicateur.tendance && <p
              className={`flex items-center gap-0.5 text-[12px] font-semibold whitespace-nowrap ${
                indicateur.hausse === undefined ? "text-(--admin-texte-doux)" : indicateur.hausse ? "text-(--admin-accent-fonce)" : "text-(--admin-danger)"
              }`}
            >
              {indicateur.hausse === undefined ? null : indicateur.hausse ? <IconeFlecheHaut className="h-3 w-3" /> : <IconeFlecheBas className="h-3 w-3" />}
              {indicateur.tendance}
            </p>}
          </div>
          <p className="text-[12px] leading-4 text-(--admin-texte-doux)">{libelle}</p>
        </div>
      ) : (
        // Pendant le chargement : des blocs gris qui clignotent doucement
        <div className="flex-1 animate-pulse space-y-2" aria-label={t("Chargement")}>
          <div className="h-6 w-14 rounded bg-slate-200" />
          <div className="h-3 w-24 rounded bg-slate-200" />
        </div>
      )}
    </div>
  );
}
