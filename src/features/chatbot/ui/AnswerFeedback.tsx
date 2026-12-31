"use client";
import { useEffect,useState } from "react";
import { adminFetch } from "@/features/admin/services/admin-api";
import { useI18n } from "@/lib/i18n";
const path = "/api/chat/feedback";
export default function AnswerFeedback({id}:{id:string}) {
  const { t } = useI18n();
  const [vote,setVote] = useState<boolean|null>(null);
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState(false);
  useEffect(()=>{
    const controller = new AbortController();
    adminFetch<{vote:boolean|null}>(path,{method:"POST",body:{id},signal:controller.signal})
      .then(result=>setVote(result.vote)).catch(()=>{if (!controller.signal.aborted) setError(true);})
      .finally(()=>{if (!controller.signal.aborted) setBusy(false);});
    return ()=>controller.abort();
  },[id]);
  async function choose(value:boolean) {
    setBusy(true); setError(false);
    try {
      const result = await adminFetch<{vote:boolean}>(path,{method:"POST",body:{id,vote:value}});
      setVote(result.vote);
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <div className="mt-2 flex flex-wrap gap-2 text-xs">
    {[true,false].map(value=><button key={String(value)} type="button" aria-pressed={vote===value} disabled={busy}
      className="rounded px-2 py-1 aria-pressed:bg-blue-100 aria-pressed:text-blue-900" onClick={()=>choose(value)}>
      {value ? `👍 ${t("chatFeedbackUseful")}` : `👎 ${t("chatFeedbackNotUseful")}`}</button>)}
    {error && <span role="status">{t("chatFeedbackUnavailable")}</span>}
  </div>;
}
