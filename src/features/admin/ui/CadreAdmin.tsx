"use client";

// Cadre commun des pages admin : menu à gauche, barre en haut, contenu au centre.
// Il garde aussi l'état « menu ouvert » pour le téléphone.

import { useState, type ReactNode } from "react";
import { useAdminTheme } from "./useAdminTheme";
import "./dark.css";
import BarreLaterale from "./BarreLaterale";
import BarreSuperieure from "./BarreSuperieure";

export default function CadreAdmin({ children }: { children: ReactNode }) {
  const { dark,toggle } = useAdminTheme();
  const [menuOuvert, setMenuOuvert] = useState(false);

  return (
    <div data-admin-dark={dark} className="min-h-screen bg-(--admin-fond) text-(--admin-texte) md:flex">
      {/* Fond sombre derrière le menu ouvert (téléphone) : un clic le ferme */}
      {menuOuvert && (
        <button
          type="button"
          aria-label="Fermer le menu"
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
          onClick={() => setMenuOuvert(false)}
        />
      )}

      <BarreLaterale ouverte={menuOuvert} onFermer={() => setMenuOuvert(false)} />

      <div className="flex min-w-0 flex-1 flex-col">
        <BarreSuperieure dark={dark} toggle={toggle} onOuvrirMenu={() => setMenuOuvert(true)} />
        {/* Même marge partout : 16px sur téléphone, 20px sur ordinateur */}
        <main className="flex-1 px-4 pb-5 text-[14px] md:px-5">{children}</main>
      </div>
    </div>
  );
}
