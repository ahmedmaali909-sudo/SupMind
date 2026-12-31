
import { useI18n } from "@/lib/i18n";
// Les trois états d'une liste de données : chargement, erreur, vide.

import { IconeAlerte, IconeDossier } from "./Icones";

// Petite roue qui tourne pendant le chargement.
export function Chargement({ texte = "Chargement…" }: { texte?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2.5 py-8 text-[14px] text-(--admin-texte-doux)">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-(--admin-accent) border-t-transparent" />
      {texte}
    </div>
  );
}

// Message d'erreur avec un bouton « Réessayer ».
export function ErreurChargement({ message, onReessayer }: { message: string; onReessayer: () => void }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="flex flex-col items-center gap-2.5 rounded-xl bg-red-50 px-4 py-6 text-center">
      <IconeAlerte className="h-6 w-6 text-red-600" />
      <p className="text-[14px] text-red-800">{message}</p>
      <button
        type="button"
        onClick={onReessayer}
        className="rounded-lg bg-red-600 px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-red-700"
      >
        {t("chatRetry")}
      </button>
    </div>
  );
}

// Message quand il n'y a rien à afficher.
export function EtatVide({ texte }: { texte: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-(--admin-texte-doux)">
      <IconeDossier className="h-7 w-7 opacity-40" />
      <p className="text-[14px]">{texte}</p>
    </div>
  );
}
