"use client";

// Fenêtre « Ajouter un PDF » : catégorie, fichier et titre, puis « Ajouter ».
// Elle vérifie le format PDF et affiche l'erreur dans la fenêtre.
// L'ajout passe par services.ts (ajouterDocument).

import { useState, type ChangeEvent, type SubmitEvent } from "react";
import { useAdmin } from "./AdminContext";
import { estUnPdf, messagePasPdf } from "./format";
import { IconeNuageEnvoi } from "./Icones";
import { ajouterDocument, CATEGORIES } from "./services";
import { classeBoutonPrincipal, classeBoutonSecondaire, classeChamp } from "./theme";

type Props = {
  onFermer: () => void; // Ferme la fenêtre
  onAjoute: () => void; // Appelée après un ajout réussi (pour recharger la liste)
};

export default function FenetreAjout({ onFermer, onAjoute }: Props) {
  const { afficherMessage, rafraichirNotifications } = useAdmin();
  const [categorie, setCategorie] = useState(CATEGORIES[0]);
  const [titre, setTitre] = useState("");
  const [fichier, setFichier] = useState<File | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  // Quand un fichier est choisi : on vérifie tout de suite que c'est un PDF
  // et on propose son nom (sans « .pdf ») comme titre.
  function choisirFichier(evenement: ChangeEvent<HTMLInputElement>) {
    const choisi = evenement.target.files?.[0] ?? null;
    setFichier(choisi);
    if (!choisi) return;
    if (!estUnPdf(choisi)) {
      setErreur(messagePasPdf(choisi));
      return;
    }
    setErreur(null);
    setTitre(choisi.name.replace(/\.pdf$/i, "").replace(/_/g, " "));
  }

  // « Ajouter » : dernières vérifications, puis appel au service.
  async function valider(evenement: SubmitEvent<HTMLFormElement>) {
    evenement.preventDefault(); // Empêche le rechargement de la page par le formulaire
    if (!fichier) {
      setErreur("Veuillez choisir un fichier PDF.");
      return;
    }
    if (!estUnPdf(fichier)) {
      setErreur(messagePasPdf(fichier));
      return;
    }

    setEnCours(true);
    try {
      const doc = await ajouterDocument({ fichier, titre, categorie });
      afficherMessage({ type: "succes", texte: `« ${doc.file_name} » a été ajouté. Il attend l'indexation.` });
      rafraichirNotifications();
      onAjoute();
      onFermer();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "L'ajout a échoué. Veuillez réessayer.");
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
        className="w-full max-w-md space-y-3.5 rounded-2xl bg-white p-5 shadow-xl"
      >
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-(--admin-action-vert)">
            <IconeNuageEnvoi className="h-5 w-5 text-(--admin-accent-fonce)" />
          </span>
          <h2 id="titre-ajout" className="text-[17px] font-semibold text-(--admin-texte)">
            Ajouter un PDF
          </h2>
        </div>

        <label className="block">
          <span className="mb-1 block text-[13px] font-semibold text-(--admin-texte)">Catégorie</span>
          <select value={categorie} onChange={(e) => setCategorie(e.target.value)} className={classeChamp}>
            {CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-[13px] font-semibold text-(--admin-texte)">Fichier PDF</span>
          <input
            type="file"
            accept=".pdf,application/pdf"
            onChange={choisirFichier}
            className="w-full text-[13px] text-(--admin-texte-doux) file:mr-3 file:rounded-lg file:border-0 file:bg-(--admin-primaire-clair) file:px-3 file:py-1.5 file:font-semibold file:text-(--admin-accent-fonce)"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[13px] font-semibold text-(--admin-texte)">Titre</span>
          <input
            type="text"
            value={titre}
            onChange={(e) => setTitre(e.target.value)}
            placeholder="Rempli automatiquement avec le nom du fichier"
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
          <button type="button" onClick={onFermer} disabled={enCours} className={classeBoutonSecondaire}>
            Annuler
          </button>
          <button type="submit" disabled={enCours} className={classeBoutonPrincipal}>
            {enCours ? "Ajout en cours…" : "Ajouter"}
          </button>
        </div>
      </form>
    </div>
  );
}
