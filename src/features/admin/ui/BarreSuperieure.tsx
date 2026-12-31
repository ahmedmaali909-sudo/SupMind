"use client";
import { useI18n } from "@/lib/i18n";


import { signOut } from "@/lib/auth/client";
import { useState } from "react";
import { useAdmin } from "./AdminContext";
import { initiales, libellesRole } from "./format";
import { IconeChevronBas, IconeMenu } from "./Icones";
import Notifications from "./Notifications";
import LanguageSwitcher from "@/features/home/ui/LanguageSwitcher";

export default function BarreSuperieure({ onOuvrirMenu }: { onOuvrirMenu: () => void }) {
  const { t } = useI18n();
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
          aria-label={t("chatOpenMenu")}
          className="rounded-lg p-1.5 text-(--admin-texte) hover:bg-black/5 md:hidden"
        >
          <IconeMenu className="h-6 w-6" />
        </button>

        <span className="rounded-full border border-dashed border-(--admin-accent-fonce) bg-white px-2.5 py-0.5 text-[12px] font-semibold text-(--admin-accent-fonce)">
          {t("Administration")}
        </span>
      </div>

      <div className="flex items-center gap-2 md:gap-4">
        <LanguageSwitcher className="text-(--admin-texte)" />
        <Notifications />

        <span className="hidden h-8 w-px bg-slate-300 sm:block" />

        {/* Profil */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuProfilOuvert(!menuProfilOuvert)}
            aria-expanded={menuProfilOuvert}
            aria-label={t("adminProfileMenu")}
            className="flex items-center gap-2.5 rounded-xl p-1 text-start hover:bg-black/5"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-(--admin-primaire) text-[13px] font-semibold text-white">
              {profil ? initiales(nom) : ""}
            </span>
            {/* Nom et rôle : cachés sur téléphone pour gagner de la place */}
            <span className="hidden leading-tight sm:block">
              <span className="block text-[14px] font-semibold text-(--admin-texte)">{nom}</span>
              <span className="block text-[12px] text-(--admin-texte-doux)">{t(libellesRole[profil.role])}</span>
            </span>
            <IconeChevronBas className="hidden h-4 w-4 text-(--admin-texte) sm:block" />
          </button>

          {menuProfilOuvert && (
            <>
              <button
                type="button"
                aria-label={t("Fermer le menu du profil")}
                className="fixed inset-0 z-40 cursor-default"
                onClick={() => setMenuProfilOuvert(false)}
              />
              <div className="absolute right-0 z-50 mt-2 w-48 overflow-hidden rounded-xl border border-(--admin-bordure) bg-(--admin-carte) py-1 text-(--admin-texte) shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setMenuProfilOuvert(false);
                    afficherMessage({ type: "info", texte: nom + " · " + libellesRole[profil.role] });
                  }}
                  className="block w-full px-4 py-2 text-start text-[14px] text-(--admin-texte) hover:bg-(--admin-fond)"
                >
                  {t("adminProfile")}
                </button>
                <button
                  type="button"
                  disabled={deconnexion}
                  onClick={quitter}
                  className="block w-full px-4 py-2 text-start text-[14px] text-red-700 hover:bg-red-50"
                >
                  {t("adminLogout")}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
