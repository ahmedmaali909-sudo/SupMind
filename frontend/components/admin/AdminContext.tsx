"use client";

// Mémoire partagée par toutes les pages /admin :
// - le profil de l'administrateur connecté (nom, rôle) ;
// - les notifications de la cloche ;
// - le message affiché en bas de l'écran après une action.
// Les données viennent toujours de services.ts.

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import MessageAlerte, { type Message } from "./MessageAlerte";
import {
  getNotifications,
  getProfilConnecte,
  marquerNotificationsLues,
  type NotificationAdmin,
  type ProfileRow,
} from "./services";

type ValeurAdmin = {
  profil: ProfileRow | null;
  notifications: NotificationAdmin[];
  rafraichirNotifications: () => void; // À appeler après chaque action sur un PDF
  marquerToutLu: () => void;
  afficherMessage: (message: Message) => void;
};

const AdminContext = createContext<ValeurAdmin | null>(null);

export function AdminProvider({ children }: { children: ReactNode }) {
  const [profil, setProfil] = useState<ProfileRow | null>(null);
  const [notifications, setNotifications] = useState<NotificationAdmin[]>([]);
  const [message, setMessage] = useState<Message | null>(null);

  // Relit les notifications depuis services.ts.
  const rafraichirNotifications = useCallback(() => {
    getNotifications()
      .then(setNotifications)
      .catch(() => {}); // En cas d'erreur, on garde simplement l'ancienne liste
  }, []);

  const marquerToutLu = useCallback(() => {
    marquerNotificationsLues()
      .then(setNotifications)
      .catch(() => {});
  }, []);

  // Au premier affichage : on charge le profil et les notifications.
  useEffect(() => {
    getProfilConnecte()
      .then(setProfil)
      .catch(() => {});
    rafraichirNotifications();
  }, [rafraichirNotifications]);

  // Les messages de succès et d'information disparaissent seuls après 4 secondes.
  // Les messages d'erreur restent jusqu'à ce qu'on les ferme.
  useEffect(() => {
    if (!message || message.type === "erreur") return;
    const minuteur = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(minuteur);
  }, [message]);

  return (
    <AdminContext.Provider
      value={{ profil, notifications, rafraichirNotifications, marquerToutLu, afficherMessage: setMessage }}
    >
      {children}

      {/* Message en bas de l'écran (toute la largeur sur téléphone, à droite sur ordinateur) */}
      {message && (
        <div className="fixed inset-x-4 bottom-4 z-[60] md:left-auto md:w-96">
          <MessageAlerte message={message} onFermer={() => setMessage(null)} />
        </div>
      )}
    </AdminContext.Provider>
  );
}

// Raccourci pour lire la mémoire partagée depuis n'importe quel composant admin.
export function useAdmin(): ValeurAdmin {
  const valeur = useContext(AdminContext);
  if (!valeur) throw new Error("useAdmin doit être utilisé à l'intérieur de AdminProvider");
  return valeur;
}
