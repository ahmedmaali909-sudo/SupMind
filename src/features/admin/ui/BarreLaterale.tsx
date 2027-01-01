"use client";

// Menu de gauche permanent, violet, 230px de large.
// Sur ordinateur : toujours visible. Sur téléphone : il glisse depuis la gauche quand on ouvre le menu.

import Brand from "@/features/home/ui/Brand";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAdmin } from "./AdminContext";
import { libellesRole } from "./format";
import {
  IconeAccueil,
  IconeBulle,
  IconeBatiment,
  IconeBouclier,
  IconeDocument,
  IconeFermer,
  IconeUtilisateurs,
} from "./Icones";
import { couleurs } from "./theme";
import { useI18n } from "@/lib/i18n";

// Les 3 liens du menu.
type Props = {
  ouverte: boolean; // Menu ouvert sur téléphone ?
  onFermer: () => void;
};

export default function BarreLaterale({ ouverte, onFermer }: Props) {
  const cheminActuel = usePathname();
  const { profil } = useAdmin();
  const { t } = useI18n();
  const liens = [
    { href: "/admin", texte: t("adminDashboard"), Icone: IconeAccueil },
    { href: "/admin/documents", texte: t("adminDocuments"), Icone: IconeDocument },
    { href: "/admin/users", texte: t("adminUsers"), Icone: IconeUtilisateurs },
    { href: "/chatbot", texte: t("footerAssistant"), Icone: IconeBulle },
  ];

  return (
    <aside
      className={`fixed inset-y-0 start-0 z-50 flex w-[230px] flex-col border-e border-[#32294f] bg-linear-to-b from-(--admin-barre) to-(--admin-barre-bas) text-white transition-transform duration-200 md:sticky md:top-0 md:h-screen md:shrink-0 md:translate-x-0 ${
        ouverte ? "translate-x-0" : "max-md:ltr:-translate-x-full max-md:rtl:translate-x-full"
      }`}
    >
      {/* Bouton pour fermer le menu (téléphone seulement) */}
      <button
        type="button"
        onClick={onFermer}
        aria-label={t("adminCloseMenu")}
        className="absolute top-3 right-3 rounded-lg p-1.5 text-white/80 hover:bg-white/10 md:hidden"
      >
        <IconeFermer className="h-5 w-5" />
      </button>

      {/* Logo */}
      <div className="mx-4 flex flex-col items-center border-b border-white/15 pt-5 pb-4 text-center">
        <Brand />
        <p className="text-[14px] leading-tight text-white/80">{t("footerAssistant")}</p>
      </div>

      {/* Liens */}
      <nav aria-label={t("adminMenu")} className="mt-4">
        <ul className="space-y-1 px-2.5">
          {liens.map(({ href, texte, Icone }) => {
            // /admin doit être exact ; les autres pages peuvent avoir des sous-adresses.
            const actif = href === "/admin" ? cheminActuel === href : cheminActuel.startsWith(href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  onClick={onFermer}
                  aria-current={actif ? "page" : undefined}
                  // whitespace-nowrap : « Gestion des documents » tient sur une seule ligne
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[14px] font-medium whitespace-nowrap ${
                    actif ? "bg-(--admin-menu-actif) text-white shadow-sm" : "text-white/85 hover:bg-(--admin-menu-actif)"
                  }`}
                >
                  {/* Les lignes de l'icône document prennent la couleur du fond, pour rester visibles */}
                  <Icone className="h-5 w-5 shrink-0" couleurTrou={actif ? couleurs.menuActif : couleurs.barre} />
                  {texte}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="mx-4 my-4 border-t border-white/15" />

      {/* Carte « Connecté » */}
      <div className="mx-3 flex items-center gap-2.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5">
        <IconeBouclier className="h-6 w-6 shrink-0 text-(--admin-logo)" />
        <div className="leading-tight">
          <p className="flex items-center gap-1.5 text-[12px] text-white/85">
            <span className="h-2 w-2 rounded-full bg-(--admin-logo)" />
            {t("adminConnected")}
          </p>
          <p className="text-[13px] font-semibold">{profil ? t(libellesRole[profil.role]) : "…"}</p>
        </div>
      </div>

      {/* Pied du menu */}
      <p className="mt-auto flex items-center gap-2 px-5 py-4 text-[12px] text-white/60">
        <IconeBatiment className="h-4 w-4" />
        SupMind AI
      </p>
    </aside>
  );
}
