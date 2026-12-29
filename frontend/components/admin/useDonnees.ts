"use client";

// Petit « hook » qui charge des données depuis services.ts et gère 3 états :
// - chargement : les données arrivent ;
// - erreur : le chargement a échoué (message en français) ;
// - donnees : le résultat.
// recharger() relance le chargement (après un ajout, une suppression, ou « Réessayer »).
//
// Important : la fonction « charger » doit être stable (une fonction de services.ts,
// ou une fonction créée avec useCallback), sinon le chargement recommencerait sans fin.

import { useCallback, useEffect, useState } from "react";

export function useDonnees<T>(charger: () => Promise<T>) {
  const [donnees, setDonnees] = useState<T | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [version, setVersion] = useState(0); // Augmente à chaque recharger()

  useEffect(() => {
    let annule = false; // Évite de mettre à jour une page qu'on a quittée

    charger()
      .then((resultat) => {
        if (annule) return;
        setDonnees(resultat);
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (annule) return;
        setErreur(e instanceof Error ? e.message : "Une erreur inconnue est survenue.");
      });

    return () => {
      annule = true;
    };
  }, [charger, version]);

  const recharger = useCallback(() => {
    setErreur(null);
    setVersion((v) => v + 1);
  }, []);

  // On est « en chargement » tant qu'on n'a ni données ni erreur.
  const chargement = donnees === null && erreur === null;

  return { donnees, erreur, chargement, recharger };
}
