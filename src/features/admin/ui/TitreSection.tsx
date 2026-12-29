// Titre d'une section (ex : « Activité récente ») : 17px demi-gras, avec son icône verte.

import type { ComponentType } from "react";

type Props = {
  Icone: ComponentType<{ className?: string }>;
  titre: string;
};

export default function TitreSection({ Icone, titre }: Props) {
  return (
    <h2 className="flex items-center gap-2 text-[16px] font-semibold text-(--admin-texte) md:text-[17px]">
      <Icone className="h-5 w-5 text-(--admin-accent)" />
      {titre}
    </h2>
  );
}
