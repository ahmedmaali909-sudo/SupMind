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
import { useI18n } from "@/lib/i18n";

export default function Page() {
  const { t, locale } = useI18n();
  const [recherche, setRecherche] = useState("");
  const [filterRole,setRole] = useState("");
  const [selectedUser, setSelectedUser] = useState<DirectoryUser | null>(null);
  const [promoting, setPromoting] = useState(false);
  const [promotionError, setPromotionError] = useState("");
  const [query, setQuery] = useState({ search: "", filterRole:"", page: 1 });
  useEffect(() => {
    const timer = setTimeout(() => setQuery({ search: recherche.trim(), filterRole, page: 1 }), 300);
    return () => clearTimeout(timer);
  }, [recherche,filterRole]);
  const charger = useCallback((signal: AbortSignal) =>
    adminFetch<PageResult<DirectoryUser>>("/api/admin/users", { method: "POST", body: query, signal }), [query]);
  const { donnees: data, erreur, chargement, recharger } = useDonnees(charger);
  const profils = data?.data;

  function closeConfirmation() {
    if (promoting) return;
    setSelectedUser(null);
    setPromotionError("");
  }

  async function confirmPromotion() {
    if (!selectedUser || promoting) return;
    setPromoting(true);
    setPromotionError("");
    try {
      await adminFetch(`/api/admin/users/${selectedUser.id}/promote`, { method: "POST" });
      setSelectedUser(null);
      recharger();
    } catch {
      setPromotionError(t("adminPromoteError"));
      recharger();
    } finally {
      setPromoting(false);
    }
  }

  function promotionButton(user: DirectoryUser) {
    return user.role === "student" ? (
      <button type="button" onClick={() => { setSelectedUser(user); setPromotionError(""); }}
        className="rounded-lg border border-(--admin-bordure) px-3 py-1.5 text-xs font-semibold text-(--admin-accent-fonce) hover:bg-(--admin-primaire-clair)">
        {t("adminPromote")}
      </button>
    ) : null;
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[20px] leading-tight font-bold md:text-[22px]">{t("adminUsersTitle")}</h1>
        <p className="mt-0.5 text-[14px] text-(--admin-texte-doux)">{t("adminUsersSubtitle")}</p>
      </div>

      <section className={classeCarte}>
        <div className="mb-3">
          <button onClick={recharger} className="text-sm text-(--admin-accent-fonce)">{t("adminRefresh")}</button>
          <TitreSection Icone={IconeUtilisateurs} titre={t("adminUsersList")} />
        </div>

        <select aria-label={t("Filtrer par rôle")} value={filterRole} onChange={e=>setRole(e.target.value)} className={classeChamp+" mb-2 sm:max-w-48"}>
          <option value="">{t("adminAllRoles")}</option><option value="student">{t("adminStudents")}</option><option value="admin">{t("adminAdmins")}</option>
        </select>
        <label className="relative mb-3 block">
          <span className="sr-only">{t("adminSearch")}</span>
          <IconeRecherche className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-(--admin-texte-doux)" />
          <input
            type="search" maxLength={100}
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder={t("adminSearchUsers")}
            className={`${classeChamp} pl-9`}
          />
        </label>

        {erreur ? (
          <ErreurChargement message={erreur} onReessayer={recharger} />
        ) : chargement || !data || !profils ? (
          <Chargement texte={t("adminLoadingUsers")} />
        ) : profils.length === 0 && !query.search && !query.filterRole ? (
          <EtatVide texte={t("adminNoUsers")} />
        ) : profils.length === 0 ? (
          <EtatVide texte={`Aucun utilisateur trouvé pour « ${recherche.trim()} ».`} />
        ) : (
          <>
            {/* ORDINATEUR : tableau */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-[14px]">
                <thead>
                  <tr className="bg-(--admin-entete-tableau)">
                    <th className="rounded-l-lg px-3 py-2 text-[13px] font-semibold">{t("adminName")}</th>
                    <th className="px-3 py-2 text-[13px] font-semibold">{t("adminEmail")}</th>
                    <th className="px-3 py-2 text-[13px]">{t("adminRegistered")}</th>
                    <th className="px-3 py-2 text-[13px] font-semibold">{t("adminRole")}</th>
                    <th className="rounded-r-lg px-3 py-2 text-[13px] font-semibold">{t("Actions")}</th>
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
                      <td className="px-3">{new Date(p.createdAt).toLocaleDateString(locale === "ar" ? "ar-MA" : locale === "en" ? "en-US" : "fr-FR")}</td>
                      <td className="px-3 py-1.5">
                        <BadgeRole role={p.role} />
                      </td>
                      <td className="px-3 py-1.5">{promotionButton(p)}</td>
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
                    <p className="text-xs">{t("adminRegistered")} · {new Date(p.createdAt).toLocaleDateString(locale === "ar" ? "ar-MA" : locale === "en" ? "en-US" : "fr-FR")}</p>
                    <p className="text-[12px] break-all text-(--admin-texte-doux)">{p.email ?? "Indisponible"}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <BadgeRole role={p.role} />
                    {promotionButton(p)}
                  </div>
                </li>
              ))}
            </ul>

            <div className="mt-3 flex flex-wrap items-center gap-3 text-[12px] text-(--admin-texte-doux)">
              {data.pagination.total} {t("utilisateur(s)")}
              {data.pagination.totalPages > 1 && <>
                <button disabled={query.page <= 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>{t("adminPrevious")}</button>
                {query.page} / {data.pagination.totalPages}
                <button disabled={query.page >= data.pagination.totalPages} onClick={() => setQuery({ ...query, page: query.page + 1 })}>{t("adminNext")}</button>
              </>}
            </div>
          </>
        )}
      </section>
      {selectedUser && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4" onKeyDown={event => {
          if (event.key === "Escape") closeConfirmation();
        }}>
          <div role="dialog" aria-modal="true" aria-labelledby="promote-title" aria-describedby="promote-description"
            className="w-full max-w-md rounded-2xl border border-(--admin-bordure) bg-(--admin-carte) p-5 text-(--admin-texte) shadow-2xl">
            <h2 id="promote-title" className="text-lg font-semibold">{t("adminPromoteTitle")}</h2>
            <p id="promote-description" className="mt-3 text-sm leading-6 text-(--admin-texte-doux)">
              {t("adminPromoteConfirm").replace("{name}", selectedUser.fullName || selectedUser.email || selectedUser.id)}
            </p>
            {promotionError && <p role="alert" className="mt-3 text-sm text-red-300">{promotionError}</p>}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" autoFocus onClick={closeConfirmation} disabled={promoting}
                className="rounded-lg border border-(--admin-bordure) px-4 py-2 text-sm hover:bg-white/5 disabled:opacity-60">
                {t("Annuler")}
              </button>
              <button type="button" onClick={confirmPromotion} disabled={promoting}
                className="rounded-lg bg-(--admin-primaire) px-4 py-2 text-sm font-semibold text-white hover:bg-(--admin-primaire-fonce) disabled:opacity-60">
                {promoting ? t("adminPromoting") : t("adminPromote")}
              </button>
            </div>
          </div>
        </div>
      )}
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
  const { t } = useI18n();
  const estAdmin = role === "admin";
  return (
    <span
      className={`inline-block shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
        estAdmin ? "bg-(--admin-primaire) text-white" : "bg-(--admin-bleu-clair) text-blue-800"
      }`}
    >
      {t(libellesRole[role])}
    </span>
  );
}
