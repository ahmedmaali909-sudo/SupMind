"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { onAuthChange } from "@/lib/auth/client";
import type { Profile } from "@/features/auth/types";
import MessageAlerte, { type Message } from "./MessageAlerte";

type ValeurAdmin = {
  profil: Pick<Profile, "id" | "full_name" | "role">;
  afficherMessage: (message: Message) => void;
};

const AdminContext = createContext<ValeurAdmin | null>(null);

export function AdminProvider({ children, profil }: { children: ReactNode; profil: ValeurAdmin["profil"] }) {
  const [message, setMessage] = useState<Message | null>(null);
  const [sessionTerminee, setSessionTerminee] = useState(false);

  useEffect(() => onAuthChange((event, id) => {
    if (event === "SIGNED_OUT" || id !== profil.id) {
      setSessionTerminee(true);
      window.location.replace("/auth/login");
    }
  }, { defer: false }), [profil.id]);

  // Les messages de succès et d'information disparaissent seuls après 4 secondes.
  // Les messages d'erreur restent jusqu'à ce qu'on les ferme.
  useEffect(() => {
    if (!message || message.type === "erreur") return;
    const minuteur = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(minuteur);
  }, [message]);

  if (sessionTerminee) return null;
  return (
    <AdminContext.Provider
      value={{ profil, afficherMessage: setMessage }}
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
