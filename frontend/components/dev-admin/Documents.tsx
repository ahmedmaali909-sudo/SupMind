"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CheckCheck, CircleX, CloudUpload, Eye, FileText, Pencil, Play, Search, Trash2, Upload, X } from "lucide-react";
import type { AdminDocument, CleanupResult, PageResult, PreviewResult, UploadResult } from "@/src/backend/admin/types";
import { MAX_PDF_BYTES } from "@/lib/storage/limits";
import { startPdfUpload, validateLocalPdf, PdfUploadError } from "@/lib/storage/upload";
import { adminFetch, errorMessage, useAdminData } from "./api";
import { useAdminIdentity } from "./DevAdminShell";
import { Empty, Modal, Notice, PageHeader, Pager, Skeleton, StatusBadge, dateLabel, fileSize, statusLabels } from "./UI";

const uploadLabels = { unverified: "À vérifier", awaiting_upload: "Envoi incomplet", validating: "Vérification en cours", uploaded: "PDF vérifié", failed: "Envoi refusé", deleting: "Suppression à reprendre" };
export default function Documents() {
  const admin = useAdminIdentity();
  const [search, setSearch] = useState(""), [query, setQuery] = useState(""), [status, setStatus] = useState("");
  const [categoryFilter, setCategoryFilter] = useState(""), [categoryQuery, setCategoryQuery] = useState("");
  const [page, setPage] = useState(1);
  const [file, setFile] = useState<File | null>(null), [title, setTitle] = useState(""), [category, setCategory] = useState("");
  const [dragging, setDragging] = useState(false), [uploading, setUploading] = useState(false);
  const [canCancel, setCanCancel] = useState(false);
  const [progress, setProgress] = useState<{ sent: number; total: number; verifying: boolean } | null>(null);
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminDocument | null>(null), [deleting, setDeleting] = useState<AdminDocument | null>(null);
  const [editTitle, setEditTitle] = useState(""), [editCategory, setEditCategory] = useState("");
  const [modalError, setModalError] = useState("");
  const [preview, setPreview] = useState<{ document: AdminDocument; value: PreviewResult } | null>(null);
  const [cleanupConfirm, setCleanupConfirm] = useState(false);
  const input = useRef<HTMLInputElement>(null), resumeInput = useRef<HTMLInputElement>(null);
  const resumeTarget = useRef<AdminDocument | null>(null);
  const task = useRef<ReturnType<typeof startPdfUpload> | null>(null);
  const uploadLock = useRef(false), mutationLock = useRef(false), mounted = useRef(true);
  const params = new URLSearchParams({ page: String(page), pageSize: "20", ...(query ? { search: query } : {}), ...(status ? { status } : {}), ...(categoryQuery ? { category: categoryQuery } : {}) });
  const { data, error, loading, refresh, refreshQuietly } = useAdminData<PageResult<AdminDocument>>(`/api/admin/documents?${params}`);
  const processing = data?.data.some(document => document.status === "processing");
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(refreshQuietly, 5000);
    return () => clearInterval(timer);
  }, [processing, refreshQuietly]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; void task.current?.cancel(); }; }, []);

  function chooseFile(candidate?: File) {
    if (uploadLock.current || !candidate) return;
    if (candidate.size > MAX_PDF_BYTES || !/\.pdf$/i.test(candidate.name)) { setNotice({ error: true, message: "Choisissez un PDF de 20 Mio maximum." }); return; }
    setFile(candidate); setTitle(current => current || candidate.name.replace(/\.pdf$/i, ""));
  }
  async function uploadFile(candidate: File, existing?: AdminDocument) {
    if (uploadLock.current || mutationLock.current) return;
    uploadLock.current = true; setUploading(true); setNotice(null); setProgress({ sent: 0, total: candidate.size, verifying: false });
    let started = false;
    try {
      await validateLocalPdf(candidate);
      if (!mounted.current) return;
      const result = existing
        ? await adminFetch<UploadResult>(`/api/admin/documents/${existing.id}/upload`, { method: "POST" })
        : await adminFetch<UploadResult>("/api/admin/documents", { method: "POST", body: { title, category: category.trim() || null,
          fileName: candidate.name, fileSize: candidate.size, contentType: "application/pdf" } });
      if (!mounted.current) return;
      refresh();
      const running = startPdfUpload(candidate, result.upload, admin.id, (sent, total) => {
        if (mounted.current) setProgress({ sent, total, verifying: false });
      });
      task.current = running; started = true; setCanCancel(true);
      await running.completion;
      if (!mounted.current) return;
      setCanCancel(false); setProgress({ sent: candidate.size, total: candidate.size, verifying: true });
      await adminFetch<AdminDocument>(`/api/admin/documents/${result.document.id}/complete`, { method: "POST" });
      if (!mounted.current) return;
      setNotice({ error: false, message: "PDF reçu et vérifié. Son statut d'indexation reste « En attente »." });
      if (!existing) { setFile(null); setTitle(""); setCategory(""); if (input.current) input.current.value = ""; }
    } catch (failure) {
      if (mounted.current) setNotice({ error: !(failure instanceof PdfUploadError && failure.code === "UPLOAD_CANCELLED"), message: errorMessage(failure) });
    } finally {
      task.current = null; uploadLock.current = false;
      if (mounted.current) { setUploading(false); setCanCancel(false); setProgress(null); refresh(); }
      if (!started && resumeInput.current) resumeInput.current.value = "";
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) { setNotice({ error: true, message: "Sélectionnez un PDF." }); return; }
    void uploadFile(file);
  }
  async function action(id: string, operation: () => Promise<void>) {
    if (mutationLock.current || uploadLock.current) return;
    mutationLock.current = true; setBusy(id); setModalError("");
    try { await operation(); }
    catch (failure) { if (mounted.current) { setModalError(errorMessage(failure)); setNotice({ error: true, message: errorMessage(failure) }); } }
    finally { mutationLock.current = false; if (mounted.current) setBusy(null); }
  }
  async function verify(document: AdminDocument) {
    await action(document.id, async () => {
      await adminFetch(`/api/admin/documents/${document.id}/complete`, { method: "POST" });
      if (mounted.current) { setNotice({ error: false, message: "Le PDF a été vérifié. Aucun indexage n'a été lancé." }); refresh(); }
    });
  }
  async function openPreview(document: AdminDocument) {
    await action(document.id, async () => {
      const value = await adminFetch<PreviewResult>(`/api/admin/documents/${document.id}/preview`, { method: "POST" });
      if (mounted.current) setPreview({ document, value });
    });
  }
  async function indexDocument(document: AdminDocument) {
    await action(document.id, async () => {
      const result = await adminFetch<{ outcome: string }>(`/api/admin/documents/${document.id}/process`, { method: "POST" });
      if (mounted.current) {
        setNotice({ error: false, message: result.outcome === "ready" ? "Ce document possède déjà un index valide."
          : "Indexation planifiée. Le worker doit être démarré ; le statut sera actualisé depuis la base." });
        refreshQuietly();
      }
    });
  }
  const blocked = uploading || busy !== null;
  const percent = progress ? Math.min(100, Math.round(progress.sent / Math.max(1, progress.total) * 100)) : 0;
  return <>
    <PageHeader eyebrow="Base documentaire" title="Documents" description="Ajoutez et gérez les PDF officiels. Les transferts sont directs vers Storage et restent distincts de l'indexation." refresh={refresh} loading={loading}>
      <button className="dev-button-secondary inline-flex items-center gap-2" disabled={blocked} onClick={() => { setModalError(""); setCleanupConfirm(true); }}><Trash2 size={15} />Nettoyer les envois expirés</button>
    </PageHeader>
    {notice && <Notice message={notice.message} error={notice.error} onClose={() => setNotice(null)} />}
    {error && <Notice error message={error} />}
    <section className="dev-panel mb-7 p-5 sm:p-6">
      <div className="mb-5 flex items-center gap-3"><span className="dev-avatar rounded-xl p-2.5"><CloudUpload size={21} /></span><div><h2 className="font-semibold">Ajouter un document</h2><p className="dev-muted mt-1 text-xs">PDF uniquement · 20 Mio maximum · Envoi reprenable</p></div></div>
      <form onSubmit={submit} className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        <div className={`dev-drop relative flex min-h-48 flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center ${dragging ? "dev-drop-active" : ""}`}
          onDragOver={event => { event.preventDefault(); if (!blocked) setDragging(true); }} onDragLeave={() => setDragging(false)}
          onDrop={event => { event.preventDefault(); setDragging(false); if (!blocked) chooseFile(event.dataTransfer.files[0]); }}>
          <Upload size={27} className="dev-accent mb-3" /><p className="text-sm font-semibold">Glissez votre PDF ici</p><p className="dev-muted mt-1 text-xs">ou sélectionnez un fichier depuis votre appareil</p>
          <label className={`dev-button-secondary mt-4 cursor-pointer ${blocked ? "pointer-events-none opacity-50" : ""}`}>Choisir un fichier
            <input ref={input} type="file" accept="application/pdf,.pdf" className="sr-only" disabled={blocked} onChange={event => chooseFile(event.target.files?.[0])} /></label>
          {file && <div className="dev-note mt-4 flex w-full min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-left"><FileText size={16} className="shrink-0" /><span className="min-w-0 flex-1 truncate text-xs font-medium">{file.name}</span><span className="dev-muted shrink-0 text-xs">{fileSize(file.size)}</span>
            <button type="button" disabled={blocked} onClick={() => { setFile(null); if (input.current) input.current.value = ""; }} aria-label="Retirer le fichier"><X size={15} /></button></div>}
        </div>
        <div className="space-y-4"><label className="block text-sm font-medium">Titre du document<input className="dev-input mt-2 w-full" required maxLength={200} disabled={blocked} value={title} onChange={event => setTitle(event.target.value)} placeholder="Ex. Règlement des études" /></label>
          <label className="block text-sm font-medium">Catégorie <span className="dev-muted font-normal">(facultatif)</span><input className="dev-input mt-2 w-full" maxLength={80} disabled={blocked} value={category} onChange={event => setCategory(event.target.value)} placeholder="Ex. Scolarité" /></label>
          <div className="flex flex-wrap items-center gap-3 pt-1"><button className="dev-button inline-flex items-center gap-2" disabled={blocked || !file}><CloudUpload size={17} />{uploading ? "Envoi en cours…" : "Envoyer le PDF"}</button>
            {canCancel && <button type="button" className="dev-button-secondary inline-flex items-center gap-2" onClick={() => void task.current?.cancel()}><CircleX size={16} />Annuler</button>}</div>
          <p className="dev-muted text-xs leading-5">Le serveur vérifie la taille réelle et la signature du PDF avant d’autoriser son aperçu.</p>
        </div>
      </form>
      {progress && <div className="dev-note mt-5 rounded-xl p-4" role="status"><div className="mb-2 flex justify-between gap-3 text-xs font-medium"><span>{progress.verifying ? "Vérification du PDF par le serveur…" : "Transfert vers Supabase Storage"}</span><span>{percent} %</span></div>
        <div className="dev-progress-track h-2 overflow-hidden rounded-full" role="progressbar" aria-label="Progression de l'envoi" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><div className="dev-progress-fill h-full rounded-full" style={{ width: `${percent}%` }} /></div>
        <p className="dev-muted mt-2 text-xs">{fileSize(progress.sent)} / {fileSize(progress.total)}</p></div>}
    </section>
    <section className="dev-panel overflow-hidden">
      <form className="dev-section-heading flex flex-wrap items-center gap-3 border-b p-5" onSubmit={event => { event.preventDefault(); setQuery(search.trim()); setCategoryQuery(categoryFilter.trim()); setPage(1); }}>
        <label className="relative min-w-48 flex-1"><span className="sr-only">Rechercher un titre</span><Search size={17} className="dev-muted absolute top-3 left-3" /><input className="dev-input w-full pl-10" maxLength={100} value={search} onChange={event => setSearch(event.target.value)} placeholder="Rechercher un titre…" /></label>
        <label><span className="sr-only">Filtrer par catégorie</span><input className="dev-input w-40" placeholder="Catégorie exacte" maxLength={80} value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)} /></label>
        <label><span className="sr-only">Filtrer par statut</span><select className="dev-input" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}><option value="">Tous les statuts</option>{Object.entries(statusLabels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <button className="dev-button-secondary">Rechercher</button>
      </form>
      {loading ? <Skeleton /> : error ? <Empty title="Données indisponibles" detail="Corrigez l’erreur affichée puis actualisez cette page." /> : !data?.data.length ? <Empty title="Aucun document trouvé" detail="Ajoutez un PDF ou ajustez les filtres de recherche." /> : <>
        <div className="overflow-x-auto"><table className="dev-table"><thead><tr><th>Document</th><th>Catégorie</th><th>Statut</th><th>Ajout</th><th className="text-right">Actions</th></tr></thead><tbody>
          {data.data.map(document => <tr key={document.id}><td><div className="flex items-start gap-3"><span className="dev-avatar mt-0.5 rounded-xl p-2"><FileText size={18} /></span><div className="min-w-0"><p className="max-w-56 truncate font-medium" title={document.title}>{document.title}</p>
            <p className="dev-muted mt-1 max-w-56 truncate text-xs">{document.fileName}</p><p className="dev-muted mt-1 text-[11px]">{document.fileSize === null && document.expectedSize !== null ? `${fileSize(document.expectedSize)} annoncés` : fileSize(document.fileSize)}</p></div></div></td>
            <td className="dev-muted">{document.category || "—"}</td><td><StatusBadge status={document.status} /><p className={`mt-2 text-[11px] ${document.uploadState === "failed" || document.uploadState === "deleting" ? "dev-error" : "dev-muted"}`}>{uploadLabels[document.uploadState]}</p>
              {document.indexing && <div className="dev-muted mt-2 max-w-64 space-y-1 text-[11px]">
                {document.indexing.jobState === "queued" && <p>En file — en attente du worker</p>}
                {document.indexing.pageCount !== null && <p>{document.indexing.pageCount} page(s) · {document.indexing.chunkCount ?? "—"} fragment(s)</p>}
                {document.indexing.model && <p>{document.indexing.model} · {document.indexing.dimensions} dimensions</p>}
                {document.indexing.durationMs !== null && <p>{(document.indexing.durationMs / 1000).toFixed(1)} s</p>}
                {document.indexing.errorCode && <p className="dev-error">{document.indexing.errorCode === "OCR_REQUIRED" ? "PDF scanné : OCR nécessaire, non disponible dans cette phase." : document.indexing.errorCode}</p>}
                {document.indexing.activeIndexAvailable && document.status !== "ready" && <p>Index précédent conservé et disponible.</p>}
              </div>}
            </td>
            <td className="dev-muted whitespace-nowrap">{dateLabel(document.createdAt)}</td><td><div className="flex justify-end gap-1">
              {document.uploadState === "uploaded" && <button className="dev-button-secondary text-xs" disabled={blocked || document.status === "processing" || (document.status === "ready" && document.indexing?.activeIndexAvailable === true)}
                onClick={() => void indexDocument(document)}>{document.status === "failed" ? "Réessayer l'indexation" : document.status === "processing" ? "Indexation en cours…" : "Indexer le document"}</button>}
              {document.uploadState === "uploaded" ? <button className="dev-icon" disabled={blocked} onClick={() => void openPreview(document)} aria-label={`Aperçu de ${document.title}`} title="Aperçu sécurisé"><Eye size={17} /></button>
                : ["unverified","awaiting_upload","validating"].includes(document.uploadState) && <button className="dev-icon" disabled={blocked} onClick={() => void verify(document)} aria-label={`Vérifier ${document.title}`} title="Vérifier le fichier reçu"><CheckCheck size={17} /></button>}
              {document.uploadState === "awaiting_upload" && document.uploadedBy === admin.id && <button className="dev-icon" disabled={blocked} onClick={() => { resumeTarget.current = document; resumeInput.current?.click(); }} aria-label={`Reprendre ${document.title}`} title="Reprendre avec le même fichier"><Play size={16} /></button>}
              <button className="dev-icon" disabled={blocked || document.uploadState === "deleting"} onClick={() => { setEditing(document); setEditTitle(document.title); setEditCategory(document.category || ""); setModalError(""); }} aria-label={`Modifier ${document.title}`} title="Modifier les métadonnées"><Pencil size={16} /></button>
              <button className="dev-icon dev-danger" disabled={blocked} onClick={() => { setDeleting(document); setModalError(""); }} aria-label={`Supprimer ${document.title}`} title="Supprimer"><Trash2 size={17} /></button>
            </div></td></tr>)}
        </tbody></table></div><Pager value={data.pagination} onPage={setPage} />
      </>}
    </section>
    <input ref={resumeInput} type="file" accept="application/pdf,.pdf" className="hidden" aria-label="Choisir le fichier à reprendre" onChange={event => { const selected = event.target.files?.[0]; const target = resumeTarget.current; event.target.value = ""; if (selected && target) void uploadFile(selected, target); }} />
    {editing && <Modal title="Modifier le document" busy={busy !== null} onClose={() => setEditing(null)}><form className="space-y-5" onSubmit={event => { event.preventDefault(); void action(editing.id, async () => {
      await adminFetch(`/api/admin/documents/${editing.id}`, { method: "PATCH", body: { title: editTitle, category: editCategory.trim() || null } });
      if (mounted.current) { setEditing(null); setNotice({ error: false, message: "Métadonnées mises à jour." }); refresh(); }
    }); }}>
      {modalError && <Notice error message={modalError} />}<label className="block text-sm font-medium">Titre<input className="dev-input mt-2 w-full" autoFocus required maxLength={200} value={editTitle} disabled={busy !== null} onChange={event => setEditTitle(event.target.value)} /></label>
      <label className="block text-sm font-medium">Catégorie<input className="dev-input mt-2 w-full" maxLength={80} value={editCategory} disabled={busy !== null} onChange={event => setEditCategory(event.target.value)} /></label>
      <div className="flex justify-end gap-2"><button type="button" className="dev-button-secondary" disabled={busy !== null} onClick={() => setEditing(null)}>Annuler</button><button className="dev-button" disabled={busy !== null}>{busy ? "Enregistrement…" : "Enregistrer"}</button></div>
    </form></Modal>}
    {deleting && <Modal title="Supprimer ce document ?" busy={busy !== null} onClose={() => setDeleting(null)}>
      {modalError && <Notice error message={modalError} />}<p className="text-sm leading-6">Le fichier <strong>{deleting.title}</strong>, ses métadonnées et ses sources associées seront supprimés. Cette action est définitive.</p>
      <div className="mt-6 flex justify-end gap-2"><button className="dev-button-secondary" disabled={busy !== null} onClick={() => setDeleting(null)}>Conserver</button><button className="dev-button-danger" disabled={busy !== null} onClick={() => void action(deleting.id, async () => {
        await adminFetch(`/api/admin/documents/${deleting.id}`, { method: "DELETE" });
        if (mounted.current) { setDeleting(null); setNotice({ error: false, message: "Document supprimé. Un contrôle différé des objets tardifs reste planifié." }); refresh(); }
      })}>{busy ? "Suppression…" : "Supprimer"}</button></div>
    </Modal>}
    {preview && <Modal title={preview.document.title} wide onClose={() => setPreview(null)}>
      <p className="dev-muted mb-4 text-xs">Lien privé valable 60 secondes. Rechargez l’aperçu si son URL a expiré.</p>
      {/* Le lecteur PDF natif fournit son isolation ; sandbox bloque ce lecteur dans Chromium. */}
      <iframe src={preview.value.url} title={`PDF : ${preview.document.title}`} className="dev-preview h-[65dvh] w-full rounded-xl border" referrerPolicy="no-referrer" />
      <div className="mt-4 flex flex-wrap justify-end gap-2"><a className="dev-button-secondary" href={preview.value.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Ouvrir dans un onglet</a>
        <button className="dev-button-secondary" disabled={blocked} onClick={() => void openPreview(preview.document)}>Recharger l’aperçu</button></div>
    </Modal>}
    {cleanupConfirm && <Modal title="Nettoyer les transferts expirés ?" busy={busy !== null} onClose={() => setCleanupConfirm(false)}>
      {modalError && <Notice error message={modalError} />}<p className="text-sm leading-6">Le serveur traitera jusqu’à 20 tâches arrivées à échéance : transferts expirés, suppressions à reprendre et fichiers tardifs. Les PDF vérifiés encore référencés sont conservés.</p>
      <div className="mt-6 flex justify-end gap-2"><button className="dev-button-secondary" disabled={busy !== null} onClick={() => setCleanupConfirm(false)}>Annuler</button><button className="dev-button" disabled={busy !== null} onClick={() => void action("cleanup", async () => {
        const result = await adminFetch<CleanupResult>("/api/admin/documents/cleanup", { method: "POST" });
        if (mounted.current) { setCleanupConfirm(false); setNotice({ error: result.failed > 0, message: `${result.inspected} tâche(s) examinée(s), ${result.removed} nettoyée(s), ${result.retained} conservée(s), ${result.failed} à reprendre.` }); refresh(); }
      })}>{busy ? "Nettoyage…" : "Exécuter le nettoyage"}</button></div>
    </Modal>}
  </>;
}
