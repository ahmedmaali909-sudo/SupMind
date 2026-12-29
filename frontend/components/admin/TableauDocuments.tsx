"use client";

// Tableau des documents, utilisé par le tableau de bord ET par la page « Gestion des documents ».
// Il gère lui-même les 4 actions : voir, télécharger, remplacer, supprimer (avec confirmation).
// Sur ordinateur : un tableau. Sur téléphone : une carte par document.

import { useRef, useState, type ChangeEvent, type ComponentType } from "react";
import { useAdmin } from "./AdminContext";
import ConfirmationSuppression from "./ConfirmationSuppression";
import { formaterDateHeure, libellesStatut } from "./format";
import { IconeOeil, IconePdf, IconePoubelle, IconeRemplacer, IconeTelecharger } from "./Icones";
import { getUrlDocument, remplacerDocument, supprimerDocument, type DocumentRow } from "./services";
import { couleurCategorieParDefaut, couleursCategorie, couleursStatut } from "./theme";

type Props = {
  documents: DocumentRow[];
  onChangement: () => void; // Appelée après un remplacement ou une suppression, pour recharger la liste
  afficherTitre?: boolean; // Afficher le titre sous le nom du fichier (page documents)
};

const MESSAGE_FICHIER_INDISPONIBLE =
  "Ce document est un exemple : son fichier n'existe pas en mode simulé. Seuls les PDF ajoutés pendant cette session peuvent être ouverts ou téléchargés.";

