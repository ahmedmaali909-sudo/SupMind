"use client";

// Page /admin : tableau de bord.
// Bannière, 4 chiffres clés, graphique d'activité, actions rapides et derniers documents.
// Toutes les données viennent de components/admin/services.ts.
//
// Mise en page : à partir de 1000px de large, les 4 cartes restent sur UNE ligne,
// et « Activité récente » + « Actions rapides » restent côte à côte.

import { useCallback, useState } from "react";
import ActionsRapides from "@/components/admin/ActionsRapides";
import { useAdmin } from "@/components/admin/AdminContext";
import Banniere from "@/components/admin/Banniere";
import CarteStatistique from "@/components/admin/CarteStatistique";
import { Chargement, ErreurChargement, EtatVide } from "@/components/admin/EtatsChargement";
import FenetreAjout from "@/components/admin/FenetreAjout";
import GraphiqueActivite from "@/components/admin/GraphiqueActivite";
import { IconeBarres, IconeBulle, IconeDocument, IconeDossier, IconeEclair, IconePlus, IconeUtilisateurs, IconeValide } from "@/components/admin/Icones";
import { getActivite, getDocuments, getStatistiques } from "@/components/admin/services";
import TableauDocuments from "@/components/admin/TableauDocuments";
import { classeBoutonPrincipal, classeCarte, couleurs } from "@/components/admin/theme";
import TitreSection from "@/components/admin/TitreSection";
import { useDonnees } from "@/components/admin/useDonnees";

// Nombre de documents affichés dans le tableau du tableau de bord (comme sur la maquette).
const NB_DOCUMENTS_RECENTS = 3;

export default function Page() {
  const { profil } = useAdmin();
  const [periode, setPeriode] = useState<7 | 30>(7); // Période du graphique
  const [fenetreAjoutOuverte, setFenetreAjoutOuverte] = useState(false);

  // Chargement des données (chaque bloc a ses propres états : chargement, erreur, données).
  const statistiques = useDonnees(getStatistiques);
  const documents = useDonnees(getDocuments);
  const chargerActivite = useCallback(() => getActivite(periode), [periode]); // Se relance quand la période change
  const activite = useDonnees(chargerActivite);

  // Après un ajout, un remplacement, une suppression ou une indexation : on recharge.
  function recharger() {
    statistiques.recharger();
    documents.recharger();
  }

  const stats = statistiques.donnees;

  return (
    <div className="space-y-4">
      <Banniere nom={profil?.full_name ?? null} />

      {/* --- 4 chiffres clés : 1 colonne (téléphone), 2 (tablette), 4 dès 1000px --- */}
      {statistiques.erreur ? (
        <ErreurChargement message={statistiques.erreur} onReessayer={statistiques.recharger} />
      ) : (
        // Les deux règles sont écrites en « min-[...] » pour que Tailwind les range dans le bon ordre
        // (sinon « sm:grid-cols-2 » l'emporte sur la règle des 1000px).
        <section className="grid grid-cols-1 gap-4 min-[640px]:grid-cols-2 min-[1000px]:grid-cols-4">
          <CarteStatistique
            libelle="Documents disponibles"
            indicateur={stats?.documents ?? null}
            Icone={IconeDocument}
            couleur={couleurs.bleu}
            couleurClaire={couleurs.bleuClair}
          />
          <CarteStatistique
            libelle="Questions (7 jours)"
            indicateur={stats?.questions ?? null}
            Icone={IconeBulle}
            couleur={couleurs.violet}
            couleurClaire={couleurs.violetClair}
          />
          <CarteStatistique
            libelle="Taux de précision"
            indicateur={stats?.precision ?? null}
            Icone={IconeValide}
            couleur={couleurs.vert}
            couleurClaire={couleurs.vertClair}
          />
          <CarteStatistique
            libelle="Étudiants actifs"
            indicateur={stats?.etudiants ?? null}
            Icone={IconeUtilisateurs}
            couleur={couleurs.orange}
            couleurClaire={couleurs.orangeClair}
          />
        </section>
      )}

      {/* --- Graphique (3/5) + Actions rapides (2/5), côte à côte dès 1000px --- */}
      <div className="grid grid-cols-1 gap-4 min-[1000px]:grid-cols-5">
        {/* min-w-0 : le graphique peut défiler dans la carte sans élargir toute la page sur téléphone */}
        <section className={`${classeCarte} min-w-0 min-[1000px]:col-span-3`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <TitreSection Icone={IconeBarres} titre="Activité récente" />
            <select
              value={periode}
              onChange={(e) => setPeriode(Number(e.target.value) as 7 | 30)}
              aria-label="Période du graphique"
              className="rounded-lg border border-(--admin-bordure) bg-white px-2.5 py-1 text-[13px] font-semibold text-(--admin-texte)"
            >
              <option value={7}>7 derniers jours</option>
              <option value={30}>30 derniers jours</option>
            </select>
          </div>

          {activite.erreur ? (
            <ErreurChargement message={activite.erreur} onReessayer={activite.recharger} />
          ) : activite.chargement || !activite.donnees ? (
            <Chargement />
          ) : activite.donnees.length === 0 ? (
            <EtatVide texte="Aucune activité sur cette période." />
          ) : (
            <GraphiqueActivite points={activite.donnees} />
          )}
        </section>

        {/* flex + flex-col : les tuiles s'étirent pour remplir la hauteur de la carte */}
        <section className={`${classeCarte} flex min-w-0 flex-col min-[1000px]:col-span-2`}>
          <div className="mb-3">
            <TitreSection Icone={IconeEclair} titre="Actions rapides" />
          </div>
          <ActionsRapides onAjouter={() => setFenetreAjoutOuverte(true)} onIndexationTerminee={recharger} />
        </section>
      </div>

      {/* --- Derniers documents --- */}
      <section className={classeCarte}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <TitreSection Icone={IconeDossier} titre="Gestion des documents" />
          <button type="button" onClick={() => setFenetreAjoutOuverte(true)} className={classeBoutonPrincipal}>
            <IconePlus className="h-4 w-4" />
            Ajouter un document
          </button>
        </div>

        {documents.erreur ? (
          <ErreurChargement message={documents.erreur} onReessayer={documents.recharger} />
        ) : documents.chargement || !documents.donnees ? (
          <Chargement />
        ) : documents.donnees.length === 0 ? (
          <EtatVide texte="Aucun document pour le moment. Cliquez sur « Ajouter un document »." />
        ) : (
          <TableauDocuments documents={documents.donnees.slice(0, NB_DOCUMENTS_RECENTS)} onChangement={recharger} />
        )}
      </section>

      {/* Fenêtre « Ajouter un PDF » (bouton du tableau ou tuile des actions rapides) */}
      {fenetreAjoutOuverte && <FenetreAjout onFermer={() => setFenetreAjoutOuverte(false)} onAjoute={recharger} />}
    </div>
  );
}
