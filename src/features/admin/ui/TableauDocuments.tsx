"use client";
import { useI18n } from "@/lib/i18n";


// Tableau des documents, utilisé par le tableau de bord ET par la page « Gestion des documents ».
// Sur ordinateur : un tableau. Sur téléphone : une carte par document.

import { useState, type ComponentType } from "react";
import { useAdmin } from "./AdminContext";
import ConfirmationSuppression from "./ConfirmationSuppression";
import { formaterDateHeure } from "./format";
import { IconeOeil, IconePdf, IconePoubelle, IconeRemplacer, IconeTelecharger } from "./Icones";
import { errorMessage } from "@/features/admin/services/admin-api";
import FenetreAjout from "./FenetreAjout";
import { aIndexer, indexerDocument, verifierDocument, getUrlDocument, supprimerDocument, type DocumentRow } from "./services";
import { couleurCategorieParDefaut, couleursCategorie, couleursStatut } from "./theme";

type Props = {
  documents: DocumentRow[];
  onChangement: () => void; // Appelée après une modification ou une suppression, pour recharger la liste
  afficherTitre?: boolean; // Afficher le titre sous le nom du fichier (page documents)
};

export default function TableauDocuments({ documents, onChangement, afficherTitre = false }: Props) {
  const { t } = useI18n();
  const { afficherMessage, profil } = useAdmin();
  const [formulaire, setFormulaire] = useState<{ document: DocumentRow; reprise?: boolean } | null>(null);
  const [aSupprimer, setASupprimer] = useState<DocumentRow | null>(null);
  const [apercu,setApercu] = useState<{doc:DocumentRow;url:string}|null>(null);
  const [occupe, setOccupe] = useState(false);

  async function action(operation: () => Promise<string>) {
    if (occupe) return;
    setOccupe(true);
    try {
      afficherMessage({ type: "succes", texte: await operation() });
    } catch (e) {
      afficherMessage({ type: "erreur", texte: errorMessage(e) });
    } finally {
      setOccupe(false);
      setASupprimer(null);
      onChangement();
    }
  }

  async function voir(doc: DocumentRow) {
    try {
      const { url } = await getUrlDocument(doc.id);
      setApercu({doc,url});
    } catch (e) {
      afficherMessage({ type: "erreur", texte: errorMessage(e) });
    }
  }

  async function telecharger(doc: DocumentRow) {
    try {
      const { url } = await getUrlDocument(doc.id);
      const response = await fetch(url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
      if (!response.ok) throw new Error();
      // L'attribut download est ignoré sur un lien Storage d'une autre origine.
      const lien = document.createElement("a");
      lien.href = URL.createObjectURL(await response.blob());
      lien.download = doc.fileName;
      document.body.appendChild(lien);
      lien.click();
      lien.remove();
      setTimeout(() => URL.revokeObjectURL(lien.href), 30000);
    } catch (e) {
      afficherMessage({ type: "erreur", texte: errorMessage(e) });
    }
  }

  function actions(doc: DocumentRow, grand = false) {
    const verifie = doc.uploadState === "uploaded";
    return (
      <fieldset disabled={occupe} className={`flex flex-wrap items-center gap-2 disabled:opacity-60 ${grand ? "" : "justify-center"}`}>
        {verifie && <>
          <BoutonIcone titre={`Voir ${doc.fileName}`} Icone={IconeOeil} onClick={() => voir(doc)} grand={grand} />
          <BoutonIcone titre={`Télécharger ${doc.fileName}`} Icone={IconeTelecharger} onClick={() => telecharger(doc)} grand={grand} />
        </>}
        {doc.uploadState !== "deleting" && (
          <BoutonIcone titre={`Modifier ${doc.fileName}`} Icone={IconeRemplacer} onClick={() => setFormulaire({ document: doc })} grand={grand} />
        )}
        <BoutonIcone titre={`Supprimer ${doc.fileName}`} Icone={IconePoubelle} onClick={() => setASupprimer(doc)} grand={grand} danger />
        {aIndexer(doc) && (
          <button className={classeAction} onClick={() => action(async () => {
            const { outcome } = await indexerDocument(doc.id);
            return outcome === "ready" ? "Déjà indexé." : outcome === "existing" ? "Indexation déjà demandée." : "Indexation en file d’attente.";
          })}>{doc.status === "failed" ? t("retry") : t("Indexer")}</button>
        )}
        {["awaiting_upload", "validating", "unverified"].includes(doc.uploadState) && (
          <button className={classeAction} onClick={() => action(async () => {
            await verifierDocument(doc.id);
            return "PDF vérifié.";
          })}>{t("Vérifier")}</button>
        )}
        {doc.uploadState === "awaiting_upload" && doc.uploadedBy === profil.id && (
          <button className={classeAction} onClick={() => setFormulaire({ document: doc, reprise: true })}>{t("Reprendre")}</button>
        )}
      </fieldset>
    );
  }

  return (
    <>
      {apercu && <div role="dialog" aria-modal="true" aria-label={apercu.doc.title} className="fixed inset-0 z-[70] flex flex-col gap-3 bg-(--admin-carte) p-4 text-(--admin-texte)">
        <div className="flex flex-wrap items-center justify-between gap-3"><strong>{apercu.doc.title}</strong>
          <button onClick={()=>voir(apercu.doc)}>{t("Recharger l’aperçu")}</button>
          <a href={apercu.url} target="_blank" rel="noopener noreferrer">{t("Ouvrir dans un onglet")}</a>
          <button autoFocus onClick={()=>setApercu(null)}>{t("Fermer")}</button>
        </div><iframe title={apercu.doc.title} src={apercu.url} referrerPolicy="no-referrer" className="w-full flex-1"/>
      </div>}
      {formulaire && <FenetreAjout {...formulaire} onFermer={() => setFormulaire(null)} onAjoute={onChangement} />}
      {/* ORDINATEUR : tableau */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-[14px]">
          <thead>
            <tr className="bg-(--admin-entete-tableau) text-(--admin-texte)">
              <th className="rounded-l-lg px-3 py-2 text-[13px] font-semibold">{t("Nom du fichier")}</th>
              <th className="px-3 py-2 text-[13px] font-semibold">{t("Catégorie")}</th>
              <th className="px-3 py-2 text-[13px] font-semibold">{t("Date d&apos;ajout")}</th>
              <th className="px-3 py-2 text-[13px] font-semibold">{t("Statut")}</th>
              <th className="rounded-r-lg px-3 py-2 text-center text-[13px] font-semibold">{t("Actions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-(--admin-bordure)">
            {documents.map((doc) => (
              <tr key={doc.id} className="h-11">
                <td className="px-3 py-1.5">
                  <div className="flex items-center gap-2.5">
                    <IconePdf className="h-5 w-5 shrink-0" />
                    <div className="min-w-0">
                      <p className="truncate text-(--admin-texte)">{doc.fileName}</p>
                      {afficherTitre && <p className="truncate text-[12px] text-(--admin-texte-doux)">{doc.title} · {(doc.fileSize ?? doc.expectedSize)?.toLocaleString("fr-FR") ?? "—"} {t("octets")}</p>}
                    </div>
                  </div>
                </td>
                <td className="px-3 py-1.5">
                  <BadgeCategorie categorie={doc.category ?? "Sans catégorie"} />
                </td>
                <td className="px-3 py-1.5 whitespace-nowrap text-(--admin-texte)">{formaterDateHeure(doc.createdAt)}</td>
                <td className="px-3 py-1.5">
                  <Statut doc={doc} />
                </td>
                <td className="px-3 py-1.5">
                  {actions(doc)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* TÉLÉPHONE : une carte par document */}
      <ul className="space-y-3 md:hidden">
        {documents.map((doc) => (
          <li key={doc.id} className="rounded-xl border border-(--admin-bordure) p-3">
            <div className="flex items-start gap-2.5">
              <IconePdf className="mt-0.5 h-5 w-5 shrink-0" />
              <div className="min-w-0">
                <p className="text-[14px] break-all text-(--admin-texte)">{doc.fileName}</p>
                {afficherTitre && <p className="text-[12px] text-(--admin-texte-doux)">{doc.title} · {(doc.fileSize ?? doc.expectedSize)?.toLocaleString("fr-FR") ?? "—"} {t("octets")}</p>}
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <BadgeCategorie categorie={doc.category ?? "Sans catégorie"} />
              <Statut doc={doc} />
            </div>
            <p className="mt-1.5 text-[12px] text-(--admin-texte-doux)">{formaterDateHeure(doc.createdAt)}</p>
            <div className="mt-3">
              {actions(doc, true)}
            </div>
          </li>
        ))}
      </ul>

      {/* Fenêtre de confirmation : « Annuler » garde le document */}
      {aSupprimer && (
        <ConfirmationSuppression
          nomFichier={aSupprimer.fileName}
          enCours={occupe}
          onAnnuler={() => setASupprimer(null)}
          onConfirmer={() => action(async () => {
            await supprimerDocument(aSupprimer.id);
            return "Document supprimé.";
          })}
        />
      )}
    </>
  );
}

const classeAction = "rounded-lg bg-(--admin-primaire-clair) px-2 py-1.5 text-xs font-semibold text-(--admin-accent-fonce)";

// Étiquette colorée de la catégorie.
function BadgeCategorie({ categorie }: { categorie: string }) {
  const { fond, texte } = couleursCategorie[categorie] ?? couleurCategorieParDefaut;
  return (
    <span className="inline-block rounded-full px-2.5 py-0.5 text-[12px] font-semibold" style={{ backgroundColor: fond, color: texte }}>
      {categorie}
    </span>
  );
}

// Point coloré + texte du statut (ready -> « Indexé »).
function Statut({ doc }: { doc: DocumentRow }) {
  const { t } = useI18n();
  if (doc.uploadState !== "uploaded") {
    const libelles = {
      awaiting_upload: "Envoi incomplet", unverified: "À vérifier", validating: "Vérification en cours",
      failed: "Envoi refusé", deleting: "Suppression à reprendre",
    };
    return <span className="text-[13px]">{libelles[doc.uploadState]}</span>;
  }
  const { point, texte } = couleursStatut[doc.status];
  const index = doc.indexing;
  return (<>
    <span className="inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap" style={{ color: `var(--admin-statut, ${texte})` }}>
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: point }} />
      {doc.indexing?.jobState === "queued" ? t("En file") : t(({pending:"adminPending",processing:"adminProcessing",ready:"adminReady",failed:"adminFailed"})[doc.status])}
    </span>
    {index && <details className="text-xs text-(--admin-texte-doux)"><summary>{t("Détails d’indexation")}</summary>
      {index.pageCount != null && <p>{index.pageCount} {t("page(s)")}</p>}
      {index.chunkCount != null && <p>{index.chunkCount} {t("fragment(s)")}</p>}
      {index.model && <p>{index.model} · {index.dimensions} {t("dimensions")}</p>}
      {index.durationMs != null && <p>{index.durationMs / 1000} s</p>}
      {index.errorCode && <p>{index.errorCode === "OCR_REQUIRED" ? t("PDF scanné · OCR nécessaire") : index.errorCode}</p>}
      {index.activeIndexAvailable && doc.status !== "ready" && <p>{t("Index précédent disponible")}</p>}
    </details>}</>
  );
}

// Petit bouton carré avec une icône (violet clair, ou rouge clair pour supprimer).
function BoutonIcone({
  titre,
  Icone,
  onClick,
  danger = false,
  grand = false,
}: {
  titre: string;
  Icone: ComponentType<{ className?: string }>;
  onClick: () => void;
  danger?: boolean;
  grand?: boolean; // Plus grand sur téléphone, pour le doigt
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={titre}
      aria-label={titre}
      className={`flex items-center justify-center rounded-lg transition hover:brightness-95 ${grand ? "h-10 w-10" : "h-8 w-8"} ${
        danger ? "bg-(--admin-danger-clair) text-(--admin-danger)" : "bg-(--admin-primaire-clair) text-(--admin-accent-fonce)"
      }`}
    >
      <Icone className="h-4 w-4" />
    </button>
  );
}