export default function TableauDocuments({ documents, onChangement, afficherTitre = false }: Props) {
  const { afficherMessage, rafraichirNotifications } = useAdmin();
  const [aRemplacer, setARemplacer] = useState<DocumentRow | null>(null);
  const [aSupprimer, setASupprimer] = useState<DocumentRow | null>(null);
  const [suppressionEnCours, setSuppressionEnCours] = useState(false);

  // Champ de fichier caché, ouvert par le bouton « Remplacer ».
  const champRemplacement = useRef<HTMLInputElement>(null);

  // --- VOIR : ouvre le PDF dans un nouvel onglet ---
  async function voir(doc: DocumentRow) {
    const adresse = await getUrlDocument(doc.id);
    if (!adresse) {
      afficherMessage({ type: "erreur", texte: MESSAGE_FICHIER_INDISPONIBLE });
      return;
    }
    window.open(adresse, "_blank", "noopener");
  }

  // --- TÉLÉCHARGER : crée un lien temporaire et clique dessus ---
  async function telecharger(doc: DocumentRow) {
    const adresse = await getUrlDocument(doc.id);
    if (!adresse) {
      afficherMessage({ type: "erreur", texte: MESSAGE_FICHIER_INDISPONIBLE });
      return;
    }
    const lien = document.createElement("a");
    lien.href = adresse;
    lien.download = doc.file_name;
    document.body.appendChild(lien);
    lien.click();
    lien.remove();
    afficherMessage({ type: "succes", texte: `Téléchargement de « ${doc.file_name} » lancé.` });
  }

  // --- REMPLACER : 1) on retient le document puis on ouvre le choix de fichier ---
  function choisirRemplacement(doc: DocumentRow) {
    setARemplacer(doc);
    champRemplacement.current?.click();
  }

  // --- REMPLACER : 2) le fichier est choisi, on l'envoie au service ---
  async function remplacer(evenement: ChangeEvent<HTMLInputElement>) {
    const fichier = evenement.target.files?.[0];
    evenement.target.value = ""; // Permet de rechoisir le même fichier plus tard
    if (!fichier || !aRemplacer) return;

    try {
      await remplacerDocument(aRemplacer.id, fichier);
      afficherMessage({ type: "succes", texte: `« ${aRemplacer.file_name} » a été remplacé par « ${fichier.name} ».` });
      rafraichirNotifications();
      onChangement();
    } catch (e) {
      afficherMessage({ type: "erreur", texte: e instanceof Error ? e.message : "Le remplacement a échoué." });
    } finally {
      setARemplacer(null);
    }
  }

  // --- SUPPRIMER : seulement après « Supprimer » dans la fenêtre de confirmation ---
  async function confirmerSuppression() {
    if (!aSupprimer) return;
    setSuppressionEnCours(true);
    try {
      await supprimerDocument(aSupprimer.id);
      afficherMessage({ type: "succes", texte: `« ${aSupprimer.file_name} » a été supprimé.` });
      rafraichirNotifications();
      onChangement();
    } catch (e) {
      afficherMessage({ type: "erreur", texte: e instanceof Error ? e.message : "La suppression a échoué." });
    } finally {
      setSuppressionEnCours(false);
      setASupprimer(null);
    }
  }

  // Les fonctions des 4 boutons, transmises au composant Actions.
  const actions = {
    onVoir: voir,
    onTelecharger: telecharger,
    onRemplacer: choisirRemplacement,
    onSupprimer: (doc: DocumentRow) => setASupprimer(doc),
  };

  return (
    <>
      {/* Champ caché pour le remplacement : seuls les PDF sont proposés */}
      <input ref={champRemplacement} type="file" accept=".pdf,application/pdf" onChange={remplacer} className="hidden" />

      {/* ORDINATEUR : tableau */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-[14px]">
          <thead>
            <tr className="bg-(--admin-entete-tableau) text-(--admin-texte)">
              <th className="rounded-l-lg px-3 py-2 text-[13px] font-semibold">Nom du fichier</th>
              <th className="px-3 py-2 text-[13px] font-semibold">Catégorie</th>
              <th className="px-3 py-2 text-[13px] font-semibold">Date d&apos;ajout</th>
              <th className="px-3 py-2 text-[13px] font-semibold">Statut</th>
              <th className="rounded-r-lg px-3 py-2 text-center text-[13px] font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-(--admin-bordure)">
            {documents.map((doc) => (
              <tr key={doc.id} className="h-11">
                <td className="px-3 py-1.5">
                  <div className="flex items-center gap-2.5">
                    <IconePdf className="h-5 w-5 shrink-0" />
                    <div className="min-w-0">
                      <p className="truncate text-(--admin-texte)">{doc.file_name}</p>
                      {afficherTitre && <p className="truncate text-[12px] text-(--admin-texte-doux)">{doc.title}</p>}
                    </div>
                  </div>
                </td>
                <td className="px-3 py-1.5">
                  <BadgeCategorie categorie={doc.category} />
                </td>
                <td className="px-3 py-1.5 whitespace-nowrap text-(--admin-texte)">{formaterDateHeure(doc.created_at)}</td>
                <td className="px-3 py-1.5">
                  <Statut doc={doc} />
                </td>
                <td className="px-3 py-1.5">
                  <Actions doc={doc} {...actions} />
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
                <p className="text-[14px] break-all text-(--admin-texte)">{doc.file_name}</p>
                {afficherTitre && <p className="text-[12px] text-(--admin-texte-doux)">{doc.title}</p>}
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <BadgeCategorie categorie={doc.category} />
              <Statut doc={doc} />
            </div>
            <p className="mt-1.5 text-[12px] text-(--admin-texte-doux)">{formaterDateHeure(doc.created_at)}</p>
            <div className="mt-3">
              <Actions doc={doc} {...actions} grand />
            </div>
          </li>
        ))}
      </ul>

      {/* Fenêtre de confirmation : « Annuler » garde le document */}
      {aSupprimer && (
        <ConfirmationSuppression
          nomFichier={aSupprimer.file_name}
          enCours={suppressionEnCours}
          onAnnuler={() => setASupprimer(null)}
          onConfirmer={confirmerSuppression}
        />
      )}
    </>
  );
}

// Les 4 boutons d'action d'un document (utilisés dans le tableau et dans les cartes).
function Actions({
  doc,
  grand = false,
  onVoir,
  onTelecharger,
  onRemplacer,
  onSupprimer,
}: {
  doc: DocumentRow;
  grand?: boolean;
  onVoir: (doc: DocumentRow) => void;
  onTelecharger: (doc: DocumentRow) => void;
  onRemplacer: (doc: DocumentRow) => void;
  onSupprimer: (doc: DocumentRow) => void;
}) {
  return (
    <div className={`flex gap-2 ${grand ? "" : "justify-center"}`}>
      <BoutonIcone titre={`Voir ${doc.file_name}`} Icone={IconeOeil} onClick={() => onVoir(doc)} grand={grand} />
      <BoutonIcone titre={`Télécharger ${doc.file_name}`} Icone={IconeTelecharger} onClick={() => onTelecharger(doc)} grand={grand} />
      <BoutonIcone titre={`Remplacer ${doc.file_name}`} Icone={IconeRemplacer} onClick={() => onRemplacer(doc)} grand={grand} />
      <BoutonIcone titre={`Supprimer ${doc.file_name}`} Icone={IconePoubelle} onClick={() => onSupprimer(doc)} grand={grand} danger />
    </div>
  );
}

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
  const { point, texte } = couleursStatut[doc.status];
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap" style={{ color: texte }}>
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: point }} />
      {libellesStatut[doc.status]}
    </span>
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
