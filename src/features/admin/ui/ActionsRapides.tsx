"use client";

// Les 4 tuiles « Actions rapides » du tableau de bord (vert, bleu, violet, orange comme la maquette).

import Link from "next/link";
import { useState } from "react";
import { useAdmin } from "./AdminContext";
import { IconeActualiser, IconeEngrenage, IconeLivre, IconeNuageEnvoi } from "./Icones";
import { actualiserIndexation } from "./services";
import { useI18n } from "@/lib/i18n";

type Props = {
  onAjouter: () => void; // Ouvre la fenêtre « Ajouter un PDF »
  onIndexationTerminee: () => void; // Pour recharger la liste des documents
};

// Style commun des tuiles : texte 13px demi-gras, foncé (jamais blanc sur fond clair).
const classeTuile =
  "flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-center text-[13px] leading-tight font-semibold text-(--admin-texte) transition hover:brightness-95 disabled:cursor-wait disabled:opacity-80";

export default function ActionsRapides({ onAjouter, onIndexationTerminee }: Props) {
  const { afficherMessage } = useAdmin();
  const [indexationEnCours, setIndexationEnCours] = useState(false);
  const { t } = useI18n();

  // « Actualiser l'indexation » : chargement court, puis message de succès.
  async function actualiser() {
    setIndexationEnCours(true);
    try {
      const nombre = await actualiserIndexation();
      afficherMessage({
        type: "succes",
        texte:
          nombre === 0
            ? "Aucune nouvelle indexation à lancer."
            : `${nombre} document(s) ajouté(s) à la file d’indexation.`,
      });
    } catch {
      afficherMessage({ type: "erreur", texte: "L'indexation a échoué. Veuillez réessayer." });
    } finally {
      onIndexationTerminee();
      setIndexationEnCours(false);
    }
  }

  return (
    // flex-1 + auto-rows-fr : les 2 lignes de tuiles partagent toute la hauteur disponible
    <div className="grid flex-1 auto-rows-fr grid-cols-2 gap-3">
      <button type="button" onClick={onAjouter} className={`${classeTuile} bg-(--admin-action-vert)`}>
        <IconeNuageEnvoi className="h-6 w-6 text-(--admin-accent-fonce)" />
        {t("adminAddPdf")}
      </button>

      <button
        type="button"
        onClick={actualiser}
        disabled={indexationEnCours}
        className={`${classeTuile} bg-(--admin-action-bleu)`}
      >
        {/* L'icône tourne pendant l'indexation */}
        <IconeActualiser className={`h-6 w-6 text-(--admin-bleu) ${indexationEnCours ? "animate-spin" : ""}`} />
        {indexationEnCours ? t("adminIndexing") : t("adminRefreshIndex")}
      </button>

      <Link href="/admin/documents" className={`${classeTuile} bg-(--admin-action-violet)`}>
        <IconeLivre className="h-6 w-6 text-(--admin-violet)" />
        {t("adminViewDocuments")}
      </Link>

      <Link href="/admin/settings" className={`${classeTuile} bg-(--admin-action-orange)`}
      >
        <IconeEngrenage className="h-6 w-6 text-(--admin-orange)" />
        {t("adminSettings")}
      </Link>
    </div>
  );
}
