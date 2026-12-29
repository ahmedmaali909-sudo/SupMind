"use client";

// Petit « hook » qui charge des données depuis services.ts et gère 3 états :
// - chargement : les données arrivent ;
// - erreur : le chargement a échoué (message en français) ;
// - donnees : le résultat.
// recharger() relance le chargement (après un ajout, une suppression, ou « Réessayer »).
//
// Important : la fonction « charger » doit être stable (une fonction de services.ts,
// ou une fonction créée avec useCallback), sinon le chargement recommencerait sans fin.

import { errorMessage } from "@/features/admin/services/admin-api";
import { useCallback, useEffect, useState } from "react";

export function useDonnees<T>(charger: (signal: AbortSignal) => Promise<T>, suivre?: (data: T) => boolean) {
  const [resultat, setResultat] = useState<{ source: typeof charger; data: T } | null>(null);
  const donnees = resultat?.source === charger ? resultat.data : null;
  const [erreur, setErreur] = useState<string | null>(null);
  const [version, setVersion] = useState(0); // Augmente à chaque recharger()

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    function chargerDonnees() {
      void charger(controller.signal)
        .then((resultat) => {
          if (controller.signal.aborted) return;
          setResultat({ source: charger, data: resultat });
          setErreur(null);
          if (suivre?.(resultat)) timer = setTimeout(chargerDonnees, 5000);
        })
        .catch((e: unknown) => {
          if (controller.signal.aborted) return;
          setErreur(errorMessage(e));
        });
    }
    chargerDonnees();

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [charger, suivre, version]);

  const recharger = useCallback(() => {
    setErreur(null);
    setVersion((v) => v + 1);
  }, []);

  // On est « en chargement » tant qu'on n'a ni données ni erreur.
  const chargement = donnees === null && erreur === null;

  return { donnees, erreur, chargement, recharger };
}
