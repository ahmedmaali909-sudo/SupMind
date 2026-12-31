
import { useI18n } from "@/lib/i18n";
// Fenêtre de confirmation avant de supprimer un document.
// « Annuler » ferme la fenêtre sans rien supprimer.
// « Supprimer » confirme la suppression.

import { IconePoubelle } from "./Icones";
import { classeBoutonSecondaire } from "./theme";

type Props = {
  nomFichier: string;
  enCours: boolean; // true pendant la suppression : on désactive les boutons
  onAnnuler: () => void;
  onConfirmer: () => void;
};

export default function ConfirmationSuppression({ nomFichier, enCours, onAnnuler, onConfirmer }: Props) {
  const { t } = useI18n();
  return (
    // Fond sombre qui couvre toute la page
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="titre-confirmation"
        className="w-full max-w-sm rounded-2xl border border-(--admin-bordure) bg-(--admin-carte) p-5 text-(--admin-texte) shadow-xl"
      >
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-(--admin-danger-clair)">
          <IconePoubelle className="h-5 w-5 text-(--admin-danger)" />
        </div>
        <h2 id="titre-confirmation" className="mt-3 text-[17px] font-semibold text-(--admin-texte)">
          {t("Supprimer ce document ?")}
        </h2>
        <p className="mt-1.5 text-[14px] text-(--admin-texte-doux)">
          {t("Le document «")} {nomFichier} {t("» sera retiré de la liste et le chatbot ne pourra plus l&apos;utiliser.")}
        </p>

        {/* Boutons : l'un sous l'autre sur téléphone, côte à côte sur ordinateur */}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onAnnuler}
            disabled={enCours}
            autoFocus // « Annuler » est sélectionné par défaut, pour éviter une suppression par erreur
            className={classeBoutonSecondaire}
          >
            {t("Annuler")}
          </button>
          <button
            type="button"
            onClick={onConfirmer}
            disabled={enCours}
            className="rounded-lg bg-red-600 px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-red-700 disabled:opacity-60"
          >
            {enCours ? t("Suppression…") : t("chatDelete")}
          </button>
        </div>
      </div>
    </div>
  );
}
