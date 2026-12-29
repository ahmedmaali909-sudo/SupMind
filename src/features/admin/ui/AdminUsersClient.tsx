"use client";

// Page /admin/users : liste des utilisateurs (table profiles) avec une recherche.

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { Chargement, ErreurChargement, EtatVide } from "@/features/admin/ui/EtatsChargement";
import { initiales, libellesRole } from "@/features/admin/ui/format";
import { IconeRecherche, IconeUtilisateurs } from "@/features/admin/ui/Icones";
import type { RoleProfil } from "@/features/admin/ui/services";
import { classeCarte, classeChamp } from "@/features/admin/ui/theme";
import TitreSection from "@/features/admin/ui/TitreSection";
import { useDonnees } from "@/features/admin/ui/useDonnees";
import { adminFetch } from "@/features/admin/services/admin-api";
import type { DirectoryUser, PageResult } from "@/server/admin/types";

export default function Page() {
  const [recherche, setRecherche] = useState("");
  const [filterRole,setRole] = useState("");
  const [query, setQuery] = useState({ search: "", filterRole:"", page: 1 });
  useEffect(() => {
    const timer = setTimeout(() => setQuery({ search: recherche.trim(), filterRole, page: 1 }), 300);
    return () => clearTimeout(timer);
  }, [recherche,filterRole]);
  const charger = useCallback((signal: AbortSignal) =>
    adminFetch<PageResult<DirectoryUser>>("/api/admin/users", { method: "POST", body: query, signal }), [query]);
  const { donnees: data, erreur, chargement, recharger } = useDonnees(charger);
  const profils = data?.data;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[20px] leading-tight font-bold md:text-[22px]">Utilisateurs</h1>
        <p className="mt-0.5 text-[14px] text-(--admin-texte-doux)">Comptes ayant accès à SupMind.</p>
      </div>

      <section className={classeCarte}>
        <div className="mb-3">
          <button onClick={recharger} className="text-sm text-(--admin-accent-fonce)">Actualiser</button>
          <TitreSection Icone={IconeUtilisateurs} titre="Liste des utilisateurs" />
        </div>

        <select aria-label="Filtrer par rôle" value={filterRole} onChange={e=>setRole(e.target.value)} className={classeChamp+" mb-2 sm:max-w-48"}>
          <option value="">Tous les rôles</option><option value="student">Étudiants</option><option value="admin">Administrateurs</option>
        </select>
        <label className="relative mb-3 block">
          <span className="sr-only">Rechercher</span>
          <IconeRecherche className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-(--admin-texte-doux)" />
          <input
            type="search" maxLength={100}
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder="Rechercher par nom ou e-mail…"
            className={`${classeChamp} pl-9`}
          />
        </label>

        {erreur ? (
          <ErreurChargement message={erreur} onReessayer={recharger} />
        ) : chargement || !data || !profils ? (
          <Chargement texte="Chargement des utilisateurs…" />
        ) : profils.length === 0 && !query.search && !query.filterRole ? (
          <EtatVide texte="Aucun utilisateur inscrit pour le moment." />
        ) : profils.length === 0 ? (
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
                    <th className="px-3 py-2 text-[13px]">Inscription</th>
                    <th className="rounded-r-lg px-3 py-2 text-[13px] font-semibold">Rôle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--admin-bordure)">
                  {profils.map((p) => (
                    <tr key={p.id} className="h-11">
                      <td className="px-3 py-1.5">
                        <div className="flex items-center gap-2.5">
                          <Avatar url={p.avatarUrl} nom={p.fullName || "Indisponible"} />
                          <span className="font-medium">{p.fullName || "Indisponible"}</span>
                        </div>
                      </td>
                      <td className="px-3 py-1.5 text-(--admin-texte-doux)">{p.email ?? "Indisponible"}</td>
                      <td className="px-3">{new Date(p.createdAt).toLocaleDateString("fr-FR")}</td>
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
              {profils.map((p) => (
                <li key={p.id} className="flex items-center gap-3 rounded-xl border border-(--admin-bordure) p-3">
                  <Avatar url={p.avatarUrl} nom={p.fullName || "Indisponible"} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-medium">{p.fullName || "Indisponible"}</p>
                    <p className="text-xs">Inscription · {new Date(p.createdAt).toLocaleDateString("fr-FR")}</p>
                    <p className="text-[12px] break-all text-(--admin-texte-doux)">{p.email ?? "Indisponible"}</p>
                  </div>
                  <BadgeRole role={p.role} />
                </li>
              ))}
            </ul>

            <div className="mt-3 flex flex-wrap items-center gap-3 text-[12px] text-(--admin-texte-doux)">
              {data.pagination.total} utilisateur(s)
              {data.pagination.totalPages > 1 && <>
                <button disabled={query.page <= 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>Précédent</button>
                {query.page} / {data.pagination.totalPages}
                <button disabled={query.page >= data.pagination.totalPages} onClick={() => setQuery({ ...query, page: query.page + 1 })}>Suivant</button>
              </>}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

// Rond avec les initiales de l'utilisateur.
function Avatar({ nom,url }: { nom: string;url:string|null }) {
  if (url) return <Image src={url} alt="" width={32} height={32} referrerPolicy="no-referrer" unoptimized className="h-8 w-8 rounded-full object-cover"/>;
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
