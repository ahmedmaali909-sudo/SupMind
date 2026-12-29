"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, FileText, RefreshCw, X } from "lucide-react";
import type { AdminDocument, Pagination } from "@/src/backend/admin/types";

export const statusLabels = { pending: "En attente", processing: "En traitement", ready: "Prêt", failed: "Échec" };
export function StatusBadge({ status }: { status: AdminDocument["status"] }) {
  return <span className={`dev-status dev-status-${status} inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium`}><span className="size-1.5 rounded-full bg-current" />{statusLabels[status]}</span>;
}
export const dateLabel = (date: string) => new Date(date).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
export const fileSize = (bytes: number | null) => bytes === null ? "Non vérifiée" : bytes < 1024 ? `${bytes} o` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} Ko` : `${(bytes / 1024 / 1024).toFixed(1)} Mio`;
export function PageHeader({ eyebrow, title, description, refresh, loading, children }: {
  eyebrow: string; title: string; description: string; refresh: () => void; loading: boolean; children?: ReactNode;
}) {
  return <div className="mb-7 flex flex-wrap items-end justify-between gap-5"><div><p className="dev-accent mb-2 text-xs font-semibold tracking-[.15em] uppercase">{eyebrow}</p>
    <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1><p className="dev-muted mt-2 max-w-2xl text-sm leading-6">{description}</p></div>
    <div className="flex flex-wrap items-center gap-2">{children}<button className="dev-button-secondary inline-flex items-center gap-2" onClick={refresh} disabled={loading}><RefreshCw size={16} />Actualiser</button></div></div>;
}
export function Notice({ message, error = false, onClose }: { message: string; error?: boolean; onClose?: () => void }) {
  return <div className={`dev-notice mb-5 flex items-start justify-between gap-4 rounded-xl px-4 py-3 text-sm ${error ? "dev-notice-error" : "dev-notice-success"}`} role={error ? "alert" : "status"}>
    <span>{message}</span>{onClose && <button onClick={onClose} aria-label="Fermer la notification"><X size={16} /></button>}</div>;
}
export function Skeleton({ rows = 5 }: { rows?: number }) {
  return <div className="space-y-4 p-6" role="status" aria-label="Chargement des données"><span className="sr-only">Chargement…</span>{Array.from({ length: rows }, (_, index) => <div key={index} className="dev-skeleton h-11 rounded-lg" />)}</div>;
}
export function Empty({ title, detail }: { title: string; detail: string }) {
  return <div className="px-6 py-14 text-center"><span className="dev-avatar mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl"><FileText size={24} /></span>
    <p className="font-semibold">{title}</p><p className="dev-muted mx-auto mt-2 max-w-sm text-sm leading-6">{detail}</p></div>;
}
export function Pager({ value, onPage }: { value: Pagination; onPage: (page: number) => void }) {
  return <div className="dev-table-footer flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4 text-sm"><p className="dev-muted">{value.total} résultat{value.total > 1 ? "s" : ""} · Page {value.page} sur {Math.max(1, value.totalPages)}</p>
    <div className="flex gap-2"><button className="dev-icon" onClick={() => onPage(value.page - 1)} disabled={value.page <= 1} aria-label="Page précédente"><ChevronLeft size={18} /></button>
      <button className="dev-icon" onClick={() => onPage(value.page + 1)} disabled={value.page >= value.totalPages} aria-label="Page suivante"><ChevronRight size={18} /></button></div></div>;
}
export function Modal({ title, children, onClose, busy = false, wide = false }: { title: string; children: ReactNode; onClose: () => void; busy?: boolean; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const label = useId();
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  return <dialog ref={ref} aria-labelledby={label} className={`dev-modal ${wide ? "dev-modal-wide" : ""}`}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <div className="dev-modal-heading flex items-center justify-between gap-4 border-b px-6 py-5"><h2 id={label} className="text-lg font-semibold">{title}</h2>
      <button className="dev-icon" disabled={busy} onClick={onClose} aria-label="Fermer la fenêtre"><X size={18} /></button></div>
    <div className="p-6">{children}</div>
  </dialog>;
}
