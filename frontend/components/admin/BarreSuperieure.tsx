"use client";

// Barre du haut (compacte) : bouton du menu (téléphone), étiquette « Données simulées »,
// cloche des notifications et menu du profil.

import { useState } from "react";
import { useAdmin } from "./AdminContext";
import { initiales } from "./format";
import { IconeChevronBas, IconeMenu } from "./Icones";
import Notifications from "./Notifications";

export default function BarreSuperieure({ onOuvrirMenu }: { onOuvrirMenu: () => void }) {
  const { profil, afficherMessage } = useAdmin();
  const [menuProfilOuvert, setMenuProfilOuvert] = useState(false);

  const nom = profil?.full_name ?? "…";

  // Actions du menu du profil : pas encore disponibles (gérées plus tard par l'équipe auth).
  function fonctionAVenir(texte: string) {
    setMenuProfilOuvert(false);
    afficherMessage({ type: "info", texte });
  }

  return (
    <header className="flex items-center justify-between gap-3 px-4 py-2.5 md:px-5">
      <div className="flex items-center gap-2">
        {/* Bouton ☰ : ouvre le menu sur téléphone */}
        <button
          type="button"
          onClick={onOuvrirMenu}
          aria-label="Ouvrir le menu"
          className="rounded-lg p-1.5 text-(--admin-texte) hover:bg-black/5 md:hidden"
        >
          <IconeMenu className="h-6 w-6" />
        </button>

        {/* Rappel : rien n'est encore connecté au backend */}
        <span className="rounded-full border border-dashed border-(--admin-accent-fonce) bg-white px-2.5 py-0.5 text-[12px] font-semibold text-(--admin-accent-fonce)">
          Données simulées
        </span>
      </div>

      <div className="flex items-center gap-2 md:gap-4">
        <Notifications />

        <span className="hidden h-8 w-px bg-slate-300 sm:block" />

        {/* Profil */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuProfilOuvert(!menuProfilOuvert)}
            aria-expanded={menuProfilOuvert}
            aria-label="Menu du profil"
            className="flex items-center gap-2.5 rounded-xl p-1 text-left hover:bg-black/5"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-(--admin-primaire) text-[13px] font-semibold text-white">
              {profil ? initiales(nom) : ""}
            </span>
            {/* Nom et rôle : cachés sur téléphone pour gagner de la place */}
            <span className="hidden leading-tight sm:block">
              <span className="block text-[14px] font-semibold text-(--admin-texte)">{nom}</span>
              <span className="block text-[12px] text-(--admin-texte-doux)">Professeur / Admin</span>
            </span>
            <IconeChevronBas className="hidden h-4 w-4 text-(--admin-texte) sm:block" />
          </button>

          {menuProfilOuvert && (
            <>
              <button
                type="button"
                aria-label="Fermer le menu du profil"
                className="fixed inset-0 z-40 cursor-default"
                onClick={() => setMenuProfilOuvert(false)}
              />
              <div className="absolute right-0 z-50 mt-2 w-48 overflow-hidden rounded-xl border border-(--admin-bordure) bg-white py-1 shadow-xl">
                <button
                  type="button"
                  onClick={() => fonctionAVenir("Mon profil : fonction à venir.")}
                  className="block w-full px-4 py-2 text-left text-[14px] text-(--admin-texte) hover:bg-(--admin-fond)"
                >
                  Mon profil
                </button>
                <button
                  type="button"
                  onClick={() => fonctionAVenir("Déconnexion : fonction à venir (gérée par l'équipe auth).")}
                  className="block w-full px-4 py-2 text-left text-[14px] text-red-700 hover:bg-red-50"
                >
                  Se déconnecter
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
