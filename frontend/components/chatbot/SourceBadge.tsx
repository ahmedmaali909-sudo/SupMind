import { FileText } from "lucide-react";
import type { Source } from "@/components/chatbot/types";

export default function SourceBadge({ source }: { source: Source }) {
  return (
    <details className="max-w-full text-[11px]">
      <summary dir="auto" className="inline-flex max-w-full cursor-pointer list-none items-center gap-1 rounded-full border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-[11px] font-medium text-cyan-700 dark:border-cyan-800 dark:bg-cyan-900/30 dark:text-cyan-300">
      <FileText className="h-3 w-3 shrink-0" />
      <span className="min-w-0 break-words">
      {source.id ? `[${source.id}] ` : ""}
      {source.file}
      {source.page ? `, p.${source.page}` : ""}
      </span>
      </summary>
      {source.excerpt && <p dir="auto" className="mt-2 max-w-xl rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed break-words text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">{source.excerpt}</p>}
    </details>
  );
}
