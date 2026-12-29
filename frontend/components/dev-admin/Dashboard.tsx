"use client";
import Link from "next/link";
import { ArrowUpRight, BookOpen, Files, MessagesSquare, ShieldCheck, Users } from "lucide-react";
import type { AdminStats } from "@/src/backend/admin/types";
import { useAdminData } from "./api";
import { Empty, Notice, PageHeader, Skeleton, StatusBadge, dateLabel } from "./UI";
import { useAdminIdentity } from "./DevAdminShell";

export default function Dashboard() {
  const { data, loading, error, refresh } = useAdminData<AdminStats>("/api/admin/stats");
  const admin = useAdminIdentity();
  const cards = data ? [
    { label: "Étudiants", value: data.students, icon: Users, detail: "Profils étudiants" },
    { label: "Administrateurs", value: data.administrators, icon: ShieldCheck, detail: "Profils administrateurs" },
    { label: "Documents", value: data.documents, icon: Files, detail: "Documents enregistrés" },
    { label: "Conversations", value: data.conversations, icon: MessagesSquare, detail: "Historique PostgreSQL" },
  ] : [];
  return <>
    <PageHeader eyebrow="Vue d'ensemble" title={`Bonjour${admin.fullName ? `, ${admin.fullName.split(" ")[0]}` : ""}`} description="Suivez les données réelles de SupMind et vérifiez votre backend d'administration." refresh={refresh} loading={loading} />
    {error && <Notice error message={error} />}
    {loading ? <div className="dev-panel"><Skeleton rows={4} /></div> : data && <>
      <div className="mb-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{cards.map(({ label, value, icon: Icon, detail }) => <section key={label} className="dev-panel p-5">
        <div className="mb-5 flex items-center justify-between"><p className="dev-muted text-sm font-medium">{label}</p><span className="dev-avatar rounded-xl p-2.5"><Icon size={19} /></span></div>
        <p className="text-3xl font-bold tracking-tight">{value.toLocaleString("fr-FR")}</p><p className="dev-muted mt-2 text-xs">{detail}</p>
      </section>)}</div>
      <div className="mb-7 grid gap-5 xl:grid-cols-[1fr_320px]">
        <section className="dev-panel overflow-hidden"><div className="dev-section-heading flex flex-wrap items-center justify-between gap-3 border-b px-6 py-5"><div><h2 className="font-semibold">Documents récents</h2><p className="dev-muted mt-1 text-xs">Les cinq derniers documents enregistrés</p></div>
          <Link href="/dev-admin/documents" className="dev-accent inline-flex items-center gap-1 text-sm font-medium">Tout voir<ArrowUpRight size={16} /></Link></div>
          {data.recentDocuments.length ? <div className="overflow-x-auto"><table className="dev-table"><thead><tr><th>Document</th><th>Statut</th><th>Ajout</th></tr></thead><tbody>
            {data.recentDocuments.map(document => <tr key={document.id}><td><div className="flex items-center gap-3"><span className="dev-avatar rounded-xl p-2"><BookOpen size={18} /></span><div><p className="max-w-64 truncate font-medium">{document.title}</p><p className="dev-muted mt-1 text-xs">{document.category || "Sans catégorie"}</p></div></div></td>
              <td><StatusBadge status={document.status} /></td><td className="dev-muted whitespace-nowrap">{dateLabel(document.createdAt)}</td></tr>)}
          </tbody></table></div> : <Empty title="Aucun document" detail="Ajoutez un premier PDF depuis la page Documents." />}
        </section>
        <section className="dev-panel p-6"><h2 className="mb-1 font-semibold">État des documents</h2><p className="dev-muted mb-6 text-xs">Statuts d’indexation enregistrés en base</p>
          <div className="space-y-5">{([ ["pending",data.pendingDocuments], ["processing",data.processingDocuments], ["ready",data.readyDocuments], ["failed",data.failedDocuments] ] as const).map(([status,count]) => <div key={status} className="flex items-center justify-between gap-3"><StatusBadge status={status} /><span className="text-lg font-semibold">{count}</span></div>)}</div>
          <p className="dev-muted dev-separator mt-6 border-t pt-5 text-xs leading-5">Les nouveaux PDF restent en attente. Aucun traitement IA ou indexage n’est lancé dans cette phase.</p>
        </section>
      </div>
    </>}
  </>;
}
