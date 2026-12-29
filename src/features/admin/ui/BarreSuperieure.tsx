"use client";

import { Moon, Sun } from "lucide-react";
import { signOut } from "@/lib/auth/client";
import { useState } from "react";
import { useAdmin } from "./AdminContext";
import { initiales, libellesRole } from "./format";
import { IconeChevronBas, IconeMenu } from "./Icones";
import Notifications from "./Notifications";

export default function BarreSuperieure({ dark,toggle,onOuvrirMenu }: { dark:boolean; toggle:()=>void; onOuvrirMenu: () => void }) {
  const { profil, afficherMessage } = useAdmin();
  const [menuProfilOuvert, setMenuProfilOuvert] = useState(false);

  const nom = profil.full_name?.trim() || libellesRole[profil.role];
  const [deconnexion, setDeconnexion] = useState(false);

  async function quitter() {
    if (deconnexion) return;
    setDeconnexion(true);
    try {
      const result = await signOut();
      if (result.error) throw new Error();
      window.location.replace("/auth/login");
    } catch {
      setDeconnexion(false);
      afficherMessage({ type: "erreur", texte: "Déconnexion impossible. Réessayez." });
    }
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

        <span className="rounded-full border border-dashed border-(--admin-accent-fonce) bg-white px-2.5 py-0.5 text-[12px] font-semibold text-(--admin-accent-fonce)">
          Administration
        </span>
      </div>

      <div className="flex items-center gap-2 md:gap-4">
        <button type="button" onClick={toggle} aria-pressed={dark} aria-label={dark ? "Activer le thème clair" : "Activer le thème sombre"} className="rounded-full p-2">{dark ? <Sun size={19}/> : <Moon size={19}/>}</button>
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
              <span className="block text-[12px] text-(--admin-texte-doux)">{libellesRole[profil.role]}</span>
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
                  onClick={() => {
                    setMenuProfilOuvert(false);
                    afficherMessage({ type: "info", texte: nom + " · " + libellesRole[profil.role] });
                  }}
                  className="block w-full px-4 py-2 text-left text-[14px] text-(--admin-texte) hover:bg-(--admin-fond)"
                >
                  Mon profil
                </button>
                <button
                  type="button"
                  disabled={deconnexion}
                  onClick={quitter}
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
