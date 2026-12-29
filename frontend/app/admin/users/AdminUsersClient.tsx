"use client";

// Page /admin/users : liste des utilisateurs (table profiles) avec une recherche.
// Données simulées (noms fictifs, adresses example.com) venant de components/admin/services.ts.

import { useState } from "react";
import { Chargement, ErreurChargement, EtatVide } from "@/components/admin/EtatsChargement";
import { initiales, libellesRole } from "@/components/admin/format";
import { IconeRecherche, IconeUtilisateurs } from "@/components/admin/Icones";
import { getProfils, type RoleProfil } from "@/components/admin/services";
import { classeCarte, classeChamp } from "@/components/admin/theme";
import TitreSection from "@/components/admin/TitreSection";
import { useDonnees } from "@/components/admin/useDonnees";

export default function Page() {
  const { donnees: profils, erreur, chargement, recharger } = useDonnees(getProfils);
  const [recherche, setRecherche] = useState("");

  // On garde les utilisateurs dont le nom ou l'email contient le texte recherché.
  const texte = recherche.trim().toLowerCase();
  const profilsFiltres = (profils ?? []).filter(
    (p) => p.full_name.toLowerCase().includes(texte) || p.email.toLowerCase().includes(texte)
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[20px] leading-tight font-bold md:text-[22px]">Utilisateurs</h1>
        <p className="mt-0.5 text-[14px] text-(--admin-texte-doux)">Comptes ayant accès à SupNum Assistant IA.</p>
      </div>

      <section className={classeCarte}>
        <div className="mb-3">
          <TitreSection Icone={IconeUtilisateurs} titre="Liste des utilisateurs" />
        </div>

        {/* Recherche */}
        <label className="relative mb-3 block">
          <span className="sr-only">Rechercher</span>
          <IconeRecherche className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-(--admin-texte-doux)" />
          <input
            type="search"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder="Rechercher par nom ou email…"
            className={`${classeChamp} pl-9`}
          />
        </label>

        {erreur ? (
          <ErreurChargement message={erreur} onReessayer={recharger} />
        ) : chargement || !profils ? (
          <Chargement texte="Chargement des utilisateurs…" />
        ) : profils.length === 0 ? (
          <EtatVide texte="Aucun utilisateur inscrit pour le moment." />
        ) : profilsFiltres.length === 0 ? (
          <EtatVide texte={`Aucun utilisateur trouvé pour « ${recherche.trim()} ».`} />
        ) : (
          <>
            {/* ORDINATEUR : tableau */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-[14px]">
                <thead>
                  <tr className="bg-(--admin-entete-tableau)">
                    <th className="rounded-l-lg px-3 py-2 text-[13px] font-semibold">Nom</th>
                    <th className="px-3 py-2 text-[13px] font-semibold">Email</th>
                    <th className="rounded-r-lg px-3 py-2 text-[13px] font-semibold">Rôle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--admin-bordure)">
                  {profilsFiltres.map((p) => (
                    <tr key={p.id} className="h-11">
                      <td className="px-3 py-1.5">
                        <div className="flex items-center gap-2.5">
                          <Avatar nom={p.full_name} />
                          <span className="font-medium">{p.full_name}</span>
                        </div>
                      </td>
                      <td className="px-3 py-1.5 text-(--admin-texte-doux)">{p.email}</td>
                      <td className="px-3 py-1.5">
                        <BadgeRole role={p.role} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* TÉLÉPHONE : une carte par utilisateur */}
            <ul className="space-y-2.5 md:hidden">
              {profilsFiltres.map((p) => (
                <li key={p.id} className="flex items-center gap-3 rounded-xl border border-(--admin-bordure) p-3">
                  <Avatar nom={p.full_name} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-medium">{p.full_name}</p>
                    <p className="text-[12px] break-all text-(--admin-texte-doux)">{p.email}</p>
                  </div>
                  <BadgeRole role={p.role} />
                </li>
              ))}
            </ul>

            <p className="mt-3 text-[12px] text-(--admin-texte-doux)">
              {profilsFiltres.length} utilisateur(s) sur {profils.length}
            </p>
          </>
        )}
      </section>
    </div>
  );
}

// Rond avec les initiales de l'utilisateur.
function Avatar({ nom }: { nom: string }) {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-(--admin-primaire-clair) text-[12px] font-semibold text-(--admin-accent-fonce)">
      {initiales(nom)}
    </span>
  );
}

// Étiquette du rôle : vert foncé pour les administrateurs, bleu pour les étudiants.
function BadgeRole({ role }: { role: RoleProfil }) {
  const estAdmin = role === "admin";
  return (
    <span
      className={`inline-block shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
        estAdmin ? "bg-(--admin-primaire) text-white" : "bg-(--admin-bleu-clair) text-blue-800"
      }`}
    >
      {libellesRole[role]}
    </span>
  );
}
