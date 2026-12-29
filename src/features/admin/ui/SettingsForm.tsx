"use client";
import { useState } from "react";
import { adminFetch, useAdminData, errorMessage } from "@/features/admin/services/admin-api";
import { defaults, type Settings } from "@/features/admin/services/settings";
import { classeCarte, classeBoutonPrincipal, classeBoutonSecondaire, classeChamp } from "@/features/admin/ui/theme";

const path = "/api/admin/settings";
export default function SettingsForm() {
  const {data,error,refresh} = useAdminData<Settings>(path);
  const [draft,setDraft] = useState<Settings|null>(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const s = draft ?? data;
  if (error) return <button onClick={refresh}>{error} · Réessayer</button>;
  if (!s) return <p>Chargement…</p>;
  const toggle = (key: "enabled"|"maintenance"|"registrations"|"documents"|"indexing", label: string) =>
    <label className="flex items-center gap-2"><input type="checkbox" checked={s[key]} onChange={e=>setDraft({...s,[key]:e.target.checked})}/>{label}</label>;
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      await adminFetch(path,{method:"PUT",body:draft});
      setDraft(null); refresh(); setMessage("Réglages enregistrés.");
    } catch(e) { setMessage(errorMessage(e)); }
    finally { setBusy(false); }
  }
  return <section className={classeCarte}><h1 className="mb-4 text-xl font-bold">Paramètres avancés</h1>
    <form onSubmit={e=>{e.preventDefault(); void save();}}>
    <fieldset disabled={busy} className="grid max-w-lg gap-4">
      {toggle("enabled","Activer le chatbot")}{toggle("maintenance","Maintenance du chatbot (accès administrateur)")}
      {([["pdf_mib","Taille maximale des PDF (Mio)",20],["chat_rate","Questions par minute et par compte",10]] as const).map(([key,label,max])=>
        <label key={key}>{label}<input required className={classeChamp} type="number" min={1} max={max} value={s[key] || ""} onChange={e=>setDraft({...s,[key]:Number(e.target.value)})}/></label>)}
      <label>Langue par défaut<select className={classeChamp} value={s.language} onChange={e=>setDraft({...s,language:e.target.value})}>
        <option value="fr">Français</option><option value="ar">العربية</option><option value="en">English</option></select></label>
      <h2 className="font-semibold">Notifications de l’administration</h2>
      {toggle("registrations","Inscriptions étudiantes")}{toggle("documents","Ajouts et suppressions de PDF")}{toggle("indexing","Résultats d’indexation")}
      <div className="flex flex-wrap gap-2"><button disabled={!draft} className={classeBoutonPrincipal}>Enregistrer</button>
      <button type="button" className={classeBoutonSecondaire} onClick={()=>{setDraft(null);setMessage("");}}>Annuler</button>
      <button type="button" className={classeBoutonSecondaire} onClick={()=>{setDraft({...defaults});setMessage("Valeurs par défaut prêtes à enregistrer.");}}>Valeurs par défaut</button></div>
    </fieldset><p role="status">{message}</p></form></section>;
}
