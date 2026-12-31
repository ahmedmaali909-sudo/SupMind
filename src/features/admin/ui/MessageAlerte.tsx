
import { useI18n } from "@/lib/i18n";
// Message affiché après une action : succès (vert), erreur (rouge) ou information (bleu).
// Il apparaît en bas de l'écran, par-dessus la page.

import { IconeAlerte, IconeFermer, IconeInfo, IconeValide } from "./Icones";

export type Message = {
  type: "succes" | "erreur" | "info";
  texte: string;
};

type Props = {
  message: Message;
  onFermer: () => void;
};

// Couleurs et icône selon le type de message.
const styles = {
  succes: { classe: "border-green-200 bg-green-50 text-green-800", Icone: IconeValide },
  erreur: { classe: "border-red-200 bg-red-50 text-red-800", Icone: IconeAlerte },
  info: { classe: "border-sky-200 bg-sky-50 text-sky-900", Icone: IconeInfo },
};

export default function MessageAlerte({ message, onFermer }: Props) {
  const { t } = useI18n();
  const { classe, Icone } = styles[message.type];

  return (
    <div
      // role="alert" ou "status" : les lecteurs d'écran annoncent le message
      role={message.type === "erreur" ? "alert" : "status"}
      className={`flex items-start gap-2.5 rounded-xl border p-3 text-[14px] shadow-lg ${classe}`}
    >
      <Icone className="mt-0.5 h-5 w-5 shrink-0" />
      <p className="flex-1">{message.texte}</p>
      <button type="button" onClick={onFermer} aria-label={t("Fermer le message")} className="shrink-0 rounded p-0.5 hover:bg-black/5">
        <IconeFermer className="h-4 w-4" />
      </button>
    </div>
  );
}
