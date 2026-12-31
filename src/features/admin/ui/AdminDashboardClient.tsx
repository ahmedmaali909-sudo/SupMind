"use client";

// Page /admin : tableau de bord.
// Bannière, 4 chiffres clés, graphique d'activité, actions rapides et derniers documents.
// Toutes les données viennent de components/admin/services.ts.
//
// Mise en page : à partir de 1000px de large, les 4 cartes restent sur UNE ligne,
// et « Activité récente » + « Actions rapides » restent côte à côte.

import { useAdminData } from "@/features/admin/services/admin-api";
import { dashboard } from "@/features/admin/ui/activity";
import type { AdminActivity } from "@/server/admin/types";
import { useEffect, useState } from "react";
import ActionsRapides from "@/features/admin/ui/ActionsRapides";
import { useAdmin } from "@/features/admin/ui/AdminContext";
import Banniere from "@/features/admin/ui/Banniere";
import CarteStatistique from "@/features/admin/ui/CarteStatistique";
import { Chargement, ErreurChargement, EtatVide } from "@/features/admin/ui/EtatsChargement";
import FenetreAjout from "@/features/admin/ui/FenetreAjout";
import GraphiqueActivite from "@/features/admin/ui/GraphiqueActivite";
import { IconeBarres, IconeBulle, IconeDocument, IconeDossier, IconeEclair, IconePlus, IconeUtilisateurs, IconeValide } from "@/features/admin/ui/Icones";
import { getStatistiques, type DocumentRow } from "@/features/admin/ui/services";
import TableauDocuments from "@/features/admin/ui/TableauDocuments";
import { classeBoutonPrincipal, classeCarte, couleurs } from "@/features/admin/ui/theme";
import TitreSection from "@/features/admin/ui/TitreSection";
import { useDonnees } from "@/features/admin/ui/useDonnees";
import { useI18n } from "@/lib/i18n";

// Nombre de documents affichés dans le tableau du tableau de bord (comme sur la maquette).
const NB_DOCUMENTS_RECENTS = 5;

const suivre = (stats: Awaited<ReturnType<typeof getStatistiques>>) => stats.processingDocuments > 0;
const indisponible = { valeur: "Indisponible" };

