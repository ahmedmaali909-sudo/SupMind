"use client";

// Page /admin/documents : tous les documents PDF.
// Recherche, filtre par catégorie, ajout (fenêtre), et les actions du tableau :
// voir, télécharger, modifier, supprimer (avec confirmation).
// Toutes les données viennent de components/admin/services.ts.

import { adminFetch,errorMessage } from "@/features/admin/services/admin-api";
import { useAdmin } from "@/features/admin/ui/AdminContext";
import type { CleanupResult } from "@/server/admin/types";
import { useState } from "react";
import { Chargement, ErreurChargement, EtatVide } from "@/features/admin/ui/EtatsChargement";
import FenetreAjout from "@/features/admin/ui/FenetreAjout";
import { IconeDossier, IconePlus, IconeRecherche } from "@/features/admin/ui/Icones";
import { CATEGORIES, getDocuments, type DocumentRow } from "@/features/admin/ui/services";
import TableauDocuments from "@/features/admin/ui/TableauDocuments";
import { classeBoutonPrincipal, classeCarte, classeChamp } from "@/features/admin/ui/theme";
import TitreSection from "@/features/admin/ui/TitreSection";
import { useDonnees } from "@/features/admin/ui/useDonnees";
import { useI18n } from "@/lib/i18n";

const suivre = (docs: DocumentRow[]) => docs.some(doc => doc.status === "processing");

export default function Page() {
  const { t } = useI18n();
  const { donnees: documents, erreur, chargement, recharger } = useDonnees(getDocuments, suivre);
  const { afficherMessage } = useAdmin();
  const [nettoyage,setNettoyage] = useState(false);
  async function nettoyer() {
    if (nettoyage || !window.confirm("Nettoyer les transferts expirés ?")) return;
    setNettoyage(true);
    try {
      const r = await adminFetch<CleanupResult>("/api/admin/documents/cleanup",{method:"POST"});
      afficherMessage({ type:r.failed ? "erreur":"succes", texte:
        r.inspected+" tâche(s) examinée(s), "+r.removed+" nettoyée(s), "+r.retained+" conservée(s), "+r.failed+" à reprendre." });
      recharger();
    } catch(e) { afficherMessage({type:"erreur",texte:errorMessage(e)}); }
    finally { setNettoyage(false); }
  }
  const [recherche, setRecherche] = useState("");
  const [filtreCategorie, setFiltreCategorie] = useState("Toutes");
  const [page,setPage] = useState(1);
  const [statut, setStatut] = useState("");
  const categories = new Set(CATEGORIES);
  for (const doc of documents ?? []) if (doc.category) categories.add(doc.category);
  const [fenetreAjoutOuverte, setFenetreAjoutOuverte] = useState(false);

  // Les filtres texte, catégorie et statut sont cumulatifs.
  const texte = recherche.trim().toLowerCase();
  const documentsFiltres = (documents ?? []).filter((doc) => {
    const correspondTexte = doc.title.toLowerCase().includes(texte) || doc.fileName.toLowerCase().includes(texte);
    const correspondCategorie = filtreCategorie === "Toutes" || doc.category === filtreCategorie;
    return correspondTexte && correspondCategorie && (!statut || statut === doc.status);
  });

  const pages = Math.max(1,Math.ceil(documentsFiltres.length/20));
  const current = Math.min(page,pages);
  return (
    <div className="space-y-4">
      {/* En-tête de la page */}
      <div>
        <h1 className="text-[20px] leading-tight font-bold md:text-[22px]">{t("adminDocumentTitle")}</h1>
        <p className="mt-0.5 text-[14px] text-(--admin-texte-doux)">
          {t("adminDocumentSubtitle")}
        </p>
      </div>

      <section className={classeCarte}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <TitreSection Icone={IconeDossier} titre={t("adminPdfDocuments")} />
          <button onClick={recharger} className="text-sm text-(--admin-accent-fonce)">{t("adminRefresh")}</button>
          <button type="button" disabled={nettoyage} onClick={nettoyer} className="text-sm font-semibold text-(--admin-accent-fonce)">{t("adminCleanExpired")}</button>
          <button type="button" onClick={() => setFenetreAjoutOuverte(true)} className={classeBoutonPrincipal}>
            <IconePlus className="h-4 w-4" />
            {t("adminAddDocument")}
          </button>
        </div>

        {/* Recherche + filtre par catégorie */}
        <div className="mb-3 flex flex-col gap-3 sm:flex-row">
          <label className="relative flex-1">
            <span className="sr-only">{t("adminSearch")}</span>
            <IconeRecherche className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-(--admin-texte-doux)" />
            <input
              type="search"
              value={recherche}
              onChange={(e) => { setRecherche(e.target.value); setPage(1); }}
              placeholder={t("adminSearchPlaceholder")}
              className={`${classeChamp} pl-9`}
            />
          </label>
          <label className="sm:w-52">
            <span className="sr-only">{t("Filtrer par catégorie")}</span>
            <select value={filtreCategorie} onChange={(e) => { setFiltreCategorie(e.target.value); setPage(1); }} className={classeChamp}>
              <option value="Toutes">{t("adminAllCategories")}</option>
              {[...categories].map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </label>
          <select aria-label={t("Filtrer par statut")} value={statut} onChange={e => { setStatut(e.target.value); setPage(1); }} className={classeChamp + " sm:w-40"}>
            <option value="">{t("adminAllStatuses")}</option>
            <option value="pending">{t("adminPending")}</option>
            <option value="processing">{t("adminProcessing")}</option>
            <option value="ready">{t("adminReady")}</option>
            <option value="failed">{t("adminFailed")}</option>
          </select>
        </div>

        {/* Les 4 cas : erreur, chargement, liste vide, résultats */}
        {erreur ? (
          <ErreurChargement message={erreur} onReessayer={recharger} />
        ) : chargement || !documents ? (
          <Chargement texte={t("adminLoadingDocuments")} />
        ) : documents.length === 0 ? (
          <EtatVide texte={t("adminNoDocuments")} />
        ) : documentsFiltres.length === 0 ? (
          <EtatVide texte={t("adminNoResults")} />
        ) : (
          <>
            <TableauDocuments documents={documentsFiltres.slice((current-1)*20,current*20)} onChangement={recharger} afficherTitre />
            <p className="mt-3 text-[12px] text-(--admin-texte-doux)">
              {pages>1 && <span className="mr-3 inline-flex gap-3">
                <button disabled={current===1} onClick={()=>setPage(current-1)}>{t("adminPrevious")}</button>{current} / {pages}
                <button disabled={current===pages} onClick={()=>setPage(current+1)}>{t("adminNext")}</button>
              </span>}
              {documentsFiltres.length} {t("document(s) sur")} {documents.length}
            </p>
          </>
        )}
      </section>

      {fenetreAjoutOuverte && <FenetreAjout onFermer={() => setFenetreAjoutOuverte(false)} onAjoute={recharger} />}
    </div>
  );
}
