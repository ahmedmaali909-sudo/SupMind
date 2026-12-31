"use client";
import { useI18n } from "@/lib/i18n";


import { useEffect, useRef, useState } from "react";
import { adminFetch, errorMessage, useAdminData } from "@/features/admin/services/admin-api";
import type { AdminInbox } from "@/server/admin/types";
import { useAdmin } from "./AdminContext";
import { formaterDateHeure } from "./format";
import { IconeCloche } from "./Icones";

const libelles = {
  registration: "Nouvelle inscription étudiante",
  upload: "PDF ajouté",
  deletion: "Document supprimé",
  completed: "Indexation terminée",
  failed: "Échec de l’indexation",
};

export default function Notifications() {
  const { t } = useI18n();
  const [ouverte, setOuverte] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const { afficherMessage } = useAdmin();
  const { data, refreshQuietly, error } = useAdminData<AdminInbox>("/api/admin/notifications");
  const nonLues = data?.unread ?? 0;
  const notifications = data?.items ?? [];
  const action = useRef<AbortController | null>(null);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden && !action.current) refreshQuietly();
    }, 30000);
    return () => {
      clearInterval(timer);
      action.current?.abort();
    };
  }, [refreshQuietly]);

  async function marquer(id: number | "all") {
    if (action.current) return;
    const controller = new AbortController();
    action.current = controller;
    setEnCours(true);
    try {
      await adminFetch("/api/admin/notifications", { method: "POST", body: { id }, signal: controller.signal });
      refreshQuietly();
    } catch (e) {
      if (!controller.signal.aborted) afficherMessage({ type: "erreur", texte: errorMessage(e) });
    } finally {
      action.current = null;
      setEnCours(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => { if (!ouverte) refreshQuietly(); setOuverte(!ouverte); }}
        aria-expanded={ouverte}
        aria-label={`Notifications (${nonLues} non lue(s))`}
        className="relative rounded-full p-2 text-(--admin-texte) hover:bg-black/5"
      >
        <IconeCloche className="h-[22px] w-[22px]" />
        {nonLues > 0 && (
          <span className="absolute top-0 right-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-(--admin-danger) px-1 text-[11px] font-bold text-white">
            {nonLues}
          </span>
        )}
      </button>

      {ouverte && (
        <>
          {/* Zone invisible : un clic en dehors de la liste la ferme */}
          <button
            type="button"
            aria-label={t("Fermer les notifications")}
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setOuverte(false)}
          />

          <div className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-(--admin-bordure) bg-(--admin-carte) text-(--admin-texte) shadow-xl">
            <div className="flex items-center justify-between gap-2 border-b border-(--admin-bordure) px-4 py-2.5">
              <p className="text-[14px] font-semibold text-(--admin-texte)">{t("Notifications")}</p>
              <button
                type="button"
                onClick={() => marquer("all")}
                disabled={enCours || nonLues === 0}
                className="text-[13px] font-semibold text-(--admin-accent-fonce) hover:underline disabled:text-slate-400 disabled:no-underline"
              >
                {t("Tout marquer comme lu")}
              </button>
            </div>

            {notifications.length === 0 ? (
              <p className="px-4 py-6 text-center text-[14px] text-(--admin-texte-doux)">{t(error ? "Indisponible" : data ? "Aucune notification." : "Chargement…")}</p>
            ) : (
              <ul className="max-h-80 divide-y divide-(--admin-bordure) overflow-y-auto">
                {notifications.map((n) => (
                  <li key={n.id}>
                    <button disabled={enCours || n.read} onClick={() => marquer(n.id)} className={`flex w-full gap-3 px-4 py-2.5 text-left ${n.read ? "" : "bg-(--admin-primaire-clair)/60"}`}>
                      {/* Point vert = non lue */}
                      <span
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? "bg-transparent" : "bg-(--admin-accent)"}`}
                      />
                      <span>
                        <span className={`block text-[14px] text-(--admin-texte) ${n.read ? "" : "font-semibold"}`}>{t(libelles[n.kind])}{n.title && " · " + n.title}</span>
                        <span className="text-[12px] text-(--admin-texte-doux)">{formaterDateHeure(n.created_at)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