export default function Page() {
  const { profil } = useAdmin();
  const { t } = useI18n();
  const [periode, setPeriode] = useState<7 | 30>(7); // Période du graphique
  const [fenetreAjoutOuverte, setFenetreAjoutOuverte] = useState(false);

  const statistiques = useDonnees(getStatistiques, suivre);
  const stats = statistiques.donnees;
  const { data: activite, refreshQuietly, error: erreurActivite } = useAdminData<AdminActivity>("/api/admin/activity");
  const rechargerStats = statistiques.recharger;
  function recharger() {
    rechargerStats();
    refreshQuietly();
  }
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) { rechargerStats(); refreshQuietly(); }
    }, 60000);
    return () => clearInterval(timer);
  }, [refreshQuietly, rechargerStats]);
  const mesures = activite && stats ? dashboard(activite, periode, stats.students + stats.administrators, stats.documents) : null;
  const documents: DocumentRow[] = stats?.recentDocuments ?? [];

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
            libelle={t("Documents")}
            indicateur={mesures?.documents ?? (stats ? { valeur: String(stats.documents) } : null)}
            Icone={IconeDocument}
            couleur={couleurs.bleu}
            couleurClaire={couleurs.bleuClair}
          />
          <CarteStatistique
            libelle={t("Questions (7 jours)")}
            indicateur={mesures?.questions ?? (erreurActivite ? indisponible : null)}
            Icone={IconeBulle}
            couleur={couleurs.violet}
            couleurClaire={couleurs.violetClair}
          />
          <CarteStatistique
            libelle={t("Taux de satisfaction")}
            indicateur={mesures?.satisfaction ?? (erreurActivite ? indisponible : null)}
            Icone={IconeValide}
            couleur={couleurs.vert}
            couleurClaire={couleurs.vertClair}
          />
          <CarteStatistique
            libelle={t("Utilisateurs inscrits")}
            indicateur={mesures?.users ?? (stats ? { valeur: String(stats.students + stats.administrators) } : null)}
            Icone={IconeUtilisateurs}
            couleur={couleurs.orange}
            couleurClaire={couleurs.orangeClair}
          />
        </section>
      )}

      {stats && <dl className={classeCarte+" flex flex-wrap gap-x-6 gap-y-2 text-sm"}>
        {([["Étudiants",stats.students],["Administrateurs",stats.administrators],["Conversations PostgreSQL",stats.conversations],
          ["En attente",stats.pendingDocuments],["En cours",stats.processingDocuments],["Indexés",stats.readyDocuments],["En échec",stats.failedDocuments]] as const)
          .map(([label,value])=><div key={label}><dt className="text-(--admin-texte-doux)">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
      </dl>}

      {/* --- Graphique (3/5) + Actions rapides (2/5), côte à côte dès 1000px --- */}
      <div className="grid grid-cols-1 gap-4 min-[1000px]:grid-cols-5">
        {/* min-w-0 : le graphique peut défiler dans la carte sans élargir toute la page sur téléphone */}
        <section className={`${classeCarte} min-w-0 min-[1000px]:col-span-3`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <TitreSection Icone={IconeBarres} titre={t("Activité récente")} />
            <select
              value={periode}
              onChange={(e) => setPeriode(Number(e.target.value) as 7 | 30)}
              aria-label={t("Période du graphique")}
              className="rounded-lg border border-(--admin-bordure) bg-(--admin-carte) px-2.5 py-1 text-[13px] font-semibold text-(--admin-texte)"
            >
              <option value={7}>{t("7 derniers jours")}</option>
              <option value={30}>{t("30 derniers jours")}</option>
            </select>
          </div>

          {mesures && activite ? (
            <>
              <div className="mb-2 flex flex-wrap justify-between gap-2 text-[13px] text-(--admin-texte-doux)">
                <span>{mesures.periodQuestions.valeur} {t("questions")} {mesures.periodQuestions.tendance}</span>
                <span>{t("Étudiants actifs (7 jours) ·")} {mesures.students.valeur} {mesures.students.tendance}</span>
              </div>
              <GraphiqueActivite points={mesures.points} periode={periode} />
              {activite.days.length <= periode && (
                <p className="text-xs text-(--admin-texte-doux)">{t("Collecte depuis le")} {activite.start.split("-").reverse().join("/")} (UTC).</p>
              )}
            </>
          ) : erreurActivite ? <ErreurChargement message={erreurActivite} onReessayer={refreshQuietly} /> : <Chargement />}
        </section>

        {/* flex + flex-col : les tuiles s'étirent pour remplir la hauteur de la carte */}
        <section className={`${classeCarte} flex min-w-0 flex-col min-[1000px]:col-span-2`}>
          <div className="mb-3">
            <TitreSection Icone={IconeEclair} titre={t("adminQuickActions")} />
          </div>
          <ActionsRapides onAjouter={() => setFenetreAjoutOuverte(true)} onIndexationTerminee={recharger} />
        </section>
      </div>

      {/* --- Derniers documents --- */}
      <section className={classeCarte}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <button onClick={recharger} className="text-sm text-(--admin-accent-fonce)">{t("adminRefresh")}</button>
          <TitreSection Icone={IconeDossier} titre={t("adminDocumentTitle")} />
          <button type="button" onClick={() => setFenetreAjoutOuverte(true)} className={classeBoutonPrincipal}>
            <IconePlus className="h-4 w-4" />
            {t("adminAddDocument")}
          </button>
        </div>

        {statistiques.erreur ? (
          <ErreurChargement message={statistiques.erreur} onReessayer={recharger} />
        ) : statistiques.chargement ? (
          <Chargement />
        ) : documents.length === 0 ? (
          <EtatVide texte={t("Aucun document pour le moment. Cliquez sur « Ajouter un document ».")} />
        ) : (
          <TableauDocuments documents={documents.slice(0, NB_DOCUMENTS_RECENTS)} onChangement={recharger} />
        )}
      </section>

      {/* Fenêtre « Ajouter un PDF » (bouton du tableau ou tuile des actions rapides) */}
      {fenetreAjoutOuverte && <FenetreAjout onFermer={() => setFenetreAjoutOuverte(false)} onAjoute={recharger} />}
    </div>
  );
}
