"use client";
import { useI18n } from "@/lib/i18n";


// Fenêtre « Ajouter un PDF » : catégorie, fichier et titre, puis « Ajouter ».
// Elle vérifie le format PDF et affiche l'erreur dans la fenêtre.
// L'ajout passe par services.ts (ajouterDocument).

import { errorMessage } from "@/features/admin/services/admin-api";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { useAdmin } from "./AdminContext";
import { estUnPdf, messagePasPdf } from "./format";
import { IconeNuageEnvoi } from "./Icones";
import { ajouterDocument, CATEGORIES, modifierDocument, type DocumentRow } from "./services";
import { classeBoutonPrincipal, classeBoutonSecondaire, classeChamp } from "./theme";

type Props = {
  document?: DocumentRow;
  reprise?: boolean;
  onFermer: () => void; // Ferme la fenêtre
  onAjoute: () => void; // Appelée après un ajout réussi (pour recharger la liste)
};

export default function FenetreAjout({ onFermer, onAjoute, document, reprise = false }: Props) {
  const { t } = useI18n();
  const { afficherMessage, profil } = useAdmin();
  const edition = document && !reprise;
  const [categorie, setCategorie] = useState(document ? document.category ?? "" : CATEGORIES[0]);
  const requete = useRef<AbortController | null>(null);
  useEffect(() => () => requete.current?.abort(), []);
  const [progression, setProgression] = useState("Envoi…");
  const [titre, setTitre] = useState(document?.title ?? "");
  const [fichier, setFichier] = useState<File | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  // Quand un fichier est choisi : on vérifie tout de suite que c'est un PDF
  // et on propose son nom (sans « .pdf ») comme titre.
  const champFichier = useRef<HTMLInputElement>(null);
  function choisirFichier(choisi: File | null) {
    setFichier(choisi);
    if (!choisi) return;
    if (!estUnPdf(choisi)) {
      setErreur(messagePasPdf(choisi));
      return;
    }
    setErreur(null);
    if (!reprise) setTitre(choisi.name.replace(/\.pdf$/i, "").replace(/_/g, " "));
  }

  // « Ajouter » : dernières vérifications, puis appel au service.
  async function valider(evenement: SubmitEvent<HTMLFormElement>) {
    evenement.preventDefault(); // Empêche le rechargement de la page par le formulaire
    if (requete.current) return;
    const controller = new AbortController();
    requete.current = controller;
    setEnCours(true);
    setErreur(null);
    try {
      if (edition) {
        await modifierDocument(document.id, titre, categorie);
      } else {
        if (!fichier || !estUnPdf(fichier)) {
          setErreur("Veuillez choisir un fichier PDF.");
          return;
        }
        await ajouterDocument(fichier, titre, categorie, profil.id, controller.signal, setProgression, document);
      }
      if (controller.signal.aborted) return;
      afficherMessage({ type: "succes", texte: edition ? "Document modifié." : "PDF vérifié. Vous pouvez lancer l’indexation." });
      onAjoute();
      onFermer();
    } catch (e) {
      if (controller.signal.aborted) return;
      if (edition) setErreur(errorMessage(e));
      else {
        // Une ligne peut déjà exister. Reprendre depuis la liste sans recréer le PDF.
        onAjoute();
        onFermer();
        afficherMessage({ type: "erreur", texte: errorMessage(e) });
      }
    } finally {
      requete.current = null;
      setEnCours(false);
    }
  }

  return (
    // Fond sombre qui couvre toute la page
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4">
      <form
        onSubmit={valider}
        role="dialog"
        aria-modal="true"
        aria-labelledby="titre-ajout"
        className="w-full max-w-md space-y-3.5 rounded-2xl border border-(--admin-bordure) bg-(--admin-carte) p-5 text-(--admin-texte) shadow-xl"
      >
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-(--admin-action-vert)">
            <IconeNuageEnvoi className="h-5 w-5 text-(--admin-accent-fonce)" />
          </span>
          <h2 id="titre-ajout" className="text-[17px] font-semibold text-(--admin-texte)">
            {edition ? t("Modifier le document") : reprise ? t("Reprendre le transfert") : t("adminAddPdf")}
          </h2>
        </div>

        <label className="block">
          <span className="mb-1 block text-[13px] font-semibold text-(--admin-texte)">{t("Catégorie")}</span>
          <input list="categories-doc" maxLength={80} disabled={reprise || enCours} value={categorie} onChange={e=>setCategorie(e.target.value)} className={classeChamp} />
          <datalist id="categories-doc">{CATEGORIES.map(cat=><option key={cat} value={cat}/>)}</datalist>
        </label>

        {!edition && <label className="block" onDragOver={e=>e.preventDefault()} onDrop={e=>{
          e.preventDefault();
          if (!enCours) choisirFichier(e.dataTransfer.files[0] ?? null);
        }}>
          <span className="mb-1 block text-[13px] font-semibold text-(--admin-texte)">{t("Fichier PDF")} {reprise && document?.fileName}</span>
          <input
            ref={champFichier} type="file" required={!fichier} disabled={enCours}
            accept=".pdf,application/pdf"
            onChange={e=>choisirFichier(e.target.files?.[0] ?? null)}
            className="w-full text-[13px] text-(--admin-texte-doux) file:mr-3 file:rounded-lg file:border-0 file:bg-(--admin-primaire-clair) file:px-3 file:py-1.5 file:font-semibold file:text-(--admin-accent-fonce)"
          />
        </label>}
        {!edition && fichier && <div className="text-xs">{fichier.name} · {fichier.size.toLocaleString("fr-FR")} {t("octets")} <button type="button" disabled={enCours} onClick={()=>{ choisirFichier(null); if (champFichier.current) champFichier.current.value=""; }}>{t("Retirer")}</button></div>}

        <label className="block">
          <span className="mb-1 block text-[13px] font-semibold text-(--admin-texte)">{t("Titre")}</span>
          <input
            type="text" required maxLength={200} disabled={reprise || enCours}
            value={titre}
            onChange={(e) => setTitre(e.target.value)}
            placeholder={t("Rempli automatiquement avec le nom du fichier")}
            className={classeChamp}
          />
        </label>

        {/* Erreur : fichier manquant ou pas un PDF */}
        {erreur && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-[13px] text-red-800">
            {erreur}
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <button type="button" onClick={() => {
            if (enCours) { requete.current?.abort(); onAjoute(); }
            onFermer();
          }} disabled={enCours && (Boolean(edition) || progression.startsWith("Vérification"))} className={classeBoutonSecondaire}>
            {t("Annuler")}
          </button>
          <button type="submit" disabled={enCours} className={classeBoutonPrincipal}>
            {enCours ? (edition ? t("Modification…") : progression) : t(edition ? "Enregistrer" : reprise ? "Reprendre" : "Ajouter")}
          </button>
        </div>
      </form>
    </div>
  );
}
