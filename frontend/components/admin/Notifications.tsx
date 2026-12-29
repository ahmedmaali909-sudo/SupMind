"use client";

// Cloche des notifications : badge rouge (nombre de non lues), liste, « Tout marquer comme lu ».

import { useState } from "react";
import { useAdmin } from "./AdminContext";
import { formaterDateHeure } from "./format";
import { IconeCloche } from "./Icones";

export default function Notifications() {
  const { notifications, marquerToutLu } = useAdmin();
  const [ouverte, setOuverte] = useState(false);

  const nonLues = notifications.filter((n) => !n.lue).length;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOuverte(!ouverte)}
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
            aria-label="Fermer les notifications"
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setOuverte(false)}
          />

          <div className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-(--admin-bordure) bg-white shadow-xl">
            <div className="flex items-center justify-between gap-2 border-b border-(--admin-bordure) px-4 py-2.5">
              <p className="text-[14px] font-semibold text-(--admin-texte)">Notifications</p>
              <button
                type="button"
                onClick={marquerToutLu}
                disabled={nonLues === 0}
                className="text-[13px] font-semibold text-(--admin-accent-fonce) hover:underline disabled:text-slate-400 disabled:no-underline"
              >
                Tout marquer comme lu
              </button>
            </div>

            {notifications.length === 0 ? (
              <p className="px-4 py-6 text-center text-[14px] text-(--admin-texte-doux)">Aucune notification.</p>
            ) : (
              <ul className="max-h-80 divide-y divide-(--admin-bordure) overflow-y-auto">
                {notifications.map((n) => (
                  <li key={n.id} className={`flex gap-3 px-4 py-2.5 ${n.lue ? "" : "bg-(--admin-primaire-clair)/60"}`}>
                    {/* Point vert = non lue */}
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.lue ? "bg-transparent" : "bg-(--admin-accent)"}`}
                    />
                    <div>
                      <p className={`text-[14px] text-(--admin-texte) ${n.lue ? "" : "font-semibold"}`}>{n.texte}</p>
                      <p className="text-[12px] text-(--admin-texte-doux)">{formaterDateHeure(n.created_at)}</p>
                    </div>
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
