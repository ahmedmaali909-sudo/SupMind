"use client";
import { useState } from "react";
import Image from "next/image";
import { Search, ShieldCheck, Users as UsersIcon } from "lucide-react";
import type { AdminUser, PageResult } from "@/src/backend/admin/types";
import { useAdminData } from "./api";
import { Empty, Notice, PageHeader, Pager, Skeleton, dateLabel } from "./UI";

export default function Users() {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page), pageSize: "20", ...(query ? { search: query } : {}), ...(role ? { role } : {}) });
  const { data, loading, error, refresh } = useAdminData<PageResult<AdminUser>>(`/api/admin/users?${params}`);
  return <>
    <PageHeader eyebrow="Communauté" title="Utilisateurs" description="Consultez les profils enregistrés. La gestion des utilisateurs est en lecture seule pendant cette phase." refresh={refresh} loading={loading} />
    {error && <Notice error message={error} />}
    <section className="dev-panel overflow-hidden">
      <div className="dev-section-heading flex flex-wrap items-center gap-3 border-b p-5">
        <form className="flex min-w-0 flex-1 gap-2" onSubmit={event => { event.preventDefault(); setQuery(search.trim()); setPage(1); }}>
          <label className="relative min-w-0 flex-1"><span className="sr-only">Rechercher un nom</span><Search size={17} className="dev-muted absolute top-3 left-3" /><input className="dev-input w-full pl-10" value={search} onChange={event => setSearch(event.target.value)} maxLength={100} placeholder="Rechercher par nom…" /></label>
          <button className="dev-button-secondary">Rechercher</button>
        </form>
        <label><span className="sr-only">Filtrer par rôle</span><select className="dev-input" value={role} onChange={event => { setRole(event.target.value); setPage(1); }}><option value="">Tous les rôles</option><option value="student">Étudiants</option><option value="admin">Administrateurs</option></select></label>
      </div>
      {loading ? <Skeleton /> : error ? <Empty title="Données indisponibles" detail="Corrigez l’erreur affichée puis actualisez cette page." /> : !data?.data.length ? <Empty title="Aucun profil trouvé" detail="Ajustez votre recherche ou le filtre de rôle." /> : <>
        <div className="overflow-x-auto"><table className="dev-table"><thead><tr><th>Utilisateur</th><th>Rôle</th><th>Date de création</th></tr></thead><tbody>
          {data.data.map(user => <tr key={user.id}><td><div className="flex items-center gap-3">{user.avatarUrl ? <Image src={user.avatarUrl} alt="" width={40} height={40} unoptimized referrerPolicy="no-referrer" className="size-10 rounded-full object-cover" />
            : <span className="dev-avatar flex size-10 items-center justify-center rounded-full font-semibold">{(user.fullName || "U").slice(0,1).toUpperCase()}</span>}
            <div><p className="font-medium">{user.fullName || "Nom non renseigné"}</p><p className="dev-muted mt-1 text-xs">Profil SupMind</p></div></div></td>
            <td><span className={`dev-role inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${user.role === "admin" ? "dev-role-admin" : ""}`}>{user.role === "admin" ? <ShieldCheck size={13} /> : <UsersIcon size={13} />}{user.role === "admin" ? "Administrateur" : "Étudiant"}</span></td>
            <td className="dev-muted whitespace-nowrap">{dateLabel(user.createdAt)}</td></tr>)}
        </tbody></table></div><Pager value={data.pagination} onPage={setPage} />
      </>}
    </section>
  </>;
}
