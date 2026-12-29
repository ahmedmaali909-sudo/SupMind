"use client";

// Page /admin/documents : tous les documents PDF.
// Recherche, filtre par catégorie, ajout (fenêtre), et les actions du tableau :
// voir, télécharger, remplacer, supprimer (avec confirmation).
// Toutes les données viennent de components/admin/services.ts.

import { useState } from "react";
import { Chargement, ErreurChargement, EtatVide } from "@/components/admin/EtatsChargement";
import FenetreAjout from "@/components/admin/FenetreAjout";
import { IconeDossier, IconePlus, IconeRecherche } from "@/components/admin/Icones";
import { CATEGORIES, getDocuments } from "@/components/admin/services";
import TableauDocuments from "@/components/admin/TableauDocuments";
import { classeBoutonPrincipal, classeCarte, classeChamp } from "@/components/admin/theme";
import TitreSection from "@/components/admin/TitreSection";
import { useDonnees } from "@/components/admin/useDonnees";

export default function Page() {
  const { donnees: documents, erreur, chargement, recharger } = useDonnees(getDocuments);
  const [recherche, setRecherche] = useState("");
  const [filtreCategorie, setFiltreCategorie] = useState("Toutes");
  const [fenetreAjoutOuverte, setFenetreAjoutOuverte] = useState(false);

  // On garde un document s'il respecte les deux conditions :
  // 1) son titre ou son nom de fichier contient le texte recherché ;
  // 2) sa catégorie correspond au filtre (ou le filtre est « Toutes »).
  const texte = recherche.trim().toLowerCase();
  const documentsFiltres = (documents ?? []).filter((doc) => {
    const correspondTexte = doc.title.toLowerCase().includes(texte) || doc.file_name.toLowerCase().includes(texte);
    const correspondCategorie = filtreCategorie === "Toutes" || doc.category === filtreCategorie;
    return correspondTexte && correspondCategorie;
  });

  return (
    <div className="space-y-4">
      {/* En-tête de la page */}
      <div>
        <h1 className="text-[20px] leading-tight font-bold md:text-[22px]">Gestion des documents</h1>
        <p className="mt-0.5 text-[14px] text-(--admin-texte-doux)">
          Ajoutez, remplacez ou supprimez les PDF officiels utilisés par le chatbot.
        </p>
      </div>

      <section className={classeCarte}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <TitreSection Icone={IconeDossier} titre="Documents PDF" />
          <button type="button" onClick={() => setFenetreAjoutOuverte(true)} className={classeBoutonPrincipal}>
            <IconePlus className="h-4 w-4" />
            Ajouter un document
          </button>
        </div>

        {/* Recherche + filtre par catégorie */}
        <div className="mb-3 flex flex-col gap-3 sm:flex-row">
          <label className="relative flex-1">
            <span className="sr-only">Rechercher</span>
            <IconeRecherche className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-(--admin-texte-doux)" />
            <input
              type="search"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder="Rechercher par titre ou nom de fichier…"
              className={`${classeChamp} pl-9`}
            />
          </label>
          <label className="sm:w-52">
            <span className="sr-only">Filtrer par catégorie</span>
            <select value={filtreCategorie} onChange={(e) => setFiltreCategorie(e.target.value)} className={classeChamp}>
              <option value="Toutes">Toutes les catégories</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Les 4 cas : erreur, chargement, liste vide, résultats */}
        {erreur ? (
          <ErreurChargement message={erreur} onReessayer={recharger} />
        ) : chargement || !documents ? (
          <Chargement texte="Chargement des documents…" />
        ) : documents.length === 0 ? (
          <EtatVide texte="Aucun document pour le moment. Cliquez sur « Ajouter un document »." />
        ) : documentsFiltres.length === 0 ? (
          <EtatVide texte="Aucun document ne correspond à votre recherche ou au filtre choisi." />
        ) : (
          <>
            <TableauDocuments documents={documentsFiltres} onChangement={recharger} afficherTitre />
            <p className="mt-3 text-[12px] text-(--admin-texte-doux)">
              {documentsFiltres.length} document(s) sur {documents.length}
            </p>
          </>
        )}
      </section>

      {fenetreAjoutOuverte && <FenetreAjout onFermer={() => setFenetreAjoutOuverte(false)} onAjoute={recharger} />}
    </div>
  );
}
