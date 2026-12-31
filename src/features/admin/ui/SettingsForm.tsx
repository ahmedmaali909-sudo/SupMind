"use client";
import { useI18n } from "@/lib/i18n";

import { useState } from "react";
import { adminFetch, useAdminData, errorMessage } from "@/features/admin/services/admin-api";
import { defaults, type Settings } from "@/features/admin/services/settings";
import { classeCarte, classeBoutonPrincipal, classeBoutonSecondaire, classeChamp } from "@/features/admin/ui/theme";

const path = "/api/admin/settings";
export default function SettingsForm() {
  const { t } = useI18n();
  const {data,error,refresh} = useAdminData<Settings>(path);
  const [draft,setDraft] = useState<Settings|null>(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const s = draft ?? data;
  if (error) return <button onClick={refresh}>{error} {t("· Réessayer")}</button>;
  if (!s) return <p>{t("Chargement…")}</p>;
  const toggle = (key: "enabled"|"maintenance"|"registrations"|"documents"|"indexing", label: string) =>
    <label className="flex items-center gap-2"><input type="checkbox" checked={s[key]} onChange={e=>setDraft({...s,[key]:e.target.checked})}/>{t(label)}</label>;
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      await adminFetch(path,{method:"PUT",body:draft});
      setDraft(null); refresh(); setMessage("Réglages enregistrés.");
    } catch(e) { setMessage(errorMessage(e)); }
    finally { setBusy(false); }
  }
  return <section className={classeCarte}><h1 className="mb-4 text-xl font-bold">{t("adminSettings")}</h1>
    <form onSubmit={e=>{e.preventDefault(); void save();}}>
    <fieldset disabled={busy} className="grid max-w-lg gap-4">
      {toggle("enabled","Activer le chatbot")}{toggle("maintenance","Maintenance du chatbot (accès administrateur)")}
      {([["pdf_mib","Taille maximale des PDF (Mio)",20],["chat_rate","Questions par minute et par compte",10]] as const).map(([key,label,max])=>
        <label key={key}>{t(label)}<input required className={classeChamp} type="number" min={1} max={max} value={s[key] || ""} onChange={e=>setDraft({...s,[key]:Number(e.target.value)})}/></label>)}
      <label>{t("Langue par défaut")}<select className={classeChamp} value={s.language} onChange={e=>setDraft({...s,language:e.target.value})}>
        <option value="fr">Français</option><option value="ar">العربية</option><option value="en">English</option></select></label>
      <h2 className="font-semibold">{t("Notifications de l’administration")}</h2>
      {toggle("registrations","Inscriptions étudiantes")}{toggle("documents","Ajouts et suppressions de PDF")}{toggle("indexing","Résultats d’indexation")}
      <div className="flex flex-wrap gap-2"><button disabled={!draft} className={classeBoutonPrincipal}>{t("Enregistrer")}</button>
      <button type="button" className={classeBoutonSecondaire} onClick={()=>{setDraft(null);setMessage("");}}>{t("Annuler")}</button>
      <button type="button" className={classeBoutonSecondaire} onClick={()=>{setDraft({...defaults});setMessage("Valeurs par défaut prêtes à enregistrer.");}}>{t("Valeurs par défaut")}</button></div>
    </fieldset><p role="status">{t(message)}</p></form></section>;
}
